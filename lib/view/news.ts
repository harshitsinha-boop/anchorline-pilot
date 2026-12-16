import { and, asc, desc, inArray, isNotNull, ne, or, isNull, eq } from "drizzle-orm";
import { eventName } from "../config/rules";
import { sourceDef, SOURCES } from "../config/sources";
import { getDb, kvGet } from "../db";
import { eventClusters, gateResults, newsEvents, proposals, trades } from "../db/schema";
import type { Tape } from "../jobs/market";
import { fmtIst } from "../time/et";
import { now } from "../time/clock";
import { loader } from "./load";

export type Outcome = "bought" | "skipped" | "blocked" | "watching" | "passed";
export interface NewsCard { id: number; ticker: string; title: string; text: string; url: string; source: string; sourceKey: string; kind: string; direction: string; weight: number; at: string; when: string; move: number | null; outcome: Outcome; why: string; trade: string | null }
/** One card for each event, newest first, with what the system did about it. */
export const getNews = loader(async (limit: number): Promise<{ now: string; cards: NewsCard[] }> => {
  const db = await getDb();
  const rows = await db.select({ e: newsEvents, c: eventClusters.canonicalEventId }).from(newsEvents).leftJoin(eventClusters, eq(eventClusters.id, newsEvents.clusterId))
    .where(and(isNotNull(newsEvents.eventType), ne(newsEvents.status, "ignored"), or(isNull(eventClusters.canonicalEventId), eq(eventClusters.canonicalEventId, newsEvents.id)))).orderBy(desc(newsEvents.publishedAt)).limit(limit);
  const ids = rows.map((r) => r.e.id);
  const ps = ids.length ? await db.select().from(proposals).where(inArray(proposals.eventId, ids)).orderBy(asc(proposals.id)) : [];
  const [ts, gs] = await Promise.all([ids.length ? db.select({ id: trades.id, e: trades.eventId, at: trades.entryAt }).from(trades).where(inArray(trades.eventId, ids)) : [], ps.length ? db.select().from(gateResults).where(inArray(gateResults.proposalId, ps.map((p) => p.id))).orderBy(asc(gateResults.id)) : []]);
  return { now: now().toISOString(), cards: rows.map(({ e }) => {
    const p = ps.filter((x) => x.eventId === e.id).at(-1), t = ts.find((x) => x.e === e.id && x.at), bad = p ? gs.filter((g) => g.proposalId === p.id).at(-1)?.checks.filter((c) => !c.passed) ?? [] : [];
    const outcome: Outcome = t ? "bought" : !p ? (e.direction === "bullish" && (e.materiality ?? 0) >= 0.4 ? "watching" : "passed") : bad.length ? "blocked" : p.status === "skipped" ? "skipped" : "watching";
    const why = t || (p && !bad.length) ? p?.thesis ?? "" : bad.length ? `Stopped by the rules. ${bad.map((c) => `${c.name}: ${c.value}`).join("; ")}.` : e.triageReason ?? "";
    return { id: e.id, ticker: e.tickers[0] ?? "", title: e.title, text: e.excerpt.replace(/\s+/g, " ").slice(0, 170), url: e.url, source: sourceDef(e.source).name, sourceKey: e.source, kind: eventName(e.eventType), direction: e.direction ?? "neutral", weight: e.materiality ?? 0, at: e.publishedAt.toISOString(), when: fmtIst(e.publishedAt), move: e.priceSnap?.pctChange ?? null, outcome, why, trade: t?.id ?? null };
  }) };
});
export const getTape = loader(() => kvGet<Tape>("market_tape"));
export const READS = SOURCES.map((s) => ({ key: s.key, name: s.name, why: s.why, kind: { primary: "Official source", wire: "Press release service", media: "News service", aggregator: "News collector" }[s.kind] }));
