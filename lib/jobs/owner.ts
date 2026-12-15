import { kvSet } from "../db";
import { results } from "../email/final";
import { pct, usd } from "../email/report";
import { ownerSummary } from "../llm/writing";
import { now } from "../time/clock";
import { etDate } from "../time/et";
import { getAudit } from "./audit";
import { getPace } from "./portfolio";

export interface OwnerSummary { date: string; at: string; lines: string[] }
export async function writeOwnerSummary(): Promise<string> {
  const audit = await getAudit();
  const [r, pace] = await Promise.all([results(audit), getPace()]);
  const facts = { portfolio_usd: r.equity, return_pct: r.returnPct, sp500_pct: r.spyPct, everything_in_the_hottest_story_simulated_pct: r.anandPct, completed_trades: r.completed, target: r.target, win_rate_pct: r.winRate, best_trade: r.best && { ticker: r.best.ticker, pct: r.best.returnPct, news: r.best.reason }, worst_trade: r.worst && { ticker: r.worst.ticker, pct: r.worst.returnPct, news: r.worst.reason }, cash_pct: audit?.cashPct, largest_position_pct: audit?.largestPct, rule_breaches: audit?.breaches.length, sessions_left: pace.sessionsLeft };
  const fallback = [
    `The portfolio stands at ${usd(r.equity)}, ${pct(r.returnPct)} since the start, against ${pct(r.spyPct)} for the S&P 500.`,
    r.best ? `The best trade so far was ${r.best.ticker} (${pct(r.best.returnPct)}); the weakest was ${r.worst!.ticker} (${pct(r.worst!.returnPct)}).` : "No trade has been completed yet.",
    audit ? `${audit.cashPct.toFixed(0)}% is in cash, the largest holding is ${audit.largestPct.toFixed(1)}% of the total, and ${audit.breaches.length === 0 ? "no rule has been broken" : `${audit.breaches.length} rule problems were found`}.` : "The rules have not been checked against the broker yet.",
  ];
  await kvSet("owner_summary", { date: etDate(now()), at: now().toISOString(), lines: await ownerSummary(facts, fallback) } satisfies OwnerSummary);
  return "three lines written";
}
