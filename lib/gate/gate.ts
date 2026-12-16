import { LIMITS, SCHEDULE, type Rules } from "../config/rules";
import type { GateCheck } from "../db/schema";
import { addMin, fmtEt } from "../time/et";
import { computeDeadline, inWindow, type Session } from "../time/sessions";
import { sizePosition } from "./sizing";

export interface GateProposal { ticker: string; action: string; conviction: number; suggestedWeightPct: number | null; stopPct: number | null; takeProfitPct: number | null; decidedAt: Date; intraday: boolean }
export interface GateEvent { url: string; excerpt: string; textSha256: string; publishedAt: Date; eventType: string | null; linkOk: boolean | null }
export interface GateState {
  now: Date; phase: "plan" | "execute"; sessions: Session[]; pilotStart: string; pilotEnd: string; today: string; marketOpen: boolean;
  equity: number; /** Cash minus money already committed to unfilled buys. */ cash: number; dayStartEquity: number;
  held: string[]; enteredToday: string[]; openCount: number; entriesToday: number;
  asset: { tradable: boolean; active: boolean; exchange: string; name: string } | null; sector: string | null; lastPrice: number | null; limitPrice: number | null; pctChange: number | null; avgDollarVolume: number | null;
  eventUsed: boolean; trust: number; macroBlackout: string | null; ruleVersion: number;
}
export interface GateOutcome { approved: boolean; checks: GateCheck[]; qty: number; weightPct: number; limitPrice: number | null; deadline: Date | null; failed: string[] }

const LEVERAGED = /\b(ultra(pro|short)?|[23]x|-1x|1\.5x|inverse|leveraged|bull \dx|bear|direxion daily|short (qqq|s&p|dow|russell))\b/i;
const FUND = /\b(etf|etn|fund|proshares|direxion|ishares|spdr)\b/i;
export const isLeveragedFund = (name: string) => LEVERAGED.test(name) && (FUND.test(name) || /[23]x/i.test(name));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const SECTOR_WORDS: Record<string, RegExp> = {
  tech: /tech|software|semiconductor|communications|internet|hardware|electronic/i, pharma: /pharma|biotech|life sciences|drug/i, biotech: /biotech|pharma|life sciences/i, health: /health|pharma|biotech|medical|life sciences/i,
  energy: /energy|oil|gas|coal/i, oil: /energy|oil|gas/i, bank: /bank|financ/i, financ: /bank|financ|insur/i, chip: /semiconductor/i, retail: /retail/i, auto: /auto/i, crypto: /financ|software/i, defen: /aerospace|defen/i, mining: /metal|mining/i, airline: /airline|travel/i, real: /real estate|reit/i,
};
/** "tech" must also match "Semiconductors". An unknown sector counts as blocked while any sector block is in force. */
export function sectorBlocked(sector: string | null, blocked: string[]): string | null {
  if (!blocked.length) return null;
  if (!sector) return "sector unknown while a sector block is in force";
  for (const b of blocked) {
    const nb = norm(b).replace(/(stocks|companies|sector|industry)$/, "");
    if (norm(sector).includes(nb) || nb.includes(norm(sector))) return b;
    for (const [w, rx] of Object.entries(SECTOR_WORDS)) if (nb.includes(w) && rx.test(sector)) return b;
  }
  return null;
}

