import { describe, expect, it } from "vitest";
import { DEFAULT_RULES, type Rules } from "@/lib/config/rules";
import { evaluateGate, isLeveragedFund, sectorBlocked, type GateEvent, type GateProposal, type GateState } from "@/lib/gate/gate";
import { entryLimit, sizePosition, targetWeight } from "@/lib/gate/sizing";
import { mockSessions } from "@/lib/mock/world";
import { etToUtc } from "@/lib/time/et";

const at = (d: string, t: string) => etToUtc(d, t);
const P: GateProposal = { ticker: "NWRB", action: "BUY", conviction: 0.75, suggestedWeightPct: 8, stopPct: 3.5, takeProfitPct: 6, decidedAt: at("2026-12-15", "08:35"), intraday: false };
const E: GateEvent = { url: "https://example.com/a", excerpt: "text", textSha256: "a".repeat(64), publishedAt: at("2026-12-15", "07:00"), eventType: "contract_win", linkOk: true };
const S: GateState = {
  now: at("2026-12-15", "09:41"), phase: "execute", sessions: mockSessions("2026-12-01", "2027-01-15"), pilotStart: "2026-12-14", pilotEnd: "2026-12-18", today: "2026-12-15", marketOpen: true, equity: 100_000, cash: 60_000, dayStartEquity: 100_000,
  held: [], enteredToday: [], openCount: 3, entriesToday: 1, asset: { tradable: true, active: true, exchange: "NASDAQ", name: "Northwind Robotics" }, sector: "Machinery", lastPrice: 84, limitPrice: 84.2, pctChange: 2, avgDollarVolume: 90e6, eventUsed: false, trust: 0.6, macroBlackout: null, ruleVersion: 1,
};
const run = (o: { p?: Partial<GateProposal>; e?: Partial<GateEvent> | null; s?: Partial<GateState>; r?: Partial<Rules> } = {}) => evaluateGate({ ...P, ...o.p }, o.e === null ? null : { ...E, ...o.e }, { ...S, ...o.s }, { ...DEFAULT_RULES, ...o.r });
const fails = (id: number, o: Parameters<typeof run>[0]) => { const g = run(o); expect(g.approved).toBe(false); expect(g.checks.find((c) => c.id === id)!.passed).toBe(false); return g; };

