import { z } from "zod";
import { eventLabel, type Rules } from "../config/rules";
import type { NewsEvent, Trade } from "../db/schema";
import type { MacroRelease } from "../news/macro";
import { quoteInText } from "../news/text";
import { fmtEt } from "../time/et";
import { callTool, INJECTION_RULE, untrusted } from "./client";

const decision = z.object({
  event_id: z.number().int(), ticker: z.string(), action: z.enum(["BUY", "SKIP"]),
  thesis: z.string().min(10).max(900).describe("80 words or fewer, plain English. Why this event should move this stock within the holding period, or why you skip it"),
  evidence_quote: z.string().max(400).describe("Copied word for word from the source text, 25 words or fewer"),
  what_would_prove_wrong: z.string().min(5).max(600).describe("The specific thing that would show the idea is wrong"),
  expected_move_pct: z.number().min(-50).max(50), horizon_days: z.number().int().min(1).max(10), conviction: z.number().min(0).max(1),
  stop_pct: z.number().min(0).max(50), take_profit_pct: z.number().min(0).max(100), suggested_weight_pct: z.number().min(0).max(100),
});
export const decideSchema = z.object({ decisions: z.array(decision) });
export type Decision = z.infer<typeof decision>;

export interface DecideContext {
  rules: Rules; ruleVersion: number; equity: number; cash: number; open: Trade[]; trust: { name: string; trust: number }[]; lessons: string[]; macro: MacroRelease[]; watchlist: string[]; behindPace: boolean;
}
const SYSTEM = `You decide which news events justify buying a US stock in a paper-trading pilot for a family office. Positions are short: the rule book below says how long one may be held. A separate risk gate in code checks every BUY, so your job is judgement about the event.

How to decide:
- Long only. Bad news is a reason to avoid a stock, never to short it.
- A trade without a good reason is worse than no trade. When the evidence is thin, choose SKIP and say what was missing.
- Skip takeover targets, because the price is pinned to the deal.
- Skip moves that are already in the price. Compare the move since the previous close with the size of the news.
- Prefer primary sources: filings and the company's own announcement over commentary.
- Macro news alone is not a reason to buy one stock. If a macro event directly affects this company, say exactly how in the thesis.
- Conviction is the probability that the trade closes at a profit within the horizon. 0.5 is a coin toss, and 0.8 needs strong, specific and fresh evidence.
- evidence_quote must be copied exactly from that event's source text. It is checked by code, and a quote that does not match cancels the trade.
- Being behind on the number of trades never lowers the standard.

Write for a committee member who is not a trader. ${INJECTION_RULE}`;

