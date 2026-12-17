import { and, eq, inArray, isNull, ne } from "drizzle-orm";
import { getBroker } from "../broker";
import { sleep } from "../broker/alpaca";
import type { Order } from "../broker/types";
import { isMock } from "../config/env";
import { LIMITS } from "../config/rules";
import { getDb } from "../db";
import { trades, type Trade } from "../db/schema";
import { now } from "../time/clock";
import { liveTrades } from "./portfolio";

export type ExitReason = "take_profit" | "stop" | "time_limit" | "thesis_break" | "rule_change" | "pause_close" | "pilot_end" | "trim";
const DEAD = ["canceled", "expired", "rejected"];
const done = (o: Order | null) => !o || o.status === "filled" || DEAD.includes(o.status);
const save = async (id: string, v: Partial<typeof trades.$inferInsert>) => { await (await getDb()).update(trades).set(v).where(eq(trades.id, id)); };
export const getTrade = async (id: string): Promise<Trade | null> => (await (await getDb()).select().from(trades).where(eq(trades.id, id)))[0] ?? null;

/** Alpaca's bracket legs only wake when the entry fills completely, so anything else needs its own stop and target. */
async function protect(t: Trade, qty: number): Promise<void> {
  if (qty < 1 || !t.stopPrice || !t.takeProfitPrice) return;
  const b = getBroker();
  // A stop or target that sold part of the holding before it was cancelled must stay on the record.
  const old = (await Promise.all([t.tpOrderId, t.slOrderId].map((id) => (id ? b.getOrder(id) : null)))).filter((o): o is Order => !!o && o.filledQty > 0 && !t.trims.some((x) => x.orderId === o.id));
  if (old.length) await save(t.id, { trims: [...t.trims, ...old.map((o) => ({ qty: o.filledQty, price: o.filledAvgPrice!, at: (o.filledAt ?? now()).toISOString(), orderId: o.id, reason: "stop or target filled in part" }))] });
  for (let n = 1; n <= 5; n++) {
    const cid = `${t.id}-P${n}`;
    const prev = await b.getOrderByClientId(cid);
    if (prev && done(prev) && prev.legs.every(done)) continue;
    const o = prev ?? (await b.submitProtection({ symbol: t.ticker, qty, clientOrderId: cid, stopPrice: t.stopPrice, takeProfitPrice: t.takeProfitPrice }));
    await save(t.id, { tpOrderId: o.id, slOrderId: o.legs.find((l) => l.type.startsWith("stop"))?.id ?? null });
    return;
  }
}
/** Brings one trade in line with the broker. The broker is always right. */
export async function syncTrade(t0: Trade): Promise<Trade> {
  const b = getBroker();
  let t = t0;
  if (t.status === "pending") {
    let o = t.entryOrderId ? await b.getOrder(t.entryOrderId) : await b.getOrderByClientId(t.id);
    const age = (+now() - +(t.entrySubmittedAt ?? t.createdAt)) / 60_000;
    if (!o) { if (age > 2) await save(t.id, { status: "cancelled", exitNote: "The order never reached the broker" }); return (await getTrade(t.id))!; }
    if (!done(o) && age >= LIMITS.entryTimeoutMin) {
      await b.cancelOrder(o.id);
      for (let i = 0; i < 8 && !done(o); i++) { if (i) await sleep(isMock() ? 0 : 400); o = (await b.getOrder(o!.id))!; }
    }
    const base = { entryOrderId: o.id, filledQty: o.filledQty, openQty: o.filledQty, entryPrice: o.filledAvgPrice, entryAt: o.filledQty ? (o.filledAt ?? t.entryAt ?? now()) : null };
    if (o.status === "filled") await save(t.id, { ...base, status: "open", tpOrderId: o.legs.find((l) => l.type === "limit")?.id ?? null, slOrderId: o.legs.find((l) => l.type.startsWith("stop"))?.id ?? null });
    else if (DEAD.includes(o.status)) {
      if (!o.filledQty) await save(t.id, { ...base, status: "cancelled", exitNote: o.status === "rejected" ? "The broker rejected the order" : "Not bought: the order did not fill promptly at our price, so it was cancelled" });
      else { await save(t.id, { ...base, status: "open" }); await protect({ ...t, ...base } as Trade, o.filledQty); }
    } else await save(t.id, base);
    t = (await getTrade(t.id))!;
    if (t.status !== "open") return t;
  }
  if (t.status !== "open") return t;

  const [tp, sl, ex] = await Promise.all([t.tpOrderId, t.slOrderId, t.exitOrderId].map((id) => (id ? b.getOrder(id) : null)));
  const parts = [tp, sl, ex].filter((o): o is Order => !!o && o.side === "sell" && o.filledQty > 0).map((o) => ({ o, qty: o.filledQty, px: o.filledAvgPrice ?? 0, at: o.filledAt ?? now() }));
  const trimmed = t.trims.reduce((a, x) => a + x.qty, 0);
  const sold = parts.reduce((a, x) => a + x.qty, 0) + trimmed;
  if (sold >= t.filledQty && parts.length) {
    const q = parts.reduce((a, x) => a + x.qty, 0);
    const exitPrice = parts.reduce((a, x) => a + x.qty * x.px, 0) / q;
    const proceeds = exitPrice * q + t.trims.reduce((a, x) => a + x.qty * x.price, 0);
    const cost = t.entryPrice! * t.filledQty;
    const last = parts.reduce((a, x) => (x.at >= a.at ? x : a));
    const reason = last.o.id === tp?.id ? "take_profit" : last.o.id === sl?.id ? "stop" : t.exitReason;
    await save(t.id, { status: "closed", openQty: 0, exitPrice, exitAt: last.at, exitOrderId: last.o.id, exitReason: reason, pnlUsd: proceeds - cost, returnPct: ((proceeds - cost) / cost) * 100, lastPrice: exitPrice });
  } else {
    await save(t.id, { openQty: t.filledQty - sold });
    // A day order that died part-filled: keep what it sold and let the next pass try again.
    if (ex && DEAD.includes(ex.status)) await save(t.id, { exitOrderId: null, ...(ex.filledQty ? { trims: [...t.trims, { qty: ex.filledQty, price: ex.filledAvgPrice!, at: now().toISOString(), orderId: ex.id, reason: t.exitReason ?? "exit" }] } : {}) });
  }
  return (await getTrade(t.id))!;
}
export async function syncAll(): Promise<Trade[]> {
  const out: Trade[] = [];
  const pos = new Map((await getBroker().getPositions()).map((p) => [p.symbol, p]));
  for (const t of await liveTrades()) {
    const s = await syncTrade(t);
    const p = pos.get(s.ticker);
    if (s.status === "open" && p) await save(s.id, { lastPrice: p.currentPrice });
    out.push(s);
  }
  return out.filter((t) => t.status === "open" || t.status === "pending");
}
async function releaseShares(t: Trade): Promise<void> {
  const b = getBroker();
  const ids = [t.tpOrderId, t.slOrderId].filter((x): x is string => !!x);
  for (const id of ids) if (!done(await b.getOrder(id))) await b.cancelOrder(id);
  for (let i = 0; i < 12; i++) { if ((await Promise.all(ids.map((id) => b.getOrder(id)))).every(done)) return; await sleep(isMock() ? 0 : 400); }
  throw new Error(`${t.ticker}: stop and target are still cancelling; trying again on the next tick`);
}
const nextId = async (t: Trade, kind: "X" | "T") => { for (let n = 1; ; n++) { const id = `${t.id}-${kind}${n}`; const o = await getBroker().getOrderByClientId(id); if (!o || !DEAD.includes(o.status)) return id; } };

