/**
 * List prices, USD per million tokens. A free Gemini key is not charged; the cost table shows what the use would cost.
 * Gemini: https://ai.google.dev/gemini-api/docs/pricing (checked 2026-12-16)
 * Claude: https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-15)
 */
interface Price { in: number; out: number; cacheWrite: number; cacheRead: number; long?: { over: number; in: number; out: number; cacheWrite: number; cacheRead: number } }
export const MODEL_PRICES: Record<string, Price> = {
  "gemini-3.5-flash-lite": { in: 0.3, out: 2.5, cacheWrite: 0.3, cacheRead: 0.3 }, // no cache price was noted, so none is assumed
  "gemini-4-hydrogen": { in: 1.5, out: 7.5, cacheWrite: 1.5, cacheRead: 0.075 },
  "gemini-4-neon": { in: 3, out: 15, cacheWrite: 3, cacheRead: 0.15 },
  "gemini-4-carbon": { in: 4, out: 20, cacheWrite: 4, cacheRead: 0.2 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheWrite: 0.125, cacheRead: 0.01, long: { over: 100_000, in: 0.5, out: 2.5, cacheWrite: 0.625, cacheRead: 0.05 } },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  "claude-sonnet-5": { in: 2, out: 10, cacheWrite: 2.5, cacheRead: 0.2 },
  "claude-opus-5-5": { in: 4, out: 20, cacheWrite: 5, cacheRead: 0.2 },
};
export interface Usage { input: number; output: number; cacheWrite?: number; cacheRead?: number }

/** An unknown model is priced at the most expensive one we know and flagged as an estimate. */
export function costUsd(model: string, u: Usage): { usd: number; estimated: boolean } {
  const known = MODEL_PRICES[model];
  const p = known ?? MODEL_PRICES["claude-opus-5-5"]!;
  const total = u.input + (u.cacheRead ?? 0) + (u.cacheWrite ?? 0);
  const t = p.long && total > p.long.over ? p.long : p;
  return { usd: (u.input * t.in + u.output * t.out + (u.cacheWrite ?? 0) * t.cacheWrite + (u.cacheRead ?? 0) * t.cacheRead) / 1e6, estimated: !known };
}
