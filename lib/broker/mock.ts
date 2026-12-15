import { assertOrderSafe } from "../config/invariants";
import { kvGet, kvSet } from "../db";
import { company, mockPrice, mockSessions } from "../mock/world";
import { now } from "../time/clock";
import { addDays, addMin, etDate } from "../time/et";
import { ApprovedEntry, type Bar, type Broker, type Fill, type Order, type Snap } from "./types";

interface State { cash: number; startCash: number; seq: number; at: string; noShorting: boolean; margin: string; orders: Order[]; positions: Record<string, { qty: number; avg: number }>; fills: Fill[]; lastEquity: number }
const FRESH = (): State => ({ cash: 100_000, startCash: 100_000, seq: 1, at: now().toISOString(), noShorting: false, margin: "4", orders: [], positions: {}, fills: [], lastEquity: 100_000 });
const LIVE = ["new", "accepted", "partially_filled"];

/** Simulates Alpaca closely enough to exercise every path: brackets, OCO, partial fills, rejections. Prices come from the fictional market. */
export class MockBroker implements Broker {
  readonly name = "mock" as const;
  private s: State | null = null;
  /** Test hook: fill only this share of an entry, then stall. */
  partial = new Map<string, number>();

  private async load(): Promise<State> {
    if (!this.s) {
      const raw = await kvGet<State>("mock_broker");
      const fix = (o: Order): Order => ({ ...o, submittedAt: new Date(o.submittedAt), filledAt: o.filledAt ? new Date(o.filledAt) : null, legs: o.legs.map(fix) });
      this.s = raw ? { ...raw, orders: raw.orders.map(fix), fills: raw.fills.map((f) => ({ ...f, at: new Date(f.at) })) } : FRESH();
    }
    await this.advance();
    return this.s;
  }
  private save = () => kvSet("mock_broker", this.s);
  private openAt(t: Date) { const d = etDate(t); return mockSessions(d, d).some((x) => t >= x.open && t < x.close); }

  private async advance(): Promise<void> {
    const s = this.s!;
    const to = now();
    let t = new Date(s.at);
    let dirty = false;
    if (+to - +t > 10 * 86_400_000) t = addMin(to, -1);
    while (t < to) {
      const next = addMin(t, 5) < to ? addMin(t, 5) : to;
      if (etDate(next) !== etDate(t)) s.lastEquity = this.equity(next);
      if (this.openAt(next) && s.orders.some((o) => LIVE.includes(o.status) || o.legs.some((l) => LIVE.includes(l.status)))) dirty = this.match(next) || dirty;
      t = next;
    }
    if (s.at !== to.toISOString()) { s.at = to.toISOString(); if (dirty) await this.save(); }
  }
  private fill(o: Order, qty: number, price: number, at: Date) {
    const s = this.s!;
    const px = Math.round(price * 100) / 100;
    o.filledAvgPrice = o.filledQty ? (o.filledAvgPrice! * o.filledQty + px * qty) / (o.filledQty + qty) : px;
    o.filledQty += qty; o.status = o.filledQty >= o.qty ? "filled" : "partially_filled"; o.filledAt = o.status === "filled" ? at : null;
    const p = (s.positions[o.symbol] ??= { qty: 0, avg: 0 });
    if (o.side === "buy") { p.avg = (p.avg * p.qty + px * qty) / (p.qty + qty); p.qty += qty; s.cash -= px * qty; } else { p.qty -= qty; s.cash += px * qty; }
    if (p.qty === 0) delete s.positions[o.symbol];
    s.fills.push({ id: `mock-fill-${s.seq++}`, orderId: o.id, symbol: o.symbol, side: o.side, qty, price: px, at });
  }
  private match(t: Date): boolean {
    let hit = false;
    for (const o of this.s!.orders) {
      const px = mockPrice(o.symbol, t);
      if (LIVE.includes(o.status) && o.side === "buy" && px * 1.0005 <= (o.limitPrice ?? Infinity)) {
        const share = this.partial.get(o.symbol);
        const want = share === undefined ? o.qty - o.filledQty : Math.max(0, Math.floor(o.qty * share) - o.filledQty);
        if (want > 0) { this.fill(o, want, Math.min(px * 1.0005, o.limitPrice ?? Infinity), t); hit = true; }
        if (o.status === "filled") for (const l of o.legs) l.status = "new"; // legs only wake on a full fill, like Alpaca
      }
      const pair = o.orderClass === "oco" ? [o, ...o.legs] : o.legs;
      const tp = pair.find((l) => l.type === "limit" && l.side === "sell");
      const sl = pair.find((l) => l.type === "stop");
      if (sl && LIVE.includes(sl.status) && px <= sl.stopPrice!) { this.fill(sl, sl.qty - sl.filledQty, px * 0.9995, t); if (tp) tp.status = "canceled"; hit = true; }
      else if (tp && LIVE.includes(tp.status) && px >= tp.limitPrice!) { this.fill(tp, tp.qty - tp.filledQty, Math.max(px, tp.limitPrice!), t); if (sl) sl.status = "canceled"; hit = true; }
      else if (LIVE.includes(o.status) && o.side === "sell" && o.type === "market") { this.fill(o, o.qty - o.filledQty, px * 0.9995, t); hit = true; }
    }
    return hit;
  }
  private equity(t: Date) { const s = this.s!; return s.cash + Object.entries(s.positions).reduce((a, [k, p]) => a + p.qty * mockPrice(k, t), 0); }
  private make(o: Partial<Order> & Pick<Order, "symbol" | "side" | "qty" | "type">): Order {
    const id = `mock-${String(this.s!.seq++).padStart(5, "0")}`;
    return { id, clientOrderId: id, filledQty: 0, filledAvgPrice: null, status: "new", orderClass: "simple", limitPrice: null, stopPrice: null, submittedAt: now(), filledAt: null, legs: [], ...o };
  }

