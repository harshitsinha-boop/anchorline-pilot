import { env } from "../config/env";
import { sleep } from "../broker/alpaca";

const API = "https://generativelanguage.googleapis.com/v1beta";
export class GeminiError extends Error {
  constructor(public status: number, message: string) { super(message); }
  /** A bad key or a malformed request fails the same way every time. */
  get permanent() { return [400, 401, 403, 404].includes(this.status); }
}
export interface GeminiRequest { model: string; system?: string; prompt: string; schema?: Record<string, unknown>; effort?: "low" | "medium" | "high"; maxTokens: number; timeoutMs?: number }
export interface GeminiAnswer { text: string; status: string; model: string; usage: { input: number; output: number; cacheRead: number; cacheWrite: number } }
interface Raw { status?: string; model?: string; steps?: { type?: string; content?: { type?: string; text?: string }[] }[]; usage?: Record<string, unknown> }

/** Thinking is billed as output, and cached input is billed apart from the rest. */
export function readInteraction(raw: Raw, asked: string): GeminiAnswer {
  const u = (k: string) => Number(raw.usage?.[k] ?? 0) || 0;
  const cached = u("total_cached_tokens");
  const text = (raw.steps ?? []).filter((s) => s.type === "model_output").flatMap((s) => s.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  return { text, status: raw.status ?? "unknown", model: raw.model ?? asked, usage: { input: Math.max(0, u("total_input_tokens") - cached), output: u("total_output_tokens") + u("total_thought_tokens"), cacheRead: cached, cacheWrite: 0 } };
}
/** One call to Google's Interactions API. Docs: https://ai.google.dev/gemini-api/docs/structured-output */
export async function askGemini(r: GeminiRequest): Promise<GeminiAnswer> {
  const key = env().GEMINI_API_KEY;
  if (!key) throw new GeminiError(401, "GEMINI_API_KEY is not set");
  const body = {
    model: r.model, input: r.prompt, store: false, ...(r.system ? { system_instruction: r.system } : {}),
    generation_config: { thinking_level: r.effort ?? "medium", max_output_tokens: r.maxTokens },
    ...(r.schema ? { response_format: { type: "text", mime_type: "application/json", schema: r.schema } } : {}),
  };
  const res = await fetch(`${API}/interactions`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(r.timeoutMs ?? 90_000), body: JSON.stringify(body),
    headers: { "content-type": "application/json", "x-goog-api-key": key, "api-revision": "2026-05-20" },
  });
  const text = await res.text();
  if (!res.ok) {
    let why = text;
    try { const j = JSON.parse(text) as { error?: { message?: string } } | { error?: { message?: string } }[]; why = (Array.isArray(j) ? j[0] : j)?.error?.message ?? text; } catch { /* not JSON */ }
    throw new GeminiError(res.status, `Gemini answered ${res.status}: ${why.slice(0, 250)}`);
  }
  return readInteraction(JSON.parse(text) as Raw, r.model);
}
/** Free keys have a limit per minute, so a refused call waits before its one retry. */
export const backOff = (e: unknown): Promise<unknown> => (e instanceof GeminiError && (e.status === 429 || e.status >= 500) ? sleep(process.env.NODE_ENV === "test" ? 0 : 12_000) : Promise.resolve());
