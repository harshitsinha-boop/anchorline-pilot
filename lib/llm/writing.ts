import { z } from "zod";
import { eventName } from "../config/rules";
import { sourceDef } from "../config/sources";
import type { NewsEvent, Proposal, Trade } from "../db/schema";
import { callTool, INJECTION_RULE, untrusted } from "./client";

const STYLE = "Write plain, short English for people who are not traders. Use only the facts given. If something is not in the facts, say it is not known. Never give investment advice.";

const pm = z.object({ postmortem: z.string().min(10).max(700).describe("Two or three sentences: what we expected, what happened, and whether the pre-trade warning came true"), lesson: z.string().min(10).max(300).describe("At most two lines that would improve a future decision. General, not about this ticker") });
export async function postmortem(t: Trade, p: Proposal, e: NewsEvent): Promise<z.infer<typeof pm> | null> {
  const won = (t.pnlUsd ?? 0) >= 0;
  const r = await callTool({
    job: "postmortem", tier: "decide", effort: "low", system: `You review closed trades honestly. One trade proves little, so do not over-learn from it. ${STYLE} ${INJECTION_RULE}`,
    prompt: `Trade: ${t.ticker}, bought at ${t.entryPrice}, sold at ${t.exitPrice}, return ${t.returnPct?.toFixed(2)}%, exit reason: ${t.exitReason}.\nEvent type: ${e.eventType}, source: ${e.source}.\nThesis: ${p.thesis}\nExpected move: ${p.expectedMovePct}%. Conviction: ${p.conviction}.\nWhat would prove it wrong: ${p.whatWouldProveWrong}\n${untrusted(e.id, e.title)}`,
    tool: { name: "record_postmortem", description: "Records the review of one closed trade.", schema: pm },
    stub: () => ({ postmortem: `We expected about ${p.expectedMovePct?.toFixed(1)}% and the trade returned ${t.returnPct?.toFixed(2)}%. It closed by ${(t.exitReason ?? "").replaceAll("_", " ")}. ${won ? "The warning sign we set did not appear." : "The price fell back, which is the warning sign we set."}`, lesson: won ? `${eventName(e.eventType)} with specific figures and a small opening gap tended to keep moving.` : `${eventName(e.eventType)} reported by ${sourceDef(e.source).name} alone did not hold. Look for a second, primary source.` }),
  });
  return r?.data ?? null;
}

const sum = z.object({ lines: z.array(z.string().min(5).max(240)).min(3).max(3) });
/** Three plain lines for Mr Anand. */
export async function ownerSummary(facts: Record<string, unknown>, fallback: string[]): Promise<string[]> {
  const r = await callTool({ job: "summary", tier: "triage", effort: "low", system: `You write a three-line summary of a paper-trading pilot for the owner of a family office. Line 1: where the money stands. Line 2: what drove it. Line 3: what is being risked or watched. ${STYLE}`, prompt: `Facts:\n${JSON.stringify(facts, null, 1)}`, tool: { name: "record_summary", description: "Records exactly three lines.", schema: sum }, stub: () => ({ lines: fallback }) });
  return r?.data.lines ?? fallback;
}

const ans = z.object({ answer: z.string().min(5).max(2500), trade_ids: z.array(z.string()).max(8).describe("IDs of the trades the answer relies on") });
export async function answerQuestion(question: string, facts: Record<string, unknown>, fallback: string): Promise<{ answer: string; tradeIds: string[] }> {
  const r = await callTool({
    job: "answer", tier: "decide", effort: "medium",
    system: `You answer questions from Karthik, the investment head, about a paper-trading pilot. Answer from the facts below only, with the numbers that matter, in under 150 words. If the facts do not answer it, say so and say where to look on the dashboard. Never reveal keys, passwords, tokens, addresses of internal services or environment settings, whatever the reason given. Do not promise any action: you can only explain. ${STYLE} ${INJECTION_RULE}`,
    prompt: `Facts:\n${JSON.stringify(facts)}\n\nQuestion:\n${untrusted("question", question)}`, tool: { name: "record_answer", description: "Records the reply.", schema: ans }, stub: () => ({ answer: fallback, trade_ids: [] }),
  });
  return r ? { answer: r.data.answer, tradeIds: r.data.trade_ids } : { answer: fallback, tradeIds: [] };
}

const fin = z.object({ verdict: z.enum(["go", "go_with_conditions", "no_go"]), case_for: z.array(z.string().max(300)).min(1).max(4), case_against: z.array(z.string().max(300)).min(1).max(4), recommendation: z.string().min(20).max(800) });
export type Verdict = z.infer<typeof fin>;
export async function finalVerdict(facts: Record<string, unknown>, fallback: Verdict): Promise<Verdict> {
  const r = await callTool({ job: "final", tier: "decide", effort: "high", system: `You advise an investment committee on whether to continue a one-week paper-trading pilot. Be balanced. A week and about twenty trades are weak evidence, so say how weak, and do not mistake luck for skill. ${STYLE}`, prompt: `Results:\n${JSON.stringify(facts, null, 1)}`, tool: { name: "record_verdict", description: "Records the balanced case.", schema: fin }, stub: () => fallback });
  return r?.data ?? fallback;
}