  async getSessions(start: string, end: string) { return mockSessions(start, end); }
  async isOpen() { return this.openAt(now()); }
  async getAccount() { const s = await this.load(); return { number: "MOCK00000000", status: "ACTIVE", equity: this.equity(now()), lastEquity: s.lastEquity, cash: s.cash, multiplier: Number(s.margin), shortingEnabled: !s.noShorting, tradingBlocked: false }; }
  async getConfig() { const s = await this.load(); return { noShorting: s.noShorting, maxMarginMultiplier: s.margin, maxOptionsLevel: 0, suspendTrade: false }; }
  async enforceLongOnly() { const s = await this.load(); s.noShorting = true; s.margin = "1"; await this.save(); return this.getConfig(); }
  async getPositions() {
    const s = await this.load();
    return Object.entries(s.positions).map(([symbol, p]) => { const px = mockPrice(symbol, now()); return { symbol, qty: p.qty, avgEntryPrice: p.avg, currentPrice: px, marketValue: px * p.qty, unrealizedPl: (px - p.avg) * p.qty }; });
  }
  private all() { return this.s!.orders.flatMap((o) => [o, ...o.legs]); }
  async getOrder(id: string) { await this.load(); return structuredClone(this.all().find((o) => o.id === id) ?? null); }
  async getOrderByClientId(id: string) { await this.load(); return structuredClone(this.all().find((o) => o.clientOrderId === id) ?? null); }
  async getOrders(q: { status: "open" | "closed" | "all"; after?: Date }) {
    const s = await this.load();
    const open = (o: Order): boolean => [...LIVE, "held"].includes(o.status) || o.legs.some((l) => [...LIVE, "held"].includes(l.status));
    return structuredClone(s.orders.filter((o) => (q.status === "all" || (q.status === "open") === open(o)) && (!q.after || o.submittedAt > q.after)));
  }
  async getFills(after: Date) { return structuredClone((await this.load()).fills.filter((f) => f.at > after)); }
  async getPortfolioHistory() { await this.load(); return [{ at: now(), equity: this.equity(now()) }]; }
  async submitEntry(e: ApprovedEntry) {
    ApprovedEntry.assert(e);
    const s = await this.load();
    const dup = s.orders.find((o) => o.clientOrderId === e.clientOrderId);
    if (dup) return structuredClone(dup);
    assertOrderSafe({ side: "buy", symbol: e.symbol, qty: e.qty, cash: e.cash, limitPrice: e.limitPrice, minCash: e.minCash });
    const o = this.make({ symbol: e.symbol, side: "buy", qty: e.qty, type: "limit", limitPrice: e.limitPrice, orderClass: "bracket", clientOrderId: e.clientOrderId });
    o.legs = [this.make({ symbol: e.symbol, side: "sell", qty: e.qty, type: "limit", limitPrice: e.takeProfitPrice, status: "held" }), this.make({ symbol: e.symbol, side: "sell", qty: e.qty, type: "stop", stopPrice: e.stopPrice, status: "held" })];
    s.orders.push(o);
    if (this.openAt(now())) this.match(now());
    await this.save();
    return structuredClone(o);
  }
  async submitSell(q: { symbol: string; qty: number; clientOrderId: string }) {
    const s = await this.load();
    const dup = s.orders.find((o) => o.clientOrderId === q.clientOrderId);
    if (dup) return structuredClone(dup);
    assertOrderSafe({ side: "sell", symbol: q.symbol, qty: q.qty, heldQty: s.positions[q.symbol]?.qty ?? 0 });
    const reserved = this.all().filter((o) => o.symbol === q.symbol && o.side === "sell" && [...LIVE, "held"].includes(o.status)).length;
    if (reserved) throw new Error(`mock: ${q.symbol} shares are held for open orders`); // Alpaca rejects this too
    const o = this.make({ ...q, side: "sell", type: "market" });
    s.orders.push(o);
    if (this.openAt(now())) this.match(now());
    await this.save();
    return structuredClone(o);
  }
  async submitProtection(q: { symbol: string; qty: number; clientOrderId: string; stopPrice: number; takeProfitPrice: number }) {
    const s = await this.load();
    assertOrderSafe({ side: "sell", symbol: q.symbol, qty: q.qty, heldQty: s.positions[q.symbol]?.qty ?? 0 });
    const o = this.make({ symbol: q.symbol, qty: q.qty, side: "sell", type: "limit", limitPrice: q.takeProfitPrice, orderClass: "oco", clientOrderId: q.clientOrderId });
    o.legs = [this.make({ symbol: q.symbol, qty: q.qty, side: "sell", type: "stop", stopPrice: q.stopPrice })];
    s.orders.push(o);
    await this.save();
    return structuredClone(o);
  }
  async cancelOrder(id: string) {
    const s = await this.load();
    const group = s.orders.find((o) => o.id === id || o.legs.some((l) => l.id === id));
    if (!group) return;
    for (const o of [group, ...group.legs]) if ([...LIVE, "held"].includes(o.status)) o.status = "canceled";
    await this.save();
  }
  async getAsset(symbol: string) { const c = company(symbol); return c ? { symbol, name: c.name, exchange: c.exchange, tradable: c.tradable, active: true } : null; }
  async getSnaps(symbols: string[]) {
    const out = new Map<string, Snap>();
    const t = now();
    const today = etDate(t);
    const ss = mockSessions(addDays(today, -10), today);
    const prev = [...ss].reverse().find((x) => x.date < today)!;
    const cur = ss.find((x) => x.date === today);
    for (const sym of symbols) {
      if (!company(sym)) continue;
      const last = mockPrice(sym, t);
      out.set(sym, { symbol: sym, last, lastAt: t, ask: Math.round(last * 1.0005 * 100) / 100, bid: Math.round(last * 0.9995 * 100) / 100, prevClose: mockPrice(sym, prev.close), open: cur && t >= cur.open ? mockPrice(sym, cur.open) : null });
    }
    return out;
  }
  async getDailyBars(symbols: string[], start: string, end: string) {
    const out = new Map<string, Bar[]>();
    for (const sym of symbols) {
      const c = company(sym);
      if (!c) continue;
      out.set(sym, mockSessions(start, end).filter((x) => x.open < now()).map((x) => { const o = mockPrice(sym, x.open), cl = mockPrice(sym, x.close < now() ? x.close : now()); return { date: x.date, open: o, close: cl, high: Math.max(o, cl), low: Math.min(o, cl), volume: Math.round(c.adv / cl) }; }));
    }
    return out;
  }
}