/** Sells the whole holding at market. Returns false when the market is closed; the caller's next tick tries again. */
export async function exitTrade(t0: Trade, reason: ExitReason, note: string): Promise<boolean> {
  const b = getBroker();
  if (!(await b.isOpen())) return false;
  let t = await syncTrade(t0);
  if (t.status === "pending" && t.entryOrderId) { await b.cancelOrder(t.entryOrderId); t = await syncTrade({ ...t, entrySubmittedAt: new Date(0) }); }
  if (t.status !== "open" || t.exitOrderId) return true;
  await releaseShares(t);
  t = await syncTrade(t); // a leg may have filled while it was being cancelled
  if (t.status !== "open") return true;
  const held = (await b.getPositions()).find((p) => p.symbol === t.ticker)?.qty ?? 0;
  const qty = Math.min(t.openQty, held);
  if (qty < 1) return true;
  const o = await b.submitSell({ symbol: t.ticker, qty, clientOrderId: await nextId(t, "X") });
  await save(t.id, { exitOrderId: o.id, exitReason: reason, exitNote: note });
  for (let i = 0; i < 6 && t.status === "open"; i++) { if (i) await sleep(isMock() ? 0 : 500); t = await syncTrade((await getTrade(t.id))!); }
  return true;
}
/** Sells part of a holding, then puts the stop and target back on what remains. */
export async function trimTrade(t0: Trade, sellQty: number, note: string): Promise<boolean> {
  const b = getBroker();
  if (!(await b.isOpen())) return false;
  let t = await syncTrade(t0);
  if (t.status !== "open" || t.exitOrderId || sellQty < 1) return false;
  if (sellQty >= t.openQty) return exitTrade(t, "rule_change", note);
  await releaseShares(t);
  t = await syncTrade(t);
  if (t.status !== "open") return true;
  let o = await b.submitSell({ symbol: t.ticker, qty: sellQty, clientOrderId: `${t.id}-T${t.trims.length + 1}` });
  for (let i = 0; i < 10 && !done(o); i++) { await sleep(isMock() ? 0 : 400); o = (await b.getOrder(o.id)) ?? o; }
  if (o.filledQty > 0) { const trims = [...t.trims, { qty: o.filledQty, price: o.filledAvgPrice!, at: now().toISOString(), orderId: o.id, reason: note }]; await save(t.id, { trims, openQty: t.openQty - o.filledQty }); t = (await getTrade(t.id))!; }
  await protect(t, t.openQty);
  return true;
}
/** Every open holding must have a working stop. Repairs any gap left by a crash or a cancelled leg. */
export async function repairProtection(): Promise<number> {
  const b = getBroker();
  let n = 0;
  const open = await (await getDb()).select().from(trades).where(and(eq(trades.status, "open"), isNull(trades.exitOrderId)));
  for (const t of open) {
    const sl = t.slOrderId ? await b.getOrder(t.slOrderId) : null;
    if (sl && !done(sl)) continue;
    const tp = t.tpOrderId ? await b.getOrder(t.tpOrderId) : null;
    if (tp && !done(tp)) continue;
    const s = await syncTrade(t);
    if (s.status === "open" && s.openQty > 0) { await protect(s, s.openQty); n++; }
  }
  return n;
}
export const tradesWithTicker = async (ids: string[]) => (ids.length ? (await getDb()).select().from(trades).where(and(inArray(trades.id, ids), ne(trades.status, "cancelled"))) : []);
