import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApprovedEntry } from "@/lib/broker/types";
import { redactSecrets } from "@/lib/config/env";
import { assertOrderSafe, assertPaperOnly, assertStartup, InvariantError } from "@/lib/config/invariants";
import type { GateResult, Proposal } from "@/lib/db/schema";

afterEach(() => vi.unstubAllEnvs());
describe("paper only", () => {
  it("accepts the paper address", () => expect(() => assertPaperOnly()).not.toThrow());
  it.each(["https://api.alpaca.markets", "http://paper-api.alpaca.markets", "https://paper-api.alpaca.markets.evil.example", "https://broker-api.alpaca.markets"])("refuses to start on %s", (u) => { vi.stubEnv("ALPACA_TRADING_URL", u); expect(() => assertStartup()).toThrow(InvariantError); });
  it("refuses when any other variable points at live trading", () => { vi.stubEnv("SOME_OTHER_URL", "https://api.alpaca.markets/v2"); expect(() => assertStartup()).toThrow(/live Alpaca/); });
  it("will not run live with keys missing", () => { vi.stubEnv("MOCK_MODE", "false"); vi.stubEnv("ALPACA_API_KEY_ID", ""); expect(() => assertStartup()).toThrow(/live mode needs/); });
});
describe("orders", () => {
  it("cannot sell more than is held", () => { expect(() => assertOrderSafe({ side: "sell", symbol: "NWRB", qty: 11, heldQty: 10 })).toThrow(/no-short/); expect(() => assertOrderSafe({ side: "sell", symbol: "NWRB", qty: 1 })).toThrow(/no-short/); });
  it("cannot spend below the floor, or without knowing the cash", () => { expect(() => assertOrderSafe({ side: "buy", symbol: "NWRB", qty: 100, cash: 10_000, limitPrice: 100 })).toThrow(/cash-floor/); expect(() => assertOrderSafe({ side: "buy", symbol: "NWRB", qty: 1 })).toThrow(/cash-sized/); });
  it("only takes whole shares of plain stocks", () => { expect(() => assertOrderSafe({ side: "buy", symbol: "NWRB", qty: 1.5, cash: 1e5, limitPrice: 10 })).toThrow(/whole/); for (const s of ["BTC/USD", "AAPL261218C00200000"]) expect(() => assertOrderSafe({ side: "buy", symbol: s, qty: 1, cash: 1e5, limitPrice: 10 })).toThrow(/equit/); });
  const g = { id: 1, proposalId: 7, approved: true, phase: "execute", qty: 10, limitPrice: 50, checks: [{ id: 1, name: "", passed: true, value: "", limit: "" }] } as unknown as GateResult;
  const p = { id: 7, ticker: "NWRB", action: "BUY", eventId: 3, stopPct: 3, takeProfitPct: 6 } as unknown as Proposal;
  it("needs a stored, approved, execution-time gate result", () => {
    expect(ApprovedEntry.issue("t", g, p, 1e5, 15e3)).toMatchObject({ stopPrice: 48.5, takeProfitPrice: 53 });
    for (const bad of [{ id: 0 }, { approved: false }, { phase: "plan" }, { proposalId: 8 }, { qty: 0 }, { checks: [{ id: 1, name: "", passed: false, value: "", limit: "" }] }]) expect(() => ApprovedEntry.issue("t", { ...g, ...bad } as GateResult, p, 1e5, 15e3)).toThrow(/refused/);
    expect(() => ApprovedEntry.assert({ symbol: "NWRB", qty: 1 } as unknown as ApprovedEntry)).toThrow(/refused/);
  });
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(d, f.name)) : /\.tsx?$/.test(f.name) ? [path.join(d, f.name)] : []));
  const src = [...files("lib"), ...files("app")].map((f) => ({ f, s: fs.readFileSync(f, "utf8") }));
  it("has exactly one place that can buy", () => {
    expect(src.filter((x) => /\.submitEntry\(/.test(x.s)).map((x) => x.f)).toEqual(["lib/jobs/execute.ts"]);
    expect(src.filter((x) => /ApprovedEntry\.issue\(/.test(x.s)).map((x) => x.f)).toEqual(["lib/jobs/execute.ts"]);
    expect(src.filter((x) => /buying_?power/i.test(x.s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))).map((x) => x.f)).toEqual([]);
  });
  it("has no database or secret access in browser code", () => { for (const x of src.filter((y) => /^["']use client["']/.test(y.s))) expect(x.s, x.f).not.toMatch(/from "@\/lib\/(db|broker|config\/env|email|jobs|llm)/); });
});
describe("secrets", () => {
  it("are stripped from anything that goes out", () => { vi.stubEnv("ALPACA_API_SECRET_KEY", "supersecretvalue123"); const s = redactSecrets("a supersecretvalue123 b sk-ant-abcdefghijklmnop c postgres://u:p@h/db whsec_abcdefghijklmnop"); expect(s).toBe("a [redacted] b [redacted] c [redacted] [redacted]"); });
});
