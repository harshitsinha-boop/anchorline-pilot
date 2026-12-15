import { and, eq, gte, inArray, isNotNull, ne, or } from "drizzle-orm";
import { getBroker } from "../broker";
import type { Fill } from "../broker/types";
import { getDb, kvSet } from "../db";
import { newsEvents, trades, type Trade } from "../db/schema";
import { checkLink } from "../news/linkcheck";
import { now } from "../time/clock";
import { addMin } from "../time/et";
import { getBaseline } from "./snapshots";

const vwap = (f: Fill[]) => { const q = f.reduce((a, x) => a + x.qty, 0); return { qty: q, px: q ? f.reduce((a, x) => a + x.qty * x.price, 0) / q : 0 }; };
const near = (a: number, b: number) => Math.abs(a - b) <= 0.011;

/** Pure comparison of one trade with the broker's own fill records. */
export function compareWithFills(t: Trade, fills: Fill[], clientOrderId: string | null): { ok: boolean; note: string } {
  const bad: string[] = [];
  if (clientOrderId !== t.id) bad.push(`order is labelled ${clientOrderId ?? "nothing"}, not ${t.id}`);
  const buy = vwap(fills.filter((f) => f.orderId === t.entryOrderId && f.side === "buy"));
  if (buy.qty !== t.filledQty) bad.push(`broker bought ${buy.qty}, we recorded ${t.filledQty}`);
  else if (!near(buy.px, t.entryPrice ?? 0)) bad.push(`broker price ${buy.px.toFixed(4)}, we recorded ${t.entryPrice}`);
  const ids = new Set([t.tpOrderId, t.slOrderId, t.exitOrderId, ...t.trims.map((x) => x.orderId)].filter(Boolean));
  const sells = fills.filter((f) => f.side === "sell" && ids.has(f.orderId));
  const sold = vwap(sells);
  const want = t.filledQty - t.openQty;
  if (sold.qty !== want) bad.push(`broker sold ${sold.qty}, we recorded ${want}`);
  if (t.status === "closed" && sold.qty) {
    const pnl = sold.px * sold.qty - buy.px * buy.qty;
    if (Math.abs(pnl - (t.pnlUsd ?? 0)) > Math.max(0.5, t.filledQty * 0.011)) bad.push(`broker profit ${pnl.toFixed(2)}, we recorded ${t.pnlUsd?.toFixed(2)}`);
  }
  return bad.length ? { ok: false, note: bad.join("; ") } : { ok: true, note: `${buy.qty} bought and ${sold.qty} sold, matching the broker's fills` };
}
/** `all` re-checks everything; otherwise only trades whose record is not yet confirmed. */
export async function verifyTrades(all = false): Promise<{ checked: number; mismatched: number }> {
  const db = await getDb();
  const rows = await db.select().from(trades).where(and(ne(trades.status, "cancelled"), isNotNull(trades.entryOrderId), gte(trades.filledQty, 1), ...(all ? [] : [or(ne(trades.verificationStatus, "alpaca_verified"), eq(trades.status, "open"), gte(trades.updatedAt, addMin(now(), -20)))!])));
  if (!rows.length) return { checked: 0, mismatched: 0 };
  const base = await getBaseline();
  const b = getBroker();
  const fills = await b.getFills(base ? addMin(new Date(base.at), -60) : addMin(now(), -14 * 1440));
  let mismatched = 0;
  for (const t of rows) {
    const o = await b.getOrder(t.entryOrderId!);
    const r = compareWithFills(t, fills, o?.clientOrderId ?? null);
    if (!r.ok) mismatched++;
    await db.update(trades).set({ verificationStatus: r.ok ? "alpaca_verified" : "mismatch", verificationNote: r.note, alpacaVerifiedAt: r.ok ? now() : t.alpacaVerifiedAt }).where(eq(trades.id, t.id));
  }
  return { checked: rows.length, mismatched };
}
export interface LinkFailure { tradeId: string; url: string; note: string; at: string }
/** Graders follow these links, so the ones behind open and recent trades are opened again every night. */
export async function recheckLinks(): Promise<number> {
  const db = await getDb();
  const rows = await db.select({ id: trades.id, e: newsEvents }).from(trades).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).where(inArray(trades.status, ["open", "closed"]));
  const fail: LinkFailure[] = [];
  const queue = [...rows];
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let x = queue.pop(); x; x = queue.pop()) {
      const r = await checkLink(x.e.url);
      await db.update(newsEvents).set({ linkStatus: r.status, linkOk: r.ok ?? x.e.linkOk, linkCheckedAt: now() }).where(eq(newsEvents.id, x.e.id));
      if (r.ok === false) fail.push({ tradeId: x.id, url: x.e.url, note: r.note ?? `answered ${r.status}`, at: now().toISOString() });
    }
  }));
  await kvSet("link_failures", fail);
  return fail.length;
}
/** Positions the system did not open would be a serious surprise, so they are stored and shown on /status. */
export async function unknownPositions(): Promise<string[]> {
  const live = await (await getDb()).select({ t: trades.ticker, q: trades.openQty }).from(trades).where(eq(trades.status, "open"));
  const qty = new Map<string, number>();
  for (const l of live) qty.set(l.t, (qty.get(l.t) ?? 0) + l.q);
  const pos = await getBroker().getPositions();
  const odd = [...pos.filter((p) => qty.get(p.symbol) !== p.qty).map((p) => `${p.symbol}: broker holds ${p.qty}, we recorded ${qty.get(p.symbol) ?? 0}`), ...live.filter((l) => !pos.some((p) => p.symbol === l.t)).map((l) => `${l.t}: we recorded ${l.q}, broker holds none`)];
  await kvSet("position_mismatch", odd);
  return odd;
}