describe("risk gate", () => {
  it("approves a sound idea and records all twelve checks with value and limit", () => {
    const g = run();
    expect(g.failed).toEqual([]);
    expect(g.approved).toBe(true);
    expect(g.checks.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(g.checks.every((c) => c.value && c.limit)).toBe(true);
    expect(Number.isInteger(g.qty)).toBe(true);
  });
  it("1: stops when paused or outside the pilot", () => { fails(1, { r: { trading_paused: true } }); fails(1, { s: { today: "2026-12-21", now: at("2026-12-21", "10:00") } }); fails(1, { s: { today: "2026-12-11", now: at("2026-12-11", "10:00") } }); });
  it("2: respects market hours, the first and last minutes, and major releases", () => {
    fails(2, { s: { marketOpen: false } }); fails(2, { s: { now: at("2026-12-15", "09:35") } }); fails(2, { s: { now: at("2026-12-15", "15:46") } }); fails(2, { s: { macroBlackout: "FOMC at 14:00 ET" } });
    expect(run({ s: { phase: "plan", marketOpen: false, now: at("2026-12-15", "08:30") } }).checks[1]!.passed).toBe(true);
  });
  it("3: needs a linked, fresh, unused and allowed event", () => {
    fails(3, { e: null }); fails(3, { e: { url: "" } }); fails(3, { e: { excerpt: "" } }); fails(3, { e: { textSha256: "x" } }); fails(3, { e: { linkOk: false } }); fails(3, { s: { eventUsed: true } }); fails(3, { e: { eventType: "acquisition_target" } });
    fails(3, { e: { publishedAt: at("2026-12-14", "09:00") } }); // 23 hours old
    fails(3, { p: { intraday: true, decidedAt: at("2026-12-15", "11:00") }, e: { publishedAt: at("2026-12-15", "08:30") } }); // over two hours old during the day
    expect(run({ e: { publishedAt: at("2026-12-14", "16:10") } }).approved).toBe(true);
  });
  it("4: needs a tradable, liquid stock that is not held or blocked", () => {
    fails(4, { s: { asset: null } }); fails(4, { s: { asset: { ...S.asset!, tradable: false } } }); fails(4, { s: { asset: { ...S.asset!, exchange: "OTC" } } }); fails(4, { s: { asset: { ...S.asset!, name: "ProShares UltraPro QQQ" } } });
    fails(4, { s: { lastPrice: 4.5 } }); fails(4, { s: { avgDollarVolume: 5e6 } }); fails(4, { s: { avgDollarVolume: null } }); fails(4, { s: { held: ["NWRB"] } }); fails(4, { s: { enteredToday: ["NWRB"] } });
    fails(4, { r: { blocked_tickers: ["NWRB"] } }); fails(4, { r: { allowed_tickers: ["ABC"] } }); fails(4, { r: { blocked_sectors: ["machinery"] } }); fails(4, { s: { sector: null }, r: { blocked_sectors: ["energy"] } });
  });
  it("5: never sizes past the cap, so 10.5% cannot happen", () => {
    for (const conviction of [0.6, 0.8, 1]) for (const trust of [0.35, 0.7, 1]) { const g = run({ p: { conviction, suggestedWeightPct: 10.5 }, s: { trust } }); expect(g.weightPct).toBeLessThanOrEqual(DEFAULT_RULES.max_entry_pct); }
    expect(run({ r: { max_position_pct: 5, max_entry_pct: 8 } }).weightPct).toBeLessThanOrEqual(5);
    fails(5, { s: { limitPrice: 9000, lastPrice: 9000 } }); // not one whole share fits
  });
  it("6: keeps the cash floor, from cash and never buying power", () => {
    fails(6, { s: { cash: 16_000 } }); fails(6, { s: { cash: 0 } });
    const g = run({ s: { cash: 19_000 } }); // room for a smaller position only
    expect(g.approved).toBe(true);
    expect((19_000 - g.qty * g.limitPrice! * 1.01) / 1000).toBeGreaterThanOrEqual(15);
  });
  it("7: limits open positions and new ones per day", () => { fails(7, { s: { openCount: DEFAULT_RULES.max_open_positions } }); fails(7, { s: { entriesToday: DEFAULT_RULES.max_new_entries_per_day } }); fails(7, { r: { max_open_positions: 3 } }); });
  it("8: halts after the daily loss limit", () => { fails(8, { s: { equity: 96_900 } }); expect(run({ s: { equity: 97_200 } }).checks[7]!.passed).toBe(true); });
  it("9: holds the conviction and trust floors", () => { fails(9, { p: { conviction: 0.59 } }); fails(9, { s: { trust: 0.34 } }); });
  it("10: does not chase a gap", () => { fails(10, { s: { pctChange: 8.1 } }); fails(10, { s: { pctChange: null } }); });
  it("11: needs a valid way out", () => { fails(11, { p: { stopPct: null } }); fails(11, { p: { stopPct: 9 } }); fails(11, { p: { takeProfitPct: 1 } }); });
  it("11: on the last pilot day a morning entry is out the same day, and a late one is refused", () => {
    const last = { today: "2026-12-18" };
    const p = { decidedAt: at("2026-12-18", "10:00"), intraday: true }, e = { publishedAt: at("2026-12-18", "09:20") };
    const g = run({ p, e, s: { ...last, now: at("2026-12-18", "10:05") } });
    expect(g.approved).toBe(true);
    expect(g.deadline!.toISOString()).toBe(at("2026-12-18", "15:50").toISOString());
    fails(11, { p: { decidedAt: at("2026-12-18", "15:25"), intraday: true }, e: { publishedAt: at("2026-12-18", "15:00") }, s: { ...last, now: at("2026-12-18", "15:25") } });
  });
  it("12: needs a rule version", () => { fails(12, { s: { ruleVersion: 0 } }); });
  it("never approves anything but a BUY", () => { fails(3, { p: { action: "SKIP" } }); });
});
describe("sizing", () => {
  it("grows with conviction and trust, inside 2% and the cap", () => {
    const w = (conviction: number, trust: number, suggestedWeightPct: number | null = null) => targetWeight({ conviction, trust, suggestedWeightPct, rules: DEFAULT_RULES });
    expect(w(0.9, 0.7)).toBeGreaterThan(w(0.6, 0.7)); expect(w(0.8, 0.8)).toBeGreaterThan(w(0.8, 0.4)); expect(w(0.8, 0.6, 3)).toBe(3); expect(w(1, 1)).toBeLessThanOrEqual(DEFAULT_RULES.max_entry_pct); expect(w(0, 0)).toBe(2);
    expect(w(0.8, 0.6)).toBeCloseTo(5.5 * 1.3 * 1.1);
  });
  it("buys whole shares and leaves the 1% buffer", () => {
    const s = sizePosition({ conviction: 0.8, trust: 0.6, suggestedWeightPct: null, equity: 100_000, cash: 18_000, limitPrice: 33.33, rules: DEFAULT_RULES });
    expect(Number.isInteger(s.qty)).toBe(true); expect(s.limitedByCash).toBe(true); expect(18_000 - s.qty * 33.33 * 1.01).toBeGreaterThanOrEqual(15_000);
  });
  it("prices the limit 0.2% over the ask", () => { expect(entryLimit(100)).toBe(100.2); });
});
describe("names and sectors", () => {
  it("recognises leveraged funds but not ordinary companies", () => { expect(isLeveragedFund("Direxion Daily Semiconductor Bull 3X Shares")).toBe(true); expect(isLeveragedFund("ProShares UltraShort S&P500 ETF")).toBe(true); expect(isLeveragedFund("Ultra Clean Holdings Inc")).toBe(false); expect(isLeveragedFund("Bear Creek Mining")).toBe(false); });
  it("maps everyday sector words", () => { expect(sectorBlocked("Semiconductors", ["tech"])).toBe("tech"); expect(sectorBlocked("Biotechnology", ["pharma"])).toBe("pharma"); expect(sectorBlocked("Retail", ["energy"])).toBeNull(); expect(sectorBlocked(null, ["energy"])).toMatch(/unknown/); });
});
