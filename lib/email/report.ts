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

/** Pure: the same data always gives the same email, which is what the snapshot test relies on. */
export function reportBlocks(d: ReportData): { subject: string; title: string; blocks: Block[] } {
  const b: Block[] = [];
  b.push({ p: [{ text: usd(d.equity), bold: true }, ` in the portfolio. ${d.dayPct !== null ? "Last session " : ""}`, ...(d.dayPct !== null ? [{ text: pct(d.dayPct), tone: tone(d.dayPct) } as Inline, ". "] : []), "Since the start ", { text: pct(d.sincePct), tone: tone(d.sincePct) }, `, against ${pct(d.spyPct)} for the S&P 500.`] });
  if (d.first && d.baseline) b.push({ note: [`This is the first report. The system went live at ${fmtBoth(new Date(d.baseline.at))}, so there is no earlier history.`] });
  const acted = d.bought.length + d.sold.length + d.trimmed.length;
  if (!acted) b.push({ note: [d.first ? "Nothing has been bought or sold yet." : "Nothing was bought or sold since the last report."] });
  if (!d.planned.length) b.push({ note: [{ text: "No trades planned for today. ", bold: true }, d.why] });

  if (d.bought.length) b.push({ h: `Bought since the last report (${d.bought.length})` }, { list: d.bought.map((t) => [{ text: t.ticker, bold: true }, `, ${t.qty} shares at ${usd(t.price ?? 0, 2)}. Why: ${t.reason}.`, ...links(t)]) });
  if (d.sold.length) b.push({ h: `Sold since the last report (${d.sold.length})` }, { list: d.sold.map((t) => [{ text: t.ticker, bold: true }, ", ", { text: `${pct(t.returnPct)} (${usd(t.pnlUsd ?? 0)})`, tone: tone(t.returnPct) }, `. Sold because ${t.exit ?? "it was closed"}. Bought on: ${t.reason}.`, ...links(t)]) });
  if (d.trimmed.length) b.push({ h: "Reduced" }, { list: d.trimmed.map((t) => [{ text: t.ticker, bold: true }, `, ${t.trimmed} of ${t.qty} shares sold to stay inside the rules.`, ...links(t)]) });
  if (d.open.length) b.push({ h: `Open positions (${d.open.length})` }, { list: d.open.map((t) => [{ text: t.ticker, bold: true }, ", ", { text: pct(t.unrealizedPct), tone: tone(t.unrealizedPct) }, ` so far. Must be sold by ${fmtEt(t.deadline)}. `, { text: "Trade card", href: t.card }]) });

  if (d.planned.length) b.push({ h: `Planned for today's open (${d.planned.length})` }, { p: ["Each is checked again at fresh prices before an order is placed."] }, { list: d.planned.map((x) => [{ text: x.ticker, bold: true }, `${x.weightPct ? `, about ${x.weightPct.toFixed(1)}%` : ""}. ${x.thesis} `, { text: x.sourceName, href: x.url }]) });
  if (d.ideas.length) b.push({ h: "Ideas we did not trade" }, { list: d.ideas.slice(0, 4).map((x) => [{ text: x.ticker, bold: true }, ": ", { text: x.title, href: x.url }, `. ${x.why}`]) });

  b.push({ h: "Rules in force" }, { p: [`Version ${d.ruleVersion}. ${ruleSummary(d.rules)}`] });
  if (d.ruleChanges.length) b.push({ list: d.ruleChanges.map((c) => [{ text: `Changed in version ${c.version} (${fmtBoth(c.at)}): `, bold: true }, c.lines.join("; ") || c.note || ""]) });
  if (d.mail.length) b.push({ h: "Emails handled" }, { list: d.mail.slice(-8).map((m) => [`${m.from}, "${m.subject}": ${m.action}`]) });

  b.push({ h: "Progress and running" }, { rows: [
    ["Completed trades", `${d.pace.completed} of ${d.pace.target}${d.pace.sessionsLeft && d.pace.completed < d.pace.target ? `, ${d.pace.requiredPerSession.toFixed(1)} a day needed` : ""}`],
    ...(d.movers.length ? [["Source trust", d.movers.map((m) => `${m.name} ${m.before.toFixed(2)} → ${m.after.toFixed(2)}`).join("; ")] as [string, Inline]] : []),
    ["Cost of the last trading day", d.cost ? `${usd(d.cost.total, 2)}${d.cost.perTrade ? `, ${usd(d.cost.perTrade, 2)} per completed trade` : ""}${d.cost.estimated ? " (estimated)" : ""}` : "no data yet"],
    ["Rule breaches found at the broker", d.audit ? String(d.audit.breaches.length) : "not checked yet"],
    ["Today's economic releases", d.macro.length ? d.macro.map((m) => `${m.time} ET ${m.name}`).join("; ") : "none on our calendar"],
    ["System", d.health.length ? d.health.join(". ") : "all jobs and sources healthy"],
  ] });
  if (d.pace.behind && d.pace.started && d.pace.sessionsLeft) b.push({ p: [`Fewer trades than planned so far, so the system is reading more stories. The bar for a trade stays where it is.`] });
  b.push({ p: [{ text: "Full detail for Karthik", href: `${base()}/karthik` }, " · ", { text: "Summary for Mr Anand", href: `${base()}/owner` }, " · ", { text: "A family's share", href: `${base()}/family/family-01` }] });
  return { subject: `Anchorline pilot · ${dayLabel(d.date)} · pre-open report`, title: `Pre-open report, ${dayLabel(d.date)}`, blocks: b };
}
export async function sendReport(kind: "report" | "report_on_request" = "report", inReplyTo?: string): Promise<string> {
  const d = await collectReport();
  const r = reportBlocks(d);
  await sendEmail({ to: kind === "report" ? env().REPORT_TO : env().CONTROL_SENDER, subject: r.subject, title: r.title, blocks: r.blocks, kind, inReplyTo });
  return `sent: ${list(d.bought.length, "buy")}, ${list(d.sold.length, "sale")}, ${list(d.planned.length, "trade")} planned`;
}