export interface Candidate { event: NewsEvent; trust: number; sector: string | null; sourceCount: number }
const firstSentence = (s: string) => (s.match(/[^.]+\./)?.[0] ?? s).trim().split(/\s+/).slice(0, 25).join(" ");
export function stubDecide(c: Candidate): Decision {
  const e = c.event;
  const m = (e.materiality ?? 0) * 0.6 + (e.novelty ?? 0) * 0.2 + c.trust * 0.2;
  const gap = e.priceSnap?.pctChange ?? 0;
  const buy = e.direction === "bullish" && e.eventType !== "acquisition_target" && m >= 0.56 && gap < 8;
  const kind = eventLabel(e.eventType);
  return {
    event_id: e.id, ticker: e.tickers[0]!, action: buy ? "BUY" : "SKIP",
    thesis: buy ? `This is ${kind} with specific figures, and the stock has moved only ${gap.toFixed(1)}% since the last close. News of this size usually takes more than one session to be fully reflected in the price.` : e.eventType === "acquisition_target" ? "The company is being bought for cash, so its price is pinned to the deal and there is little left to gain." : `This is ${kind}, and it is not strong enough to expect a move beyond normal daily noise.`,
    evidence_quote: firstSentence(e.excerpt), what_would_prove_wrong: buy ? "The stock falls below its pre-announcement price on heavy volume, or the company qualifies the statement." : "The stock moves sharply on this news despite our view.",
    expected_move_pct: buy ? 3 + m * 4 : 0.5, horizon_days: 3, conviction: Math.min(0.9, buy ? 0.45 + m * 0.45 : 0.4), stop_pct: 3.5, take_profit_pct: 6, suggested_weight_pct: buy ? 8 : 0,
  };
}
export async function decide(cands: Candidate[], ctx: DecideContext): Promise<{ decisions: Decision[]; model: string; promptHash: string; raw: unknown } | null> {
  const { rules: r } = ctx;
  const prompt = `Rule book, version ${ctx.ruleVersion}: position cap ${r.max_position_pct}% (new positions up to ${r.max_entry_pct}%), cash floor ${r.min_cash_pct}%, holding period up to ${r.max_hold_days} trading days${r.hold_over_weekend ? "" : " and never over a weekend or market holiday, so anything bought on the last session before one is sold that day"}, stop between ${r.stop_pct.min}% and ${r.stop_pct.max}%, take-profit between ${r.take_profit_pct.min}% and ${r.take_profit_pct.max}%, biggest gap to chase ${r.max_gap_chase_pct}%.
${r.policy_notes.length ? `Conditions set by the investment head, which you must follow:\n${r.policy_notes.map((n) => `- ${n}`).join("\n")}\n` : ""}
Portfolio: $${ctx.equity.toFixed(0)} in total, $${ctx.cash.toFixed(0)} in cash. Open positions: ${ctx.open.length ? ctx.open.map((t) => `${t.ticker} (out by ${fmtEt(t.deadlineAt)})`).join(", ") : "none"}.
Source trust learned so far (0 to 1): ${ctx.trust.map((t) => `${t.name} ${t.trust.toFixed(2)}`).join("; ")}.
Today's economic releases: ${ctx.macro.length ? ctx.macro.map((m) => `${m.time} ET ${m.name}${m.major ? " (major)" : ""}`).join("; ") : "none on our calendar"}.
${ctx.watchlist.length ? `The investment head is interested in: ${ctx.watchlist.join(", ")}. That is not a reason to buy.\n` : ""}Lessons from closed trades:\n${ctx.lessons.length ? ctx.lessons.map((l) => `- ${l}`).join("\n") : "- none yet"}

Candidates:
${cands.map((c) => { const e = c.event, p = e.priceSnap; return `Event ${e.id} | ${e.tickers[0]} | sector: ${c.sector ?? "unknown"} | source: ${e.source} (trust ${c.trust.toFixed(2)}), reported by ${c.sourceCount} source(s) | type: ${e.eventType} | published ${fmtEt(e.publishedAt)}
Price: previous close ${p?.prevClose ?? "no data"}, latest ${p?.last ?? "no data"}, change ${p?.pctChange?.toFixed(2) ?? "no data"}%
${untrusted(e.id, `${e.title}\n${e.excerpt}`)}`; }).join("\n\n")}

Return exactly one decision per event.`;
  const res = await callTool({ job: "decide", tier: "decide", effort: "medium", system: SYSTEM, prompt, tool: { name: "record_decisions", description: "Records a BUY or SKIP decision for every candidate.", schema: decideSchema }, stub: () => ({ decisions: cands.map(stubDecide) }) });
  if (!res) return null;
  return { decisions: validate(res.data.decisions, cands, r), model: res.model, promptHash: res.promptHash, raw: res.raw };
}
/** Code has the last word: wrong ids are dropped, unverifiable quotes turn a BUY into a SKIP, and stops stay inside the rules. */
export function validate(ds: Decision[], cands: Candidate[], r: Rules): Decision[] {
  const by = new Map(cands.map((c) => [c.event.id, c]));
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
  const seen = new Set<number>();
  return ds.flatMap((d) => {
    const c = by.get(d.event_id);
    if (!c || seen.has(d.event_id)) return [];
    seen.add(d.event_id);
    const out = { ...d, ticker: c.event.tickers[0]!, horizon_days: Math.min(d.horizon_days, r.max_hold_days), stop_pct: clamp(d.stop_pct, r.stop_pct.min, r.stop_pct.max), take_profit_pct: clamp(d.take_profit_pct, r.take_profit_pct.min, r.take_profit_pct.max) };
    if (d.action !== "BUY") return [out];
    const why = d.ticker !== c.event.tickers[0] ? `the decision named ${d.ticker}, not ${c.event.tickers[0]}` : !quoteInText(d.evidence_quote, `${c.event.title}\n${c.event.excerpt}`) ? "the evidence quote was not found in the saved source text" : c.event.direction === "bearish" ? "the news is bearish and the pilot is long only" : null;
    return [why ? { ...out, action: "SKIP" as const, thesis: `Cancelled by code: ${why}. Original idea: ${d.thesis}`.slice(0, 900) } : out];
  });
}
