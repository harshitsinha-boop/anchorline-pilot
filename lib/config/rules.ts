import { z } from "zod";

export const EVENT_TYPES = [
  "earnings_beat_raise", "earnings_miss", "guidance_raise", "guidance_cut", "fda_approval", "fda_setback", "contract_win",
  "acquirer", "acquisition_target", "analyst_upgrade", "analyst_downgrade", "insider_buying", "buyback", "offering_dilution",
  "legal_regulatory", "exec_change", "product", "index_change", "macro", "other",
] as const;
/** Plain names, with the right article, for anything a person reads. */
export const EVENT_LABELS: Record<(typeof EVENT_TYPES)[number], string> = {
  earnings_beat_raise: "an earnings beat", earnings_miss: "an earnings miss", guidance_raise: "a raised outlook", guidance_cut: "a lowered outlook", fda_approval: "a drug or device approval", fda_setback: "a regulatory setback",
  contract_win: "a contract win", acquirer: "an acquisition", acquisition_target: "a takeover offer", analyst_upgrade: "an analyst upgrade", analyst_downgrade: "an analyst downgrade", insider_buying: "insider buying", buyback: "a share buyback",
  offering_dilution: "a share sale", legal_regulatory: "a legal or regulatory event", exec_change: "an executive change", product: "a product announcement", index_change: "an index change", macro: "economic news", other: "other news",
};
export const eventLabel = (t: string | null | undefined) => (t && t in EVENT_LABELS ? EVENT_LABELS[t as EventType] : "news");
export const eventName = (t: string | null | undefined) => { const s = eventLabel(t).replace(/^an? /, ""); return s.charAt(0).toUpperCase() + s.slice(1); };
export type EventType = (typeof EVENT_TYPES)[number];

const pct = (min: number, max: number) => z.number().min(min).max(max);
const range = (min: number, max: number) => z.object({ min: pct(min, max), max: pct(min, max) }).refine((r) => r.min <= r.max, "min must not exceed max");

/** The whole rule book. Every field can be changed by an email from the control sender. */
export const rulesSchema = z.object({
  max_position_pct: pct(1, 100),
  max_entry_pct: pct(0.5, 100),
  min_cash_pct: pct(0, 95),
  max_hold_days: z.number().int().min(1).max(10),
  hold_over_weekend: z.boolean(),
  max_open_positions: z.number().int().min(0).max(50),
  max_new_entries_per_day: z.number().int().min(0).max(50),
  stop_pct: range(0.5, 20),
  take_profit_pct: range(0.5, 50),
  daily_loss_halt_pct: pct(0.5, 50),
  min_conviction: z.number().min(0).max(1),
  min_source_trust: z.number().min(0).max(1),
  max_gap_chase_pct: pct(0.5, 50),
  min_price_usd: z.number().min(1).max(10_000),
  min_dollar_volume_usd: z.number().min(0).max(10_000_000_000),
  blocked_tickers: z.array(z.string().regex(/^[A-Z.]{1,6}$/)).max(200),
  allowed_tickers: z.array(z.string().regex(/^[A-Z.]{1,6}$/)).max(200),
  blocked_sectors: z.array(z.string().min(2).max(60)).max(50),
  allowed_event_types: z.array(z.enum(EVENT_TYPES)).min(1),
  sources_disabled: z.array(z.string().max(60)).max(50),
  report_time_et: z.string().regex(/^(0[4-9]):[0-5]\d$/, "04:00 to 09:59 ET"),
  trading_paused: z.boolean(),
  target_trades: z.number().int().min(0).max(200),
  policy_notes: z.array(z.string().min(3).max(400)).max(20),
});
export type Rules = z.infer<typeof rulesSchema>;
export type RulePatch = Partial<Rules>;

