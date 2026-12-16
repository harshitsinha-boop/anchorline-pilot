import { LIMITS, type Rules } from "../config/rules";
export interface SizeInput { conviction: number; trust: number; suggestedWeightPct: number | null; equity: number; cash: number; limitPrice: number; rules: Rules }
export interface Size { weightPct: number; qty: number; limitedByCash: boolean }

/** weight = clamp(5.5% × (0.5 + conviction) × (0.5 + trust), 2%, cap), never above the model's own suggestion. */
export function targetWeight(i: Pick<SizeInput, "conviction" | "trust" | "suggestedWeightPct" | "rules">): number {
  const cap = Math.min(i.rules.max_entry_pct, i.rules.max_position_pct);
  const raw = LIMITS.baseWeightPct * (0.5 + i.conviction) * (0.5 + i.trust);
  const w = Math.min(cap, Math.max(LIMITS.minWeightPct, raw));
  return i.suggestedWeightPct !== null && i.suggestedWeightPct > 0 ? Math.min(w, i.suggestedWeightPct) : w;
}
/** Whole shares only, because bracket orders need them. Shrinks to fit the cash above the floor when that still leaves a useful position. */
export function sizePosition(i: SizeInput): Size {
  const w = targetWeight(i);
  if (!(i.limitPrice > 0) || !(i.equity > 0)) return { weightPct: 0, qty: 0, limitedByCash: false };
  const qty = Math.floor((i.equity * w) / 100 / i.limitPrice);
  const room = i.cash - (i.equity * i.rules.min_cash_pct) / 100;
  const fit = Math.floor(room / (i.limitPrice * (1 + LIMITS.cashBufferPct / 100)));
  if (fit < qty && (fit * i.limitPrice) / i.equity >= LIMITS.minWeightPct / 100) return { weightPct: ((fit * i.limitPrice) / i.equity) * 100, qty: fit, limitedByCash: true };
  return { weightPct: ((qty * i.limitPrice) / i.equity) * 100, qty, limitedByCash: false };
}
export const entryLimit = (ask: number) => Math.round(ask * (1 + LIMITS.limitSlippagePct / 100) * 100) / 100;