/** Pure: no clock, no database, no network. Every check is recorded with its value and limit, whether or not it passes. */
export function evaluateGate(p: GateProposal, e: GateEvent | null, s: GateState, r: Rules): GateOutcome {
  const checks: GateCheck[] = [];
  const add = (id: number, name: string, passed: boolean, value: string, limit: string, note?: string) => { checks.push({ id, name, passed, value, limit, ...(note ? { note } : {}) }); };
  const pct = (x: number | null) => (x === null || !Number.isFinite(x) ? "no data" : `${x.toFixed(2)}%`);
  const usd = (x: number | null) => (x === null ? "no data" : `$${x.toLocaleString("en-US", { maximumFractionDigits: 2 })}`);
  const session = s.sessions.find((x) => x.date === s.today) ?? null;

  const inPilot = s.today >= s.pilotStart && s.today <= s.pilotEnd && inWindow(s.sessions, s.pilotStart, s.pilotEnd).some((x) => x.date === s.today);
  add(1, "Trading on, inside the pilot", !r.trading_paused && inPilot, `${r.trading_paused ? "paused" : "on"}, ${s.today}`, `on, ${s.pilotStart} to ${s.pilotEnd}`);

  if (s.phase === "plan") add(2, "Market hours", true, "planned before the open", "re-checked when the order is placed", "Checked again at execution");
  else {
    const early = session && s.now < addMin(session.open, SCHEDULE.noEntryFirstMin), late = session && s.now >= addMin(session.close, -SCHEDULE.noEntryLastMin);
    add(2, "Market hours", !!session && s.marketOpen && !early && !late && !s.macroBlackout, s.marketOpen ? `open, ${fmtEt(s.now)}` : "closed", `open, not the first ${SCHEDULE.noEntryFirstMin} or last ${SCHEDULE.noEntryLastMin} minutes, not within ${LIMITS.macroBlackoutMin} minutes of a major release`, s.macroBlackout ?? undefined);
  }

  const age = e ? (p.decidedAt.getTime() - e.publishedAt.getTime()) / 3_600_000 : Infinity;
  const maxAge = p.intraday ? LIMITS.newsMaxAgeHoursIntraday : LIMITS.newsMaxAgeHoursPreopen;
  const complete = !!e && /^https?:\/\//.test(e.url) && e.excerpt.length > 0 && /^[0-9a-f]{64}$/.test(e.textSha256);
  const typeOk = !!e?.eventType && r.allowed_event_types.some((t) => t === e.eventType);
  add(3, "Linked to fresh news", p.action === "BUY" && complete && e!.linkOk !== false && age >= -0.1 && age <= maxAge && !s.eventUsed && typeOk,
    !e ? "no event" : !complete ? "link, text or hash missing" : e.linkOk === false ? "link does not open" : s.eventUsed ? "event already used" : !typeOk ? `${e.eventType} not allowed` : `${age.toFixed(1)} hours old`, `link, saved text and hash; at most ${maxAge} hours old; used once; allowed type`);

  const secBlock = sectorBlocked(s.sector, r.blocked_sectors);
  const why = !s.asset || !s.asset.tradable || !s.asset.active ? "not tradable at Alpaca" : /otc/i.test(s.asset.exchange) ? "OTC listing" : isLeveragedFund(s.asset.name) ? "leveraged or inverse fund"
    : s.lastPrice === null || s.lastPrice < r.min_price_usd ? `price ${usd(s.lastPrice)}` : s.avgDollarVolume === null || s.avgDollarVolume < r.min_dollar_volume_usd ? `daily volume ${usd(s.avgDollarVolume)}`
    : s.held.includes(p.ticker) ? "already held" : s.enteredToday.includes(p.ticker) ? "already traded today" : r.blocked_tickers.includes(p.ticker) ? "ticker blocked" : r.allowed_tickers.length && !r.allowed_tickers.includes(p.ticker) ? "not on the allowed list" : secBlock ? `sector blocked (${secBlock})` : null;
  add(4, "Tradable, liquid, not held, not blocked", why === null, why ?? `${usd(s.lastPrice)}, ${usd(Math.round((s.avgDollarVolume ?? 0) / 1e6))}M a day`, `at least ${usd(r.min_price_usd)} and ${usd(r.min_dollar_volume_usd / 1e6)}M a day; not held or traded today; not blocked`);

  const size = s.limitPrice ? sizePosition({ conviction: p.conviction, trust: s.trust, suggestedWeightPct: p.suggestedWeightPct, equity: s.equity, cash: s.cash, limitPrice: s.limitPrice, rules: r }) : { weightPct: 0, qty: 0, limitedByCash: false };
  const cap = Math.min(r.max_entry_pct, r.max_position_pct);
  add(5, "Position size", size.qty >= 1 && size.weightPct <= cap + 1e-9, size.qty ? `${size.weightPct.toFixed(2)}% (${size.qty} shares)` : "no whole share fits", `at most ${cap}% at entry, ${r.max_position_pct}% at any time`, size.limitedByCash ? "Made smaller to keep the cash floor" : undefined);

  const after = s.cash - size.qty * (s.limitPrice ?? 0) * (1 + LIMITS.cashBufferPct / 100);
  add(6, "Cash floor", after > 0 && s.equity > 0 && (after / s.equity) * 100 >= r.min_cash_pct - 1e-9, s.equity > 0 ? `${((after / s.equity) * 100).toFixed(2)}% left after the order` : "no data", `at least ${r.min_cash_pct}% of the portfolio, from cash only, with a ${LIMITS.cashBufferPct}% buffer`);
  add(7, "Number of positions", s.openCount < r.max_open_positions && s.entriesToday < r.max_new_entries_per_day, `${s.openCount} open, ${s.entriesToday} new today`, `under ${r.max_open_positions} open and ${r.max_new_entries_per_day} new a day`);
  const day = s.dayStartEquity > 0 ? ((s.equity - s.dayStartEquity) / s.dayStartEquity) * 100 : 0;
  add(8, "Daily loss halt", day > -r.daily_loss_halt_pct, pct(day), `above -${r.daily_loss_halt_pct}% on the day`);
  add(9, "Conviction and source trust", p.conviction >= r.min_conviction && s.trust >= r.min_source_trust, `conviction ${p.conviction.toFixed(2)}, trust ${s.trust.toFixed(2)}`, `at least ${r.min_conviction} and ${r.min_source_trust}`);
  add(10, "Not chasing a gap", s.pctChange !== null && s.pctChange <= r.max_gap_chase_pct, pct(s.pctChange), `at most ${r.max_gap_chase_pct}% above the previous close`);
  const deadline = computeDeadline(s.today, s.sessions, r.max_hold_days, s.pilotEnd, SCHEDULE.exitsDoneBeforeClose, r.hold_over_weekend);
  const refTime = s.phase === "plan" && session ? addMin(session.open, SCHEDULE.noEntryFirstMin) : s.now;
  const intradayOnly = s.today === lastSession(s);
  const stopsOk = !!p.stopPct && !!p.takeProfitPct && p.stopPct >= r.stop_pct.min - 1e-9 && p.stopPct <= r.stop_pct.max + 1e-9 && p.takeProfitPct >= r.take_profit_pct.min - 1e-9 && p.takeProfitPct <= r.take_profit_pct.max + 1e-9;
  add(11, "Exit planned", !!deadline && deadline.getTime() - refTime.getTime() >= 30 * 60_000 && stopsOk, deadline ? `out by ${fmtEt(deadline)}${stopsOk ? `, stop ${p.stopPct}%, target ${p.takeProfitPct}%` : ", stop or target outside the rules"}` : "no valid exit time", `within ${r.max_hold_days} trading days and the pilot; stop and target set`, intradayOnly ? "Last pilot day: bought and sold the same day" : undefined);
  add(12, "Rule version stamped", s.ruleVersion > 0, `version ${s.ruleVersion}`, "recorded on every trade");

  const failed = checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.value} (needs ${c.limit})`);
  return { approved: failed.length === 0, checks, qty: size.qty, weightPct: size.weightPct, limitPrice: s.limitPrice, deadline, failed };
}
const lastSession = (s: GateState) => [...s.sessions].reverse().find((x) => x.date <= s.pilotEnd)?.date;
