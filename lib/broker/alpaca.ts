import { z } from "zod";
import { env } from "../config/env";
import { assertOrderSafe, assertPaperOnly, InvariantError } from "../config/invariants";
import { now } from "../time/clock";
import { addMin } from "../time/et";
import { toSession } from "../time/sessions";
import { ApprovedEntry, type Asset, type Bar, type Broker, type Fill, type Order, type OrderStatus, type Snap } from "./types";

const n = z.coerce.number();
const nn = z.preprocess((v) => (v === null || v === undefined || v === "" ? null : Number(v)), z.number().nullable());
const d = z.coerce.date();
const dn = z.preprocess((v) => v ?? null, z.coerce.date().nullable().catch(null));
interface RawOrder { id: string; client_order_id: string; symbol: string; side: "buy" | "sell"; qty: number; filled_qty: number; filled_avg_price: number | null; status: string; type: string; order_class?: string | null; limit_price: number | null; stop_price: number | null; submitted_at: Date; filled_at: Date | null; legs?: RawOrder[] | null }
const orderSchema: z.ZodType<RawOrder> = z.lazy(() => z.object({
  id: z.string(), client_order_id: z.string(), symbol: z.string(), side: z.enum(["buy", "sell"]), qty: n, filled_qty: n, filled_avg_price: nn, status: z.string(),
  type: z.string(), order_class: z.string().nullish(), limit_price: nn, stop_price: nn, submitted_at: d, filled_at: dn, legs: z.array(orderSchema).nullish(),
})) as z.ZodType<RawOrder>;
const KNOWN = new Set(["new", "accepted", "held", "partially_filled", "filled", "canceled", "expired", "rejected", "pending_cancel", "replaced"]);
const mapOrder = (o: RawOrder): Order => ({
  id: o.id, clientOrderId: o.client_order_id, symbol: o.symbol, side: o.side, qty: o.qty, filledQty: o.filled_qty, filledAvgPrice: o.filled_avg_price,
  status: (o.status === "pending_new" ? "new" : KNOWN.has(o.status) ? o.status : "other") as OrderStatus, type: o.type, orderClass: o.order_class || "simple",
  limitPrice: o.limit_price, stopPrice: o.stop_price, submittedAt: o.submitted_at, filledAt: o.filled_at, legs: (o.legs ?? []).map(mapOrder),
});

export class AlpacaError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Alpaca Trading + Market Data. Docs: https://docs.alpaca.markets */
export class AlpacaBroker implements Broker {
  readonly name = "alpaca-paper" as const;
  private assets = new Map<string, Asset | null>();

