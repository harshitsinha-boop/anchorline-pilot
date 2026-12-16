import { and, desc, eq, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import type { Account, Position } from "../broker/types";
import { env } from "../config/env";
import { LIMITS } from "../config/rules";
import { getDb } from "../db";
import { newsEvents, trades, type NewsEvent, type Trade } from "../db/schema";
import { entryLimit } from "../gate/sizing";
import type { GateState } from "../gate/gate";
import { trustFor } from "../learning/trust";
import { sectorOf } from "../news/apis";
import { inBlackout, macroFor } from "../news/macro";
import { getRules, type CurrentRules } from "../rules";
import { now } from "../time/clock";
import { etDate, etToUtc } from "../time/et";
import { inWindow, sessionsLeft, sessionsStarted, type Session } from "../time/sessions";
import { avgDollarVolumes } from "./ingest";

export interface Portfolio { account: Account; positions: Position[]; live: Trade[]; today: Trade[]; reservedCash: number; rules: CurrentRules; sessions: Session[]; marketOpen: boolean }

export async function liveTrades(): Promise<Trade[]> { return (await getDb()).select().from(trades).where(inArray(trades.status, ["pending", "open"])).orderBy(trades.createdAt); }

export async function loadPortfolio(): Promise<Portfolio> {
  const b = getBroker();
  const db = await getDb();
  const [account, positions, open, live, rules, sessions, marketOpen] = await Promise.all([b.getAccount(), b.getPositions(), b.getOrders({ status: "open" }), liveTrades(), getRules(), getSessions(), b.isOpen()]);
  const today = await db.select().from(trades).where(and(gte(trades.createdAt, etToUtc(etDate(now()), "00:00")), ne(trades.status, "cancelled")));
  // Alpaca's cash does not fall until a buy fills, so money behind unfilled buys is set aside here.
  const reservedCash = open.filter((o) => o.side === "buy").reduce((a, o) => a + (o.qty - o.filledQty) * (o.limitPrice ?? 0) * (1 + LIMITS.cashBufferPct / 100), 0);
  return { account, positions, live, today, reservedCash, rules, sessions, marketOpen };
}

/** Facts for the gate, gathered fresh each time. `extra` carries approvals made earlier in the same planning run. */
export async function buildGateState(p: Portfolio, e: NewsEvent, phase: "plan" | "execute", extra = { cash: 0, count: 0, tickers: [] as string[] }): Promise<GateState> {
  const b = getBroker();
  const sym = e.tickers[0]!;
  const t = now();
  const today = etDate(t);
  const [asset, sector, snaps, adv, trust, macro] = await Promise.all([b.getAsset(sym), sectorOf(sym), b.getSnaps([sym]), avgDollarVolumes([sym]), trustFor(e.source, e.eventType), macroFor(today)]);
  const s = snaps.get(sym);
  const last = s?.last ?? null;
  // A thin quote can be far from the real market; use it only when it is close to the last trade.
  const ask = s?.ask && last && Math.abs(s.ask - last) / last <= 0.01 ? s.ask : last;
  const db = await getDb();
  const used = e.clusterId ? await db.select({ id: trades.id }).from(trades).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).where(and(eq(newsEvents.clusterId, e.clusterId), ne(trades.status, "cancelled"))).limit(1) : [];
  const blk = inBlackout(macro, t);
  return {
    now: t, phase, sessions: p.sessions, pilotStart: env().PILOT_START, pilotEnd: env().PILOT_END, today, marketOpen: p.marketOpen,
    equity: p.account.equity, cash: p.account.cash - p.reservedCash - extra.cash, dayStartEquity: p.account.lastEquity,
    held: [...p.positions.map((x) => x.symbol), ...p.live.map((x) => x.ticker), ...extra.tickers], enteredToday: p.today.map((x) => x.ticker), openCount: Math.max(p.positions.length, p.live.length) + extra.count, entriesToday: p.today.length + extra.count,
    asset, sector, lastPrice: last, limitPrice: ask ? entryLimit(ask) : null, pctChange: s?.prevClose && last ? ((last - s.prevClose) / s.prevClose) * 100 : null, avgDollarVolume: adv.get(sym) ?? null,
    eventUsed: used.length > 0, trust, macroBlackout: blk ? `${blk.name} at ${blk.time} ET` : null, ruleVersion: p.rules.version,
  };
}

export interface Pace { completed: number; open: number; target: number; sessionsLeft: number; sessionsTotal: number; requiredPerSession: number; behind: boolean; started: boolean }
/** Being behind widens the search for ideas. It never lowers the conviction or trust floors. */
export async function getPace(): Promise<Pace> {
  const db = await getDb();
  const e = env();
  const [{ n: completed } = { n: 0 }] = await db.select({ n: sql<number>`count(*)::int` }).from(trades).where(and(eq(trades.status, "closed"), isNotNull(trades.exitAt)));
  const open = (await liveTrades()).length;
  const [{ rules }, all] = await Promise.all([getRules(), getSessions()]);
  const win = inWindow(all, e.PILOT_START, e.PILOT_END);
  const left = sessionsLeft(win, now(), e.PILOT_END);
  const due = Math.min(1, Math.max(1, sessionsStarted(win, now())) / Math.min(LIMITS.paceSessions, win.length || 1));
  return { completed, open, target: rules.target_trades, sessionsLeft: left, sessionsTotal: win.length, requiredPerSession: left ? Math.max(0, rules.target_trades - completed) / left : 0, started: left < win.length, behind: completed + open < rules.target_trades * due };
}
export async function lastLessons(n = 10): Promise<string[]> {
  const rows = await (await getDb()).select({ l: trades.lesson }).from(trades).where(isNotNull(trades.lesson)).orderBy(desc(trades.learnedAt)).limit(n);
  return rows.map((r) => r.l!);
}
