import type { GateResult, Proposal } from "../db/schema";
import type { Session } from "../time/sessions";

export type OrderStatus = "new" | "accepted" | "held" | "partially_filled" | "filled" | "canceled" | "expired" | "rejected" | "pending_cancel" | "replaced" | "other";
export interface Order {
  id: string; clientOrderId: string; symbol: string; side: "buy" | "sell"; qty: number; filledQty: number; filledAvgPrice: number | null; status: OrderStatus;
  type: string; orderClass: string; limitPrice: number | null; stopPrice: number | null; submittedAt: Date; filledAt: Date | null; legs: Order[];
}
export interface Account { number: string; status: string; equity: number; lastEquity: number; cash: number; multiplier: number; shortingEnabled: boolean; tradingBlocked: boolean }
export interface Position { symbol: string; qty: number; avgEntryPrice: number; currentPrice: number; marketValue: number; unrealizedPl: number }
export interface Fill { id: string; orderId: string; symbol: string; side: "buy" | "sell"; qty: number; price: number; at: Date }
export interface Asset { symbol: string; name: string; exchange: string; tradable: boolean; active: boolean }
export interface Snap { symbol: string; last: number | null; lastAt: Date | null; ask: number | null; bid: number | null; prevClose: number | null; open: number | null }
export interface Bar { date: string; open: number; high: number; low: number; close: number; volume: number }
export interface AccountConfig { noShorting: boolean; maxMarginMultiplier: string; maxOptionsLevel: number | null; suspendTrade: boolean }

const issued = new WeakSet<object>();
/**
 * The only thing a broker accepts for an entry. It can only be made from a stored, approved gate result,
 * so no code path can buy without passing the risk gate (hard invariant 4).
 */
export class ApprovedEntry {
  readonly symbol: string; readonly qty: number; readonly limitPrice: number; readonly stopPrice: number; readonly takeProfitPrice: number;
  readonly gateResultId: number; readonly proposalId: number; readonly eventId: number;
  private constructor(readonly clientOrderId: string, g: GateResult, p: Proposal, readonly cash: number, readonly minCash: number, stop: number, tp: number) {
    this.symbol = p.ticker; this.qty = g.qty!; this.limitPrice = g.limitPrice!; this.stopPrice = stop; this.takeProfitPrice = tp;
    this.gateResultId = g.id; this.proposalId = p.id; this.eventId = p.eventId;
  }
  static issue(clientOrderId: string, g: GateResult, p: Proposal, cash: number, minCash: number): ApprovedEntry {
    if (!g.id || !g.approved || g.phase !== "execute") throw new Error("entry refused: no stored, approved execution-time gate result");
    if (g.proposalId !== p.id || p.action !== "BUY" || !p.eventId) throw new Error("entry refused: gate result does not belong to this BUY proposal");
    if (!g.qty || !g.limitPrice || g.checks.some((c) => !c.passed)) throw new Error("entry refused: gate result is incomplete");
    const r2 = (x: number) => Math.round(x * 100) / 100;
    const e = new ApprovedEntry(clientOrderId, g, p, cash, minCash, r2(g.limitPrice * (1 - p.stopPct! / 100)), r2(g.limitPrice * (1 + p.takeProfitPct! / 100)));
    issued.add(e);
    return e;
  }
  static assert(e: ApprovedEntry): void { if (!issued.has(e)) throw new Error("entry refused: not an issued ApprovedEntry"); }
}

export interface Broker {
  readonly name: "alpaca-paper" | "mock";
  getSessions(start: string, end: string): Promise<Session[]>;
  isOpen(): Promise<boolean>;
  getAccount(): Promise<Account>;
  getConfig(): Promise<AccountConfig>;
  enforceLongOnly(): Promise<AccountConfig>;
  getPositions(): Promise<Position[]>;
  getOrder(id: string): Promise<Order | null>;
  getOrderByClientId(id: string): Promise<Order | null>;
  getOrders(q: { status: "open" | "closed" | "all"; after?: Date }): Promise<Order[]>;
  getFills(after: Date): Promise<Fill[]>;
  getPortfolioHistory(): Promise<{ at: Date; equity: number }[]>;
  submitEntry(e: ApprovedEntry): Promise<Order>;
  submitSell(o: { symbol: string; qty: number; clientOrderId: string }): Promise<Order>;
  submitProtection(o: { symbol: string; qty: number; clientOrderId: string; stopPrice: number; takeProfitPrice: number }): Promise<Order>;
  cancelOrder(id: string): Promise<void>;
  getAsset(symbol: string): Promise<Asset | null>;
  getSnaps(symbols: string[]): Promise<Map<string, Snap>>;
  getDailyBars(symbols: string[], start: string, end: string): Promise<Map<string, Bar[]>>;
}
