import { CORE_SAFETY, RULE_LABELS, rulesSchema, type RulePatch, type Rules } from "../config/rules";
import type { ParsedEmail } from "../llm/email-parse";
import { etDate, etToUtc } from "../time/et";
import { now } from "../time/clock";

export interface ChangePlan { patch: RulePatch; problems: string[]; needsCode: string[]; knockOn: string[]; effectiveAt: Date | null }
const LISTS = new Set<keyof Rules>(["blocked_tickers", "allowed_tickers", "blocked_sectors", "allowed_event_types", "sources_disabled", "policy_notes"]);
const clean = (f: keyof Rules, v: unknown): unknown => (Array.isArray(v) && (f === "blocked_tickers" || f === "allowed_tickers") ? v.map((x) => String(x).trim().replace(/^\$/, "").toUpperCase()) : v);

/** Pure. Turns what the model read into a checked patch; anything out of bounds is reported, never bent to fit. */
export function planChanges(p: ParsedEmail, cur: Rules): ChangePlan {
  const patch: Record<string, unknown> = {};
  const problems: string[] = [], needsCode: string[] = [], knockOn: string[] = [];
  for (const c of p.changes) {
    const f = c.field;
    let v: unknown;
    try { v = clean(f, JSON.parse(c.value_json)); } catch { problems.push(`${RULE_LABELS[f]}: the value could not be read`); continue; }
    if (c.op !== "set") {
      if (!LISTS.has(f)) { problems.push(`${RULE_LABELS[f]}: cannot add to or remove from a single value`); continue; }
      const now_ = (patch[f] ?? cur[f]) as unknown[], items = Array.isArray(v) ? v : [v];
      v = c.op === "add" ? [...new Set([...now_, ...items])] : now_.filter((x) => !items.some((i) => String(i).toLowerCase() === String(x).toLowerCase()));
    } else if (LISTS.has(f) && !Array.isArray(v)) v = clean(f, [v]);
    const ok = rulesSchema.shape[f].safeParse(v);
    if (!ok.success) { problems.push(`${RULE_LABELS[f]}: ${JSON.stringify(v)} is outside what the system can follow (${ok.error.issues[0]?.message ?? "invalid"})`); continue; }
    patch[f] = ok.data;
  }
  if (p.policy_note) { const notes = [...((patch.policy_notes as string[] | undefined) ?? cur.policy_notes), p.policy_note].slice(-20); patch.policy_notes = [...new Set(notes)]; }
  const out = patch as RulePatch;
  // New positions start at 80% of the cap, which leaves room for a winner to grow before it has to be trimmed.
  if (out.max_position_pct !== undefined && out.max_entry_pct === undefined) {
    const e = Math.round(out.max_position_pct * 80) / 100;
    if (e !== cur.max_entry_pct) { out.max_entry_pct = e; knockOn.push(`New positions will start at no more than ${e}%, to leave room under the ${out.max_position_pct}% cap.`); }
  }
  const cap = out.max_position_pct ?? cur.max_position_pct;
  if ((out.max_entry_pct ?? 0) > cap) { out.max_entry_pct = cap; knockOn.push(`A new position cannot be larger than the ${cap}% cap, so that is the limit used.`); }
  for (const k of Object.keys(out) as (keyof Rules)[]) if (JSON.stringify(out[k]) === JSON.stringify(cur[k])) delete out[k];

  if ((out.max_position_pct ?? 0) > CORE_SAFETY.maxPositionPct) needsCode.push(`a single stock could reach ${out.max_position_pct}% of the portfolio`);
  if (out.min_cash_pct !== undefined && out.min_cash_pct < CORE_SAFETY.minCashPct) needsCode.push(`the cash floor would fall to ${out.min_cash_pct}%`);
  if ((out.daily_loss_halt_pct ?? 0) > CORE_SAFETY.maxDailyLossHaltPct) needsCode.push(`buying would stop only after a ${out.daily_loss_halt_pct}% loss in one day`);
  if ((out.stop_pct?.max ?? 0) > CORE_SAFETY.maxStopPct) needsCode.push(`a stop-loss could be as far as ${out.stop_pct!.max}% away`);
  let effectiveAt: Date | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(p.effective) && p.effective > etDate(now())) effectiveAt = etToUtc(p.effective, "00:00");
  return { patch: out, problems, needsCode, knockOn, effectiveAt };
}
export function fmtRule(f: string, v: unknown): string {
  if (Array.isArray(v)) return v.length ? (f === "allowed_event_types" && v.length > 15 ? `${v.length} types` : v.map((x) => String(x).replaceAll("_", " ")).join(", ")) : f === "allowed_tickers" ? "any" : "none";
  if (v && typeof v === "object") { const r = v as { min: number; max: number }; return `${r.min}% to ${r.max}%`; }
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (/_pct$/.test(f)) return `${String(v)}%`;
  if (f === "min_dollar_volume_usd") return `$${(Number(v) / 1e6).toLocaleString("en-US")} million`;
  if (f === "min_price_usd") return `$${String(v)}`;
  if (f === "report_time_et") return `${String(v)} ET`;
  return String(v);
}
export const describeDiff = (d: { field: string; before: unknown; after: unknown }[]) => d.map((x) => ({ label: RULE_LABELS[x.field as keyof Rules] ?? x.field, before: fmtRule(x.field, x.before), after: fmtRule(x.field, x.after) }));
