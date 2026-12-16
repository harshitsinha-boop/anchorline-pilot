import { asc, eq } from "drizzle-orm";
import { getSessions } from "../broker";
import { env } from "../config/env";
import { sourceDef } from "../config/sources";
import { getDb, kvSet } from "../db";
import { anandMode, dailyCosts, emails, snapshots, sources, trades } from "../db/schema";
import { runAudit, type Audit } from "../jobs/audit";
import { getBaseline } from "../jobs/snapshots";
import { finalVerdict, type Verdict } from "../llm/writing";
import { getRules } from "../rules";
import { now } from "../time/clock";
import { etDate, fmtDay } from "../time/et";
import { holdingDay } from "../time/sessions";
import type { Block } from "./html";
import { compareBars, pct, usd } from "./report";
import { tradeLines, type TradeLine } from "./report-data";
import { base, sendEmail } from "./send";

export interface Results {
  equity: number; start: number; returnPct: number; spyPct: number | null; anandPct: number | null; completed: number; target: number; wins: number; winRate: number | null; avgHoldDays: number | null; avgReturnPct: number | null; maxDrawdownPct: number; best: TradeLine | null; worst: TradeLine | null;
  trades: TradeLine[]; trust: { name: string; from: number; to: number }[]; lessons: string[]; costs: { days: number; total: number; perDay: number; perTrade: number | null; estimated: boolean }; audit: Audit | null;
}
/** Largest fall from a peak, over every stored snapshot. */
export function maxDrawdown(equity: number[]): number { let peak = -Infinity, worst = 0; for (const e of equity) { peak = Math.max(peak, e); worst = Math.min(worst, (e - peak) / peak); } return worst * 100; }
export async function results(audit: Audit | null): Promise<Results> {
  const db = await getDb();
  const [closed, snaps, base_, cs, an, src, ss, { rules }] = await Promise.all([db.select().from(trades).where(eq(trades.status, "closed")).orderBy(asc(trades.exitAt)), db.select().from(snapshots).orderBy(asc(snapshots.at)), getBaseline(), db.select().from(dailyCosts), db.select().from(anandMode).orderBy(asc(anandMode.date)), db.select().from(sources), getSessions(), getRules()]);
  const start = base_?.equity ?? 100_000, last = snaps.at(-1);
  const equity = audit?.equity ?? last?.equity ?? start;
  const lines = await tradeLines(closed);
  const by = [...lines].sort((a, b) => (b.returnPct ?? 0) - (a.returnPct ?? 0));
  const wins = closed.filter((t) => (t.pnlUsd ?? 0) > 0).length, total = cs.reduce((a, c) => a + c.totalUsd, 0), spy = snaps.filter((s) => s.spyClose).at(-1)?.spyClose;
  const avg = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : null);
  return {
    equity, start, returnPct: ((equity - start) / start) * 100, spyPct: base_?.spy && spy ? ((spy - base_.spy) / base_.spy) * 100 : null, anandPct: an.length ? ((an.at(-1)!.equity - start) / start) * 100 : null,
    completed: closed.length, target: rules.target_trades, wins, winRate: closed.length ? (wins / closed.length) * 100 : null, avgHoldDays: avg(closed.filter((t) => t.entryAt && t.exitAt).map((t) => holdingDay(etDate(t.entryAt!), etDate(t.exitAt!), ss))), avgReturnPct: avg(closed.map((t) => t.returnPct ?? 0)),
    maxDrawdownPct: maxDrawdown(snaps.map((s) => s.equity)), best: by[0] ?? null, worst: by.at(-1) ?? null, trades: lines,
    trust: src.map((s) => ({ name: sourceDef(s.key).name, from: s.priorAlpha / (s.priorAlpha + s.priorBeta), to: s.trust })).filter((s) => Math.abs(s.to - s.from) >= 0.005).sort((a, b) => b.to - b.from - (a.to - a.from)), lessons: closed.flatMap((t) => (t.lesson ? [t.lesson] : [])).filter((x, i, a) => a.indexOf(x) === i).slice(-6),
    costs: { days: cs.length, total, perDay: cs.length ? total / cs.length : 0, perTrade: closed.length ? total / closed.length : null, estimated: cs.some((c) => c.estimated) }, audit,
  };
}
export const VERDICT_WORDS: Record<Verdict["verdict"], string> = { go: "Go", go_with_conditions: "Go, with conditions", no_go: "No go" };
export async function sendFinal(): Promise<string> {
  const db = await getDb();
  if ((await db.select({ id: emails.id }).from(emails).where(eq(emails.kind, "final"))).length) return "already sent";
  const r = await results(await runAudit());
  const ahead = r.spyPct !== null && r.returnPct > r.spyPct, clean = (r.audit?.breaches.length ?? 0) === 0;
  const facts = { return_pct: r.returnPct, sp500_pct: r.spyPct, anand_mode_simulated_pct: r.anandPct, completed_trades: r.completed, target: r.target, win_rate_pct: r.winRate, average_return_per_trade_pct: r.avgReturnPct, largest_drawdown_pct: r.maxDrawdownPct, rule_breaches: r.audit?.breaches.length ?? null, running_cost_usd: r.costs.total, source_trust: r.trust, lessons: r.lessons };
  const v = await finalVerdict(facts, {
    verdict: clean ? "go_with_conditions" : "no_go",
    case_for: [clean ? "Every rule held for the whole pilot, checked against the broker's own records." : "Every trade can be traced to a dated news item.", ...(ahead ? [`The portfolio returned ${pct(r.returnPct)} against ${pct(r.spyPct)} for the S&P 500.`] : []), `Running it cost ${usd(r.costs.perDay, 2)} a day.`],
    case_against: [`${r.completed} trades in one week is far too few to tell skill from luck.`, ...(ahead ? [] : [`It did not beat the S&P 500 over the week (${pct(r.returnPct)} against ${pct(r.spyPct)}).`]), "Paper fills are kinder than real ones, so real results would be somewhat worse."],
    recommendation: "Keep running it on paper for at least three months with the same rules before any real money is considered, and review source trust each month.",
  });
  await kvSet("final", { at: now().toISOString(), results: { ...r, trades: [] }, verdict: v });
  const blocks: Block[] = [
    { stats: [{ label: "Final value", value: usd(r.equity) }, { label: "Result", value: pct(r.returnPct), tone: r.returnPct < 0 ? "bad" : "good" }, { label: "Completed trades", value: `${r.completed} of ${r.target}` }] },
    compareBars(r.returnPct, r.spyPct, r.anandPct),
    { note: [{ text: `${VERDICT_WORDS[v.verdict]}. `, bold: true }, v.recommendation] },
    { h: "For" }, { list: v.case_for.map((x) => [x]) }, { h: "Against" }, { list: v.case_against.map((x) => [x]) },
    { h: "Results" }, { rows: [["Completed trades", `${r.completed} (target ${r.target})`], ["Win rate", r.winRate === null ? "no data" : `${r.winRate.toFixed(0)}% (${r.wins} of ${r.completed})`], ["Average result per trade", pct(r.avgReturnPct)], ["Average holding time", r.avgHoldDays === null ? "no data" : `${r.avgHoldDays.toFixed(1)} trading days`], ["Largest fall from a peak", pct(r.maxDrawdownPct)], ["Running cost", `${usd(r.costs.perDay, 2)} a day, ${r.costs.perTrade === null ? "no completed trades" : `${usd(r.costs.perTrade, 2)} per completed trade`}${r.costs.estimated ? " (estimated)" : ""}`]] },
    { h: `Were any rules broken? ${clean ? "No" : "Yes"}` }, { p: ["Checked against the broker's own account, orders and fills:"] }, { list: (r.audit?.checks ?? []).map((c) => [{ text: `${c.ok ? "Held" : "Broken"}: `, bold: true, tone: c.ok ? "good" : "bad" }, `${c.label}. ${c.value} (limit: ${c.limit})`]) }, ...(clean ? [] : [{ list: r.audit!.breaches.map((b) => [b.detail]) } as Block]),
    ...(r.trust.length ? [{ h: "Which sources earned or lost trust" } as Block, { rows: r.trust.map((t) => [t.name, `${t.from.toFixed(2)} → ${t.to.toFixed(2)}`]) } as Block] : []),
    ...(r.lessons.length ? [{ h: "What the system learned" } as Block, { list: r.lessons.map((l) => [l]) } as Block] : []),
    { h: `Every completed trade (${r.trades.length})` }, ...(r.trades.length ? [{ bars: r.trades.map((t) => ({ label: t.ticker, value: t.returnPct ?? 0, text: pct(t.returnPct) })) } as Block] : []), { list: r.trades.map((t) => [{ text: t.ticker, bold: true }, ` ${pct(t.returnPct)} (${usd(t.pnlUsd ?? 0)}), sold because ${t.exit ?? "it was closed"}. Bought on: ${t.reason}. `, { text: t.sourceName, href: t.url }, " · ", { text: "trade card", href: t.card }]) },
  ];
  await sendEmail({ to: env().REPORT_TO, subject: `Anchorline pilot · final report · ${fmtDay(env().PILOT_START)} to ${fmtDay(env().PILOT_END)}`, title: "Final report on the news-driven pilot", blocks, kind: "final" });
  return `final report sent: ${VERDICT_WORDS[v.verdict]} (${base()})`;
}