  private async req(base: "trading" | "data", path: string, init?: { method?: string; body?: unknown; keepSeconds?: number }): Promise<unknown> {
    assertPaperOnly(); // re-checked on every call
    const e = env();
    if (!e.ALPACA_API_KEY_ID || !e.ALPACA_API_SECRET_KEY) throw new Error("Alpaca keys are not configured");
    const url = (base === "trading" ? e.ALPACA_TRADING_URL : e.ALPACA_DATA_URL) + path;
    const method = init?.method ?? "GET";
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method, ...(init?.keepSeconds ? { next: { revalidate: init.keepSeconds } } : { cache: "no-store" as const }), signal: AbortSignal.timeout(12_000),
          headers: { "APCA-API-KEY-ID": e.ALPACA_API_KEY_ID, "APCA-API-SECRET-KEY": e.ALPACA_API_SECRET_KEY, ...(init?.body ? { "content-type": "application/json" } : {}) },
          body: init?.body ? JSON.stringify(init.body) : undefined,
        });
      } catch (err) {
        if (method === "GET" && attempt < 2) { await sleep(400 * 2 ** attempt); continue; }
        throw err;
      }
      if (res.ok) { const t = await res.text(); return t ? JSON.parse(t) : null; }
      // Only reads are retried. A retried POST could place an order twice.
      if (method === "GET" && (res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(600 * 2 ** attempt); continue; }
      throw new AlpacaError(res.status, `Alpaca ${method} ${path.split("?")[0]} → ${res.status}: ${(await res.text()).slice(0, 300)}`);
    }
  }
  private async maybe<T>(p: Promise<T>): Promise<T | null> {
    try { return await p; } catch (e) { if (e instanceof AlpacaError && e.status === 404) return null; throw e; }
  }

  /** Pages call this, and they are saved copies: Next.js refuses to refresh one that makes a "no-store" request. */
  async getSessions(start: string, end: string) {
    const rows = z.array(z.object({ date: z.string(), open: z.string(), close: z.string() })).parse(await this.req("trading", `/v2/calendar?start=${start}&end=${end}`, { keepSeconds: 3600 }));
    return rows.map(toSession);
  }
  async isOpen() { return z.object({ is_open: z.boolean() }).parse(await this.req("trading", "/v2/clock")).is_open; }
  async getAccount() {
    const a = z.object({ account_number: z.string(), status: z.string(), equity: n, last_equity: n, cash: n, multiplier: n, shorting_enabled: z.boolean(), trading_blocked: z.boolean(), account_blocked: z.boolean() }).parse(await this.req("trading", "/v2/account"));
    return { number: a.account_number, status: a.status, equity: a.equity, lastEquity: a.last_equity, cash: a.cash, multiplier: a.multiplier, shortingEnabled: a.shorting_enabled, tradingBlocked: a.trading_blocked || a.account_blocked };
  }
  private cfg(raw: unknown) {
    const c = z.object({ no_shorting: z.boolean(), max_margin_multiplier: z.coerce.string(), suspend_trade: z.boolean(), max_options_trading_level: z.number().nullish() }).parse(raw);
    return { noShorting: c.no_shorting, maxMarginMultiplier: c.max_margin_multiplier, maxOptionsLevel: c.max_options_trading_level ?? null, suspendTrade: c.suspend_trade };
  }
  async getConfig() { return this.cfg(await this.req("trading", "/v2/account/configurations")); }
  async enforceLongOnly() {
    await this.req("trading", "/v2/account/configurations", { method: "PATCH", body: { no_shorting: true, max_margin_multiplier: "1" } });
    const c = await this.getConfig();
    if (!c.noShorting || Number(c.maxMarginMultiplier) !== 1) throw new InvariantError("long-only", "Alpaca did not accept no_shorting / 1x margin");
    return c;
  }
  async getPositions() {
    const rows = z.array(z.object({ symbol: z.string(), qty: n, avg_entry_price: n, current_price: nn, market_value: nn, unrealized_pl: nn })).parse(await this.req("trading", "/v2/positions"));
    return rows.map((p) => ({ symbol: p.symbol, qty: p.qty, avgEntryPrice: p.avg_entry_price, currentPrice: p.current_price ?? p.avg_entry_price, marketValue: p.market_value ?? p.qty * p.avg_entry_price, unrealizedPl: p.unrealized_pl ?? 0 }));
  }
  async getOrder(id: string) { const o = await this.maybe(this.req("trading", `/v2/orders/${encodeURIComponent(id)}?nested=true`)); return o ? mapOrder(orderSchema.parse(o)) : null; }
  async getOrderByClientId(id: string) { const o = await this.maybe(this.req("trading", `/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(id)}&nested=true`)); return o ? mapOrder(orderSchema.parse(o)) : null; }
  async getOrders(q: { status: "open" | "closed" | "all"; after?: Date }) {
    const p = new URLSearchParams({ status: q.status, limit: "500", nested: "true", direction: "desc" });
    if (q.after) p.set("after", q.after.toISOString());
    return z.array(orderSchema).parse(await this.req("trading", `/v2/orders?${p}`)).map(mapOrder);
  }
  async getFills(after: Date) {
    const out: Fill[] = [];
    let token = "";
    for (let page = 0; page < 20; page++) {
      const p = new URLSearchParams({ activity_types: "FILL", after: after.toISOString(), page_size: "100", direction: "asc" });
      if (token) p.set("page_token", token);
      const rows = z.array(z.object({ id: z.string(), order_id: z.string(), symbol: z.string(), side: z.string(), qty: n, price: n, transaction_time: d })).parse(await this.req("trading", `/v2/account/activities?${p}`));
      out.push(...rows.map((r) => ({ id: r.id, orderId: r.order_id, symbol: r.symbol, side: r.side.startsWith("sell") ? ("sell" as const) : ("buy" as const), qty: r.qty, price: r.price, at: r.transaction_time })));
      if (rows.length < 100) break;
      token = rows[rows.length - 1]!.id;
    }
    return out;
  }
  async getPortfolioHistory() {
    const h = z.object({ timestamp: z.array(z.number()), equity: z.array(z.number().nullable()) }).parse(await this.req("trading", "/v2/account/portfolio/history?period=1M&timeframe=1D"));
    return h.timestamp.flatMap((t, i) => (h.equity[i] ? [{ at: new Date(t * 1000), equity: h.equity[i]! }] : []));
  }
  async submitEntry(e: ApprovedEntry) {
    ApprovedEntry.assert(e);
    assertOrderSafe({ side: "buy", symbol: e.symbol, qty: e.qty, cash: e.cash, limitPrice: e.limitPrice, minCash: e.minCash });
    // A repeat of the same trade returns the order that already exists.
    const existing = await this.getOrderByClientId(e.clientOrderId);
    if (existing) return existing;
    return mapOrder(orderSchema.parse(await this.req("trading", "/v2/orders", { method: "POST", body: {
      symbol: e.symbol, qty: String(e.qty), side: "buy", type: "limit", time_in_force: "gtc", limit_price: e.limitPrice.toFixed(2), order_class: "bracket", client_order_id: e.clientOrderId,
      take_profit: { limit_price: e.takeProfitPrice.toFixed(2) }, stop_loss: { stop_price: e.stopPrice.toFixed(2) },
    } })));
  }
  private async held(symbol: string) { return (await this.getPositions()).find((p) => p.symbol === symbol)?.qty ?? 0; }
  async submitSell(o: { symbol: string; qty: number; clientOrderId: string }) {
    const existing = await this.getOrderByClientId(o.clientOrderId);
    if (existing && !["canceled", "expired", "rejected"].includes(existing.status)) return existing;
    assertOrderSafe({ side: "sell", symbol: o.symbol, qty: o.qty, heldQty: await this.held(o.symbol) });
    return mapOrder(orderSchema.parse(await this.req("trading", "/v2/orders", { method: "POST", body: { symbol: o.symbol, qty: String(o.qty), side: "sell", type: "market", time_in_force: "day", client_order_id: o.clientOrderId } })));
  }
  async submitProtection(o: { symbol: string; qty: number; clientOrderId: string; stopPrice: number; takeProfitPrice: number }) {
    const existing = await this.getOrderByClientId(o.clientOrderId);
    if (existing) return existing;
    assertOrderSafe({ side: "sell", symbol: o.symbol, qty: o.qty, heldQty: await this.held(o.symbol) });
    return mapOrder(orderSchema.parse(await this.req("trading", "/v2/orders", { method: "POST", body: {
      symbol: o.symbol, qty: String(o.qty), side: "sell", type: "limit", time_in_force: "gtc", order_class: "oco", client_order_id: o.clientOrderId,
      take_profit: { limit_price: o.takeProfitPrice.toFixed(2) }, stop_loss: { stop_price: o.stopPrice.toFixed(2) },
    } })));
  }
  async cancelOrder(id: string) {
    try { await this.req("trading", `/v2/orders/${encodeURIComponent(id)}`, { method: "DELETE" }); }
    catch (e) { if (!(e instanceof AlpacaError && (e.status === 404 || e.status === 422))) throw e; } // already gone or already filled
  }
  async getAsset(symbol: string) {
    if (this.assets.has(symbol)) return this.assets.get(symbol)!;
    const raw = await this.maybe(this.req("trading", `/v2/assets/${encodeURIComponent(symbol)}`));
    const a = raw ? z.object({ symbol: z.string(), name: z.string().nullish(), exchange: z.string(), tradable: z.boolean(), status: z.string(), class: z.string().nullish() }).parse(raw) : null;
    const out = a && (a.class ?? "us_equity") === "us_equity" ? { symbol: a.symbol, name: a.name ?? a.symbol, exchange: a.exchange, tradable: a.tradable, active: a.status === "active" } : null;
    this.assets.set(symbol, out);
    return out;
  }
  async getSnaps(symbols: string[]) {
    const out = new Map<string, Snap>();
    if (!symbols.length) return out;
    const day = z.object({ o: n, c: n, t: d }).nullish();
    const one = z.object({ latestTrade: z.object({ p: n, t: d }).nullish(), latestQuote: z.object({ ap: n, bp: n, t: d }).nullish(), dailyBar: day, prevDailyBar: day }).nullable();
    const feed = env().ALPACA_DATA_FEED;
    // IEX is thin before the open, so 15-minute-delayed consolidated data fills the gaps.
    const feeds = feed === "iex" ? ["delayed_sip", "iex"] : [feed];
    for (const fd of feeds) {
      for (let i = 0; i < symbols.length; i += 100) {
        let raw: unknown;
        try { raw = await this.req("data", `/v2/stocks/snapshots?symbols=${symbols.slice(i, i + 100).join(",")}&feed=${fd}`); } catch (e) { if (fd === "delayed_sip") continue; throw e; }
        for (const [sym, s] of Object.entries(z.record(z.string(), one).parse(raw))) {
          if (!s) continue;
          const cur: Snap = out.get(sym) ?? { symbol: sym, last: null, lastAt: null, ask: null, bid: null, prevClose: null, open: null };
          if (s.latestTrade && (!cur.lastAt || s.latestTrade.t > cur.lastAt)) { cur.last = s.latestTrade.p; cur.lastAt = s.latestTrade.t; }
          if (s.latestQuote && s.latestQuote.ap > 0) { cur.ask = s.latestQuote.ap; cur.bid = s.latestQuote.bp || null; }
          const today = now().toISOString().slice(0, 10);
          const isToday = s.dailyBar && s.dailyBar.t.toISOString().slice(0, 10) === today;
          const prev = isToday ? s.prevDailyBar : s.dailyBar;
          if (prev && (cur.prevClose === null || fd !== "iex")) cur.prevClose = prev.c;
          if (isToday && s.dailyBar) cur.open = cur.open ?? s.dailyBar.o;
          out.set(sym, cur);
        }
      }
    }
    return out;
  }
  async getDailyBars(symbols: string[], start: string, end: string) {
    const out = new Map<string, Bar[]>();
    if (!symbols.length) return out;
    // Free plans may read consolidated (SIP) history once it is 15 minutes old. IEX volume alone would understate liquidity about 40 times.
    const endIso = new Date(Math.min(Date.parse(end + "T23:59:59Z"), addMin(now(), -16).getTime())).toISOString();
    let token: string | null = null;
    do {
      const p = new URLSearchParams({ symbols: symbols.join(","), timeframe: "1Day", start, end: endIso, limit: "10000", feed: "sip", adjustment: "split" });
      if (token) p.set("page_token", token);
      const r = z.object({ bars: z.record(z.string(), z.array(z.object({ t: z.string(), o: n, h: n, l: n, c: n, v: n }))).nullish(), next_page_token: z.string().nullish() }).parse(await this.req("data", `/v2/stocks/bars?${p}`));
      for (const [sym, bars] of Object.entries(r.bars ?? {})) out.set(sym, [...(out.get(sym) ?? []), ...bars.map((b) => ({ date: b.t.slice(0, 10), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }))]);
      token = r.next_page_token ?? null;
    } while (token);
    return out;
  }
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
