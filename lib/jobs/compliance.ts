import { eq } from "drizzle-orm";
import { getSessions } from "../broker";
import { env } from "../config/env";
import { LIMITS, SCHEDULE } from "../config/rules";
import { getDb } from "../db";
import { trades } from "../db/schema";
import { sectorBlocked } from "../gate/gate";
import { now } from "../time/clock";
import { etDate, fmtEt } from "../time/et";
import { computeDeadline } from "../time/sessions";
import { liveTrades, loadPortfolio } from "./portfolio";
import { exitTrade, trimTrade } from "./trades";

export interface Action { ticker: string; tradeId: string; kind: "exit" | "trim" | "deadline"; note: string; done: boolean }
/**
 * Holds every open position to the rules in force right now. It runs on each tick and straight after a rule change.
 * With `dryRun`, or with the market closed, it reports what has to happen and the next open tick does it.
 */
export async function enforceCompliance(dryRun = false): Promise<Action[]> {
  const out: Action[] = [];
  const p = await loadPortfolio();
  const { rules: r, version } = p.rules;
  const sessions = await getSessions();
  const act = async (a: Omit<Action, "done">, run: () => Promise<boolean>) => { out.push({ ...a, done: dryRun || !p.marketOpen ? false : await run() }); };
  const open = p.live.filter((t) => t.status === "open" && !t.exitOrderId);
  const gone = new Set<string>();

  for (const t of open) {
    const d = computeDeadline(etDate(t.entryAt ?? t.createdAt), sessions, r.max_hold_days, env().PILOT_END, SCHEDULE.exitsDoneBeforeClose, r.hold_over_weekend);
    if (d && +d !== +t.deadlineAt) { await (await getDb()).update(trades).set({ deadlineAt: d }).where(eq(trades.id, t.id)); out.push({ ticker: t.ticker, tradeId: t.id, kind: "deadline", note: `must now be sold by ${fmtEt(d)}`, done: true }); t.deadlineAt = d; }
    const sec = sectorBlocked(t.sector, r.blocked_sectors);
    const why = r.blocked_tickers.includes(t.ticker) ? `${t.ticker} is now blocked` : r.allowed_tickers.length && !r.allowed_tickers.includes(t.ticker) ? `${t.ticker} is no longer on the allowed list` : sec ? `its sector (${t.sector ?? "unknown"}) is now blocked` : null;
    if (why) { gone.add(t.id); await act({ ticker: t.ticker, tradeId: t.id, kind: "exit", note: `${why} (rule version ${version})` }, () => exitTrade(t, "rule_change", `${why} (rule version ${version})`)); }
    else if (now() > t.deadlineAt) { gone.add(t.id); await act({ ticker: t.ticker, tradeId: t.id, kind: "exit", note: "past its latest exit time" }, () => exitTrade(t, "time_limit", `Past its latest exit time, ${fmtEt(t.deadlineAt)}`)); }
  }
  let rest = open.filter((t) => !gone.has(t.id));
  if (rest.length > r.max_open_positions) {
    const extra = [...rest].sort((a, b) => (a.convictionAtEntry ?? 0) - (b.convictionAtEntry ?? 0)).slice(0, rest.length - r.max_open_positions);
    for (const t of extra) { gone.add(t.id); const note = `only ${r.max_open_positions} positions are allowed (rule version ${version}); this had the lowest conviction`; await act({ ticker: t.ticker, tradeId: t.id, kind: "exit", note }, () => exitTrade(t, "rule_change", note)); }
    rest = rest.filter((t) => !gone.has(t.id));
  }
  const eq$ = p.account.equity;
  const price = new Map(p.positions.map((x) => [x.symbol, x.currentPrice]));
  const held = rest.map((t) => ({ t, px: price.get(t.ticker) ?? 0 })).filter((x) => x.px > 0);
  // Cash below the floor by more than a point of drift means a rule changed: every holding shrinks by the same share.
  const cashPct = (p.account.cash / eq$) * 100;
  const gross = held.reduce((a, x) => a + x.px * x.t.openQty, 0);
  const willFree = open.filter((t) => gone.has(t.id)).reduce((a, t) => a + (price.get(t.ticker) ?? 0) * t.openQty, 0);
  const short = cashPct < r.min_cash_pct - 1 ? (eq$ * r.min_cash_pct) / 100 - p.account.cash - willFree : 0;
  const shrink = short > 0 && gross > 0 ? Math.min(1, short / gross) : 0;
  for (const { t, px } of held) {
    const w = ((px * t.openQty) / eq$) * 100;
    let target = t.openQty;
    let note = "";
    if (w > r.max_position_pct * LIMITS.trimTrigger) { target = Math.floor((eq$ * r.max_position_pct * LIMITS.trimTarget) / 100 / px); note = `because it was ${w.toFixed(1)}% of the portfolio against a ${r.max_position_pct}% cap`; }
    if (shrink) { const q = Math.floor(t.openQty * (1 - shrink)); if (q < target) { target = q; note = `to raise cash to the ${r.min_cash_pct}% floor`; } }
    const sell = t.openQty - target;
    if (sell > 0) await act({ ticker: t.ticker, tradeId: t.id, kind: "trim", note: `${sell} of ${t.openQty} shares, ${note}` }, () => trimTrade(t, sell, note));
  }
  return out;
}
export async function flattenAll(reason: "pause_close" | "pilot_end", note: string): Promise<{ closed: number; left: number }> {
  let closed = 0, left = 0;
  for (const t of await liveTrades()) {
    try { if (await exitTrade(t, reason, note)) closed++; else left++; } catch (e) { left++; console.error("[flatten]", e); }
  }
  left = Math.max(left, (await liveTrades()).length);
  return { closed, left };
}
