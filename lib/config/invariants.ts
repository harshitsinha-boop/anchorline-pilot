import { ai, env } from "./env";

export class InvariantError extends Error {
  constructor(public readonly invariant: string, detail: string) {
    super(`INVARIANT BROKEN [${invariant}] ${detail}`);
    this.name = "InvariantError";
  }
}

export const PAPER_HOST = "paper-api.alpaca.markets";
const DATA_HOSTS = new Set(["data.alpaca.markets", "data.sandbox.alpaca.markets"]);

/** Hard invariant 1: paper only. Every configured URL is checked, not just the trading one. */
export function assertPaperOnly(): void {
  const e = env();
  const u = new URL(e.ALPACA_TRADING_URL);
  if (u.protocol !== "https:" || u.host !== PAPER_HOST) throw new InvariantError("paper-only", `ALPACA_TRADING_URL must be https://${PAPER_HOST}`);
  const d = new URL(e.ALPACA_DATA_URL);
  if (d.protocol !== "https:" || !DATA_HOSTS.has(d.host)) throw new InvariantError("paper-only", "ALPACA_DATA_URL must be an Alpaca market-data host");
  for (const [k, v] of Object.entries(process.env)) {
    if (v && /(^|\/\/)(api|broker-api)\.alpaca\.markets/i.test(v)) throw new InvariantError("paper-only", `${k} points at a live Alpaca endpoint`);
  }
}

export interface OrderShape { side: "buy" | "sell"; qty: number; symbol: string; cash?: number; limitPrice?: number; heldQty?: number; minCash?: number }

/** Hard invariants 2 and 3: long-only, whole shares, never short, cash never negative. */
export function assertOrderSafe(o: OrderShape): void {
  if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(o.symbol)) throw new InvariantError("long-only-equities", `"${o.symbol}" is not a plain US equity symbol`);
  if (!Number.isInteger(o.qty) || o.qty <= 0) throw new InvariantError("whole-shares", `quantity ${o.qty} is not a positive whole number`);
  if (o.side === "sell") {
    if (o.heldQty === undefined || o.qty > o.heldQty) throw new InvariantError("no-short", `selling ${o.qty} ${o.symbol} while holding ${o.heldQty ?? 0}`);
    return;
  }
  if (o.cash === undefined || !o.limitPrice || o.limitPrice <= 0) throw new InvariantError("cash-sized", "a buy needs the cash balance and a limit price");
  const after = o.cash - o.qty * o.limitPrice * 1.01;
  if (after < Math.max(0, o.minCash ?? 0)) throw new InvariantError("cash-floor", `cash would fall to ${after.toFixed(2)}`);
}

export function assertStartup(): void {
  const e = env();
  assertPaperOnly();
  if (!e.CONTROL_SENDER.includes("@")) throw new InvariantError("email-authority", "CONTROL_SENDER is not an address");
  if (!e.MOCK_MODE) {
    const missing = (["DATABASE_URL", "ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY", "AGENTMAIL_API_KEY", "AGENTMAIL_INBOX_ID", "CRON_SECRET"] as const).filter((k) => !e[k]);
    if (!ai(e).key) throw new InvariantError("configured", "live mode needs GEMINI_API_KEY");
    if (missing.length) throw new InvariantError("configured", `live mode needs ${missing.join(", ")}`);
  }
}
