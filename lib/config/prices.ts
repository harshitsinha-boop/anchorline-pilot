/**
 * Anthropic list prices, USD per million tokens.
 * Source: https://platform.claude.com/docs/en/about-claude/pricing
 * Checked: 2026-12-15
 */
export const PRICES_CHECKED = "2026-12-15";
export const PRICES_URL = "https://platform.claude.com/docs/en/about-claude/pricing";
interface Price { in: number; out: number; cacheWrite: number; cacheRead: number; long?: { over: number; in: number; out: number; cacheWrite: number; cacheRead: number } }
export const MODEL_PRICES: Record<string, Price> = {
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
