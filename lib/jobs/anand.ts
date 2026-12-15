import { and, desc, eq, gte, lt, lte, ne } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import { getDb } from "../db";
import { anandMode, newsEvents } from "../db/schema";
import { now } from "../time/clock";
import { addMin, etDate, etToUtc } from "../time/et";
import { prevSession } from "../time/sessions";
import { getBaseline } from "./snapshots";

/**
 * "Anand mode": what happens if everything goes into the hottest story each morning, sold at the close.
 * A simulation on real prices. It never sends an order.
 */
export async function anandPick(): Promise<string> {
  const db = await getDb();
  const today = etDate(now());
  const since = prevSession(await getSessions(), today)?.close ?? addMin(now(), -18 * 60);
  const rows = await db.select().from(newsEvents).where(and(ne(newsEvents.status, "ignored"), gte(newsEvents.publishedAt, since), lte(newsEvents.publishedAt, etToUtc(today, "09:30")), gte(newsEvents.materiality, 0.01)));
  const snaps = await getBroker().getSnaps([...new Set(rows.map((r) => r.tickers[0]!))]);
  let best: { e: (typeof rows)[number]; move: number; heat: number } | null = null;
  for (const e of rows) {
    const s = snaps.get(e.tickers[0]!);
    if (!s?.last || !s.prevClose) continue;
    const move = ((s.last - s.prevClose) / s.prevClose) * 100;
    const heat = (e.materiality ?? 0) * Math.abs(move);
    if (!best || heat > best.heat) best = { e, move, heat };
  }
  const [prev] = await db.select().from(anandMode).where(lt(anandMode.date, today)).orderBy(desc(anandMode.date)).limit(1);
  const equity = prev?.equity ?? (await getBaseline())?.equity ?? 100_000;
  if (!best) { await db.insert(anandMode).values({ date: today, why: "No company news had moved a price before the open, so nothing was bought.", equity }).onConflictDoNothing(); return "nothing hot today"; }
  const why = `Hottest story before the open: "${best.e.title}". ${best.e.tickers[0]} had moved ${best.move >= 0 ? "+" : ""}${best.move.toFixed(1)}% on news rated ${(best.e.materiality ?? 0).toFixed(2)} for importance.`;
  await db.insert(anandMode).values({ date: today, ticker: best.e.tickers[0]!, eventId: best.e.id, why, equity }).onConflictDoNothing();
  return `${best.e.tickers[0]} would have taken the whole portfolio`;
}
/** Opening and closing prices come from the official daily bar after the close. */
export async function anandSettle(): Promise<string> {
  const db = await getDb();
  const open = await db.select().from(anandMode).orderBy(anandMode.date);
  let equity = (await getBaseline())?.equity ?? 100_000;
  for (const r of open) {
    if (r.ticker && r.exitPrice === null) {
      const bar = (await getBroker().getDailyBars([r.ticker], r.date, r.date)).get(r.ticker)?.find((x) => x.date === r.date);
      if (!bar) { await db.update(anandMode).set({ equity }).where(eq(anandMode.date, r.date)); continue; }
      const ret = bar.close / bar.open - 1;
      equity *= 1 + ret;
      await db.update(anandMode).set({ entryPrice: bar.open, exitPrice: bar.close, returnPct: ret * 100, equity }).where(eq(anandMode.date, r.date));
    } else { if (r.returnPct !== null) equity *= 1 + r.returnPct / 100; await db.update(anandMode).set({ equity }).where(eq(anandMode.date, r.date)); }
  }
  return `Anand mode stands at $${equity.toFixed(0)}`;
}
