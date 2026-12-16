import { testSender } from "./auth";
import { env } from "../config/env";
import { fmtBoth, fmtEt } from "../time/et";
import type { Block, Inline } from "./html";
import { collectReport, dayLabel, ruleSummary, type ReportData, type TradeLine } from "./report-data";
import { base, sendEmail } from "./send";

export const usd = (x: number, d = 0) => `${x < 0 ? "-" : ""}$${Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const pct = (x: number | null | undefined, d = 2) => (x === null || x === undefined ? "no data" : `${x >= 0 ? "+" : "-"}${Math.abs(x).toFixed(d)}%`);
const tone = (x: number | null): "good" | "bad" | undefined => (x === null || Math.abs(x) < 0.005 ? undefined : x > 0 ? "good" : "bad");
const links = (t: TradeLine): Inline[] => [" ", { text: t.sourceName, href: t.url }, " · ", { text: "trade card", href: t.card }];
const list = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const dots = (day: number, of: number) => `${"●".repeat(Math.max(0, Math.min(day, of)))}${"○".repeat(Math.max(0, of - day))}`;

/** The account against its own limits. Used in the report and in answers to Karthik. */
export function limitMeters(d: Pick<ReportData, "cash" | "equity" | "audit" | "open" | "rules">): Block {
  const r = d.rules, cash = d.equity ? (d.cash / d.equity) * 100 : 0, big = d.audit;
  return { meters: [
    ...(big ? [{ label: `Largest position${big.largest ? ` (${big.largest})` : ""}`, value: big.largestPct, limit: r.max_position_pct, text: `${big.largestPct.toFixed(1)}% of a ${r.max_position_pct}% maximum`, kind: "cap" as const }] : []),
    { label: "Open positions", value: d.open.length, limit: r.max_open_positions, text: `${d.open.length} of ${r.max_open_positions} allowed`, kind: "cap" },
    { label: "Cash", value: cash, limit: r.min_cash_pct, text: `${cash.toFixed(1)}%, must stay above ${r.min_cash_pct}%`, kind: "floor" },
  ], caption: "A full bar on the first two means the limit is reached. On cash, the darker part is the minimum that must stay." };
}
export const compareBars = (us: number, spy: number | null, anand: number | null): Block => ({ bars: [
  { label: "This pilot", value: us, text: pct(us), who: "us" }, ...(spy === null ? [] : [{ label: "S&P 500", value: spy, text: pct(spy), who: "other" as const }]), ...(anand === null ? [] : [{ label: "Hottest stock daily*", value: anand, text: pct(anand), who: "other" as const }])],
  caption: anand === null ? "Change since the pilot started." : "Change since the pilot started. *Simulated: everything in the hottest story each day. Never traded." });

/** Pure: the same data always gives the same email, which is what the snapshot test relies on. */
export function reportBlocks(d: ReportData): { subject: string; title: string; blocks: Block[] } {
  const b: Block[] = [];
  b.push({ stats: [{ label: "Portfolio", value: usd(d.equity) }, { label: "Since the start", value: pct(d.sincePct), tone: tone(d.sincePct) }, { label: "Completed trades", value: `${d.pace.completed} of ${d.pace.target}` }] });
  if (d.first && d.baseline) b.push({ note: [`This is the first report. The system went live at ${fmtBoth(new Date(d.baseline.at))}, so there is no earlier history.`] });
  const acted = d.bought.length + d.sold.length + d.trimmed.length;
  if (!acted) b.push({ note: [d.first ? "Nothing has been bought or sold yet." : "Nothing was bought or sold since the last report."] });
  if (!d.planned.length) b.push({ note: [{ text: "No trades planned for today. ", bold: true }, d.why] });
  if (!d.first) b.push({ h: "How we compare" }, compareBars(d.sincePct, d.spyPct, d.anandPct));
  if (d.days.length > 1) b.push({ h: "Result by day" }, { bars: d.days.map((x) => ({ label: dayLabel(x.date), value: x.pct, text: pct(x.pct) })) });
  else if (d.dayPct !== null) b.push({ p: ["Last session: ", { text: pct(d.dayPct), tone: tone(d.dayPct), bold: true }, "."] });

  if (d.bought.length) b.push({ h: `Bought since the last report (${d.bought.length})` }, { list: d.bought.map((t) => [{ text: t.ticker, bold: true }, `, ${t.qty} shares at ${usd(t.price ?? 0, 2)}. Why: ${t.reason}.`, ...links(t)]) });
  if (d.sold.length) b.push({ h: `Sold since the last report (${d.sold.length})` }, { bars: d.sold.map((t) => ({ label: t.ticker, value: t.returnPct ?? 0, text: `${pct(t.returnPct)} (${usd(t.pnlUsd ?? 0)})` })) },
    { list: d.sold.map((t) => [{ text: t.ticker, bold: true }, `: sold because ${t.exit ?? "it was closed"}. Bought on: ${t.reason}.`, ...links(t)]) });
  if (d.trimmed.length) b.push({ h: "Reduced" }, { list: d.trimmed.map((t) => [{ text: t.ticker, bold: true }, `, ${t.trimmed} of ${t.qty} shares sold to stay inside the rules.`, ...links(t)]) });
  if (d.open.length) b.push({ h: `Open positions (${d.open.length})` }, { bars: d.open.map((t) => ({ label: t.ticker, href: t.card, sub: `${dots(t.day, 3)} sell by ${fmtEt(t.deadline)}`, value: t.unrealizedPct ?? 0, text: pct(t.unrealizedPct) })), caption: "Gain or loss so far. Dots show the trading days used, out of three. Each name opens its trade card." });

  if (d.planned.length) b.push({ h: `Planned for today's open (${d.planned.length})` }, { p: ["Each is checked again at fresh prices before an order is placed."] }, { cards: d.planned.map((x) => ({ tag: x.ticker, right: x.weightPct ? `about ${x.weightPct.toFixed(1)}% of the portfolio` : undefined, lines: [[`${x.thesis} `, { text: x.sourceName, href: x.url }]] })) });
  if (d.ideas.length) b.push({ h: "Ideas we did not trade" }, { list: d.ideas.slice(0, 4).map((x) => [{ text: x.ticker, bold: true }, ": ", { text: x.title, href: x.url }, `. ${x.why}`]) });

  b.push({ h: "Limits right now" }, limitMeters(d), { p: [`Rules version ${d.ruleVersion}. ${ruleSummary(d.rules)}`] });
  for (const c of d.ruleChanges) b.push({ list: [[{ text: `Changed in version ${c.version} (${fmtBoth(c.at)}): `, bold: true }, c.lines.join("; ") || c.note || ""]] });
  if (d.mail.length) b.push({ h: "Emails handled" }, { list: d.mail.slice(-8).map((m) => [`${m.from}, "${m.subject}": ${m.action}`]) });

  b.push({ h: "Progress and running" }, { meters: [{ label: "Completed trades", value: d.pace.completed, limit: d.pace.target, text: `${d.pace.completed} of ${d.pace.target}${d.pace.sessionsLeft && d.pace.completed < d.pace.target ? `, ${d.pace.requiredPerSession.toFixed(1)} a day needed` : ""}`, kind: "goal" }] }, { rows: [
    ...(d.movers.length ? [["Source trust", d.movers.map((m) => `${m.name} ${m.before.toFixed(2)} → ${m.after.toFixed(2)}`).join("; ")] as [string, Inline]] : []),
    ["Cost of the last trading day", d.cost ? `${usd(d.cost.total, 2)}${d.cost.perTrade ? `, ${usd(d.cost.perTrade, 2)} per completed trade` : ""}${d.cost.estimated ? " (estimated)" : ""}` : "no data yet"],
    ["Rule breaches found at the broker", d.audit ? String(d.audit.breaches.length) : "not checked yet"],
    ["Today's economic releases", d.macro.length ? d.macro.map((m) => `${m.time} ET ${m.name}`).join("; ") : "none on our calendar"],
    ["System", d.health.length ? d.health.join(". ") : "all jobs and sources healthy"],
  ] });
  if (d.pace.behind && d.pace.started && d.pace.sessionsLeft) b.push({ p: [`Fewer trades than planned so far, so the system is reading more stories. The bar for a trade stays where it is.`] });
  b.push({ buttons: [{ text: "Full detail for Karthik", href: `${base()}/karthik` }, { text: "Summary for Mr Anand", href: `${base()}/owner` }, { text: "A family's share", href: `${base()}/family/family-01` }] });
  return { subject: `Anchorline pilot · ${dayLabel(d.date)} · pre-open report`, title: `Pre-open report, ${dayLabel(d.date)}`, blocks: b };
}
export async function sendReport(kind: "report" | "report_on_request" = "report", inReplyTo?: string, to?: string): Promise<string> {
  const d = await collectReport();
  const r = reportBlocks(d);
  await sendEmail({ to: kind === "report" ? env().REPORT_TO : to ?? env().CONTROL_SENDER, subject: r.subject, title: r.title, blocks: r.blocks, kind, inReplyTo });
  // While a test address is on, it gets a copy. A failed copy must never make the real report go out twice.
  const test = testSender();
  if (kind === "report" && test && test.address !== env().REPORT_TO.trim().toLowerCase()) await sendEmail({ to: test.address, subject: r.subject, title: r.title, blocks: r.blocks, kind: "report_copy" }).catch((e) => console.error("[report copy]", e));
  return `sent: ${list(d.bought.length, "buy")}, ${list(d.sold.length, "sale")}, ${list(d.planned.length, "trade")} planned`;
}