export const DEFAULT_RULES: Rules = {
  max_position_pct: 10, max_entry_pct: 8.5, min_cash_pct: 15, max_hold_days: 2, hold_over_weekend: false, max_open_positions: 14, max_new_entries_per_day: 10,
  stop_pct: { min: 2, max: 5 }, take_profit_pct: { min: 3, max: 10 }, daily_loss_halt_pct: 3, min_conviction: 0.6, min_source_trust: 0.35,
  max_gap_chase_pct: 8, min_price_usd: 5, min_dollar_volume_usd: 20_000_000,
  blocked_tickers: [], allowed_tickers: [], blocked_sectors: [],
  allowed_event_types: EVENT_TYPES.filter((t) => t !== "acquisition_target"),
  sources_disabled: [], report_time_et: "08:45", trading_paused: false, target_trades: 20, policy_notes: [],
};

export const RULE_LABELS: Record<keyof Rules, string> = {
  max_position_pct: "Largest position (% of portfolio)", max_entry_pct: "Largest new position (% of portfolio)", min_cash_pct: "Cash floor (% of portfolio)",
  max_hold_days: "Longest holding period (trading days)", hold_over_weekend: "Hold over a weekend or market holiday", max_open_positions: "Open positions at once", max_new_entries_per_day: "New positions per day",
  stop_pct: "Stop-loss range (%)", take_profit_pct: "Take-profit range (%)", daily_loss_halt_pct: "Daily loss that halts new buying (%)",
  min_conviction: "Lowest conviction", min_source_trust: "Lowest source trust", max_gap_chase_pct: "Biggest price gap we will chase (%)",
  min_price_usd: "Lowest share price ($)", min_dollar_volume_usd: "Lowest daily dollar volume ($)", blocked_tickers: "Blocked tickers",
  allowed_tickers: "Only these tickers (empty = any)", blocked_sectors: "Blocked sectors", allowed_event_types: "Allowed event types", sources_disabled: "Sources switched off",
  report_time_et: "Report time (ET)", trading_paused: "Trading paused", target_trades: "Completed trades wanted", policy_notes: "Policy notes (enforced by judgement)",
};

/** Timings and thresholds that are not pilot conditions. ET unless noted. */
export const SCHEDULE = {
  ingestStart: "04:00", ingestEnd: "20:00", plan: "08:30", planUntil: "11:00", reportUntil: "12:00",
  anandPick: "09:30", execute: "09:40", executeUntil: "11:30", monitorStart: "09:45",
  /** Minutes before the session close, so early closes work without special cases. */
  monitorStopBeforeClose: 30, exitsBeforeClose: 20, exitsDoneBeforeClose: 10, noEntryFirstMin: 10, noEntryLastMin: 15,
  reconcileAfterClose: 15, learnAfterClose: 45, finalAfterClose: 60,
  tickBudgetMs: 50_000,
} as const;

export const LIMITS = {
  newsMaxAgeHoursPreopen: 18, newsMaxAgeHoursIntraday: 2, excerptMaxChars: 4000, triageBatch: 40, triageMaxPerTick: 120,
  shortlist: 16, shortlistWide: 24, shortlistIntraday: 4, shortlistIntradayWide: 8, decideChunk: 4,
  /** A buy still waiting at this age is cancelled at the next check. Just under two minutes, so the check two minutes after the open catches it. */
  entryTimeoutMin: 1.5,
  limitSlippagePct: 0.2, cashBufferPct: 1, baseWeightPct: 5.5, minWeightPct: 2,
  /** A holding is trimmed once it passes this share of the position cap, back to trimTarget of it. */
  trimTrigger: 0.95, trimTarget: 0.85, macroBlackoutMin: 10, replyMaxPerDay: 25, confirmTtlHours: 72,
  /** The search for ideas is paced to reach the trade target within this many sessions, and carries on after it. */
  paceSessions: 3,
} as const;

/** Changes past these lines need a one-time code before they apply. */
export const CORE_SAFETY = { maxPositionPct: 20, minCashPct: 5, maxDailyLossHaltPct: 10, maxStopPct: 10 } as const;
