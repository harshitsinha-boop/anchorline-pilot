import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import { getDb } from "../db";
import { newsEvents, proposals, shadowScores, trades } from "../db/schema";
import { addEvidence, SHADOW_WEIGHT } from "../learning/trust";
import { postmortem } from "../llm/writing";
import { now } from "../time/clock";
import { etDate } from "../time/et";

/** Under 0.2% either way is noise, so it counts as half a win and half a loss. */
export const outcome = (pct: number): [number, number] => (Math.abs(pct) < 0.2 ? [0.5, 0.5] : pct > 0 ? [1, 0] : [0, 1]);

/** Each closed trade teaches once, and only after the broker has confirmed its numbers. */
export async function learnFromTrades(deadlineMs: number): Promise<{ detail: string; again: boolean }> {
  const db = await getDb();
  const rows = await db.select({ t: trades, p: proposals, e: newsEvents }).from(trades).innerJoin(proposals, eq(proposals.id, trades.proposalId)).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId))
    .where(and(eq(trades.status, "closed"), isNull(trades.learnedAt), eq(trades.verificationStatus, "alpaca_verified"))).orderBy(asc(trades.exitAt));
  const out: string[] = [];
  for (const { t, p, e } of rows) {
    if (Date.now() > deadlineMs) return { detail: out.join("; "), again: true };
    // Claiming the row first means a crash can lose one lesson but never count a trade twice.
    const claim = await db.update(trades).set({ learnedAt: now() }).where(and(eq(trades.id, t.id), isNull(trades.learnedAt))).returning({ id: trades.id });
    if (!claim.length) continue;
    const [a, b] = outcome(t.returnPct ?? 0);
    const r = await addEvidence(t.source, "trade", a, b, `${t.ticker} ${(t.returnPct ?? 0) >= 0 ? "+" : ""}${t.returnPct?.toFixed(2)}% (${t.id})`, e.eventType);
    const pm = await postmortem(t, p, e);
    if (pm) await db.update(trades).set({ postmortem: pm.postmortem, lesson: pm.lesson }).where(eq(trades.id, t.id));
    out.push(`${t.ticker}: ${t.source} trust ${r.before.toFixed(2)} to ${r.after.toFixed(2)}`);
  }
  // A lesson that failed to write earlier is tried again; the trust score is not touched twice.
  const missing = await db.select({ t: trades, p: proposals, e: newsEvents }).from(trades).innerJoin(proposals, eq(proposals.id, trades.proposalId)).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).where(and(eq(trades.status, "closed"), isNull(trades.lesson), eq(trades.verificationStatus, "alpaca_verified"))).limit(5);
  for (const m of missing) { if (Date.now() > deadlineMs) break; const pm = await postmortem(m.t, m.p, m.e); if (pm) await db.update(trades).set({ postmortem: pm.postmortem, lesson: pm.lesson }).where(eq(trades.id, m.t.id)); }
  return { detail: out.join("; ") || "no newly closed trades", again: false };
}
/** Scores every directional story, traded or not, against the first close after it. This tests a source many times more often than trades do. */
export async function scoreShadows(): Promise<string> {
  const db = await getDb();
  const rows = await db.select({ s: shadowScores, e: newsEvents }).from(shadowScores).innerJoin(newsEvents, eq(newsEvents.id, shadowScores.eventId)).where(isNull(shadowScores.scoredAt)).limit(600);
  const sessions = await getSessions();
  const due = rows.flatMap((r) => { const s = sessions.find((x) => x.close > r.s.refAt); return s && +now() - +s.close > 15 * 60_000 ? [{ ...r, date: s.date }] : []; });
  if (!due.length) return "no stories to score";
  const from = due.map((d) => d.date).sort()[0]!;
  const bars = await getBroker().getDailyBars([...new Set(due.map((d) => d.s.ticker))], from, etDate(now()));
  const sums = new Map<string, { a: number; b: number; n: number; hit: number }>();
  const stale: number[] = [];
  for (const d of due) {
    const close = bars.get(d.s.ticker)?.find((x) => x.date === d.date)?.close;
    if (!close) { if (+now() - +d.s.refAt > 5 * 86_400_000) stale.push(d.s.id); continue; }
    const ret = ((close - d.s.refPrice) / d.s.refPrice) * 100;
    const signed = d.s.direction === "bullish" ? ret : -ret;
    const [a, b] = outcome(signed);
    await db.update(shadowScores).set({ nextClosePrice: close, returnPct: ret, hit: signed >= 0.2 ? true : signed <= -0.2 ? false : null, scoredAt: now() }).where(eq(shadowScores.id, d.s.id));
    const x = sums.get(d.s.source) ?? { a: 0, b: 0, n: 0, hit: 0 };
    sums.set(d.s.source, { a: x.a + a, b: x.b + b, n: x.n + 1, hit: x.hit + (signed >= 0.2 ? 1 : 0) });
  }
  if (stale.length) await db.delete(shadowScores).where(inArray(shadowScores.id, stale));
  for (const [src, x] of sums) await addEvidence(src, "shadow", x.a * SHADOW_WEIGHT, x.b * SHADOW_WEIGHT, `${x.hit} of ${x.n} stories pointed the right way by the close`);
  return [...sums].map(([s, x]) => `${s} ${x.hit}/${x.n}`).join(", ") || "no closing prices yet";
}
