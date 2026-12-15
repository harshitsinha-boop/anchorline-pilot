import { and, eq } from "drizzle-orm";
import { PRIOR_STRENGTH, SOURCES, sourceDef } from "../config/sources";
import { getDb } from "../db";
import { sourceEventStats, sources, trustHistory, type SourceRow } from "../db/schema";
import { now } from "../time/clock";

export const SHADOW_WEIGHT = 0.25;
/** Hundreds of shadow scores must not drown a handful of real trades, so their total weight is capped. */
export const SHADOW_CAP = 20;
export interface Evidence { priorAlpha: number; priorBeta: number; tradeAlpha: number; tradeBeta: number; shadowAlpha: number; shadowBeta: number }

/** Beta posterior mean with prior, trade and (capped) shadow evidence pooled, so each counts by how much of it there is. */
export function blendTrust(e: Evidence): number {
  const s = e.shadowAlpha + e.shadowBeta;
  const k = s > SHADOW_CAP ? SHADOW_CAP / s : 1;
  const a = e.priorAlpha + e.tradeAlpha + e.shadowAlpha * k, b = e.priorBeta + e.tradeBeta + e.shadowBeta * k;
  return a / (a + b);
}
export async function ensureSource(key: string): Promise<SourceRow> {
  const db = await getDb();
  const [row] = await db.select().from(sources).where(eq(sources.key, key));
  if (row) return row;
  const d = sourceDef(key);
  const inserted = await db.insert(sources).values({ key, displayName: d.name, kind: d.kind, priorAlpha: d.prior * PRIOR_STRENGTH, priorBeta: (1 - d.prior) * PRIOR_STRENGTH, trust: d.prior }).onConflictDoNothing().returning();
  if (inserted[0]) await db.insert(trustHistory).values({ source: key, trust: d.prior, reason: "Starting trust", at: now() });
  return (await db.select().from(sources).where(eq(sources.key, key)))[0]!;
}
export async function ensureAllSources(): Promise<SourceRow[]> { for (const s of SOURCES) await ensureSource(s.key); return (await getDb()).select().from(sources); }

export async function addEvidence(key: string, kind: "trade" | "shadow", alpha: number, beta: number, reason: string, eventType?: string | null): Promise<{ before: number; after: number }> {
  const db = await getDb();
  const s = await ensureSource(key);
  const next = { ...s, ...(kind === "trade" ? { tradeAlpha: s.tradeAlpha + alpha, tradeBeta: s.tradeBeta + beta } : { shadowAlpha: s.shadowAlpha + alpha, shadowBeta: s.shadowBeta + beta }) };
  const trust = blendTrust(next);
  await db.update(sources).set({ tradeAlpha: next.tradeAlpha, tradeBeta: next.tradeBeta, shadowAlpha: next.shadowAlpha, shadowBeta: next.shadowBeta, trust }).where(eq(sources.key, key));
  await db.insert(trustHistory).values({ source: key, trust, reason, at: now() });
  if (kind === "trade" && eventType) {
    await db.insert(sourceEventStats).values({ source: key, eventType }).onConflictDoNothing();
    const [r] = await db.select().from(sourceEventStats).where(and(eq(sourceEventStats.source, key), eq(sourceEventStats.eventType, eventType)));
    if (r) await db.update(sourceEventStats).set({ alpha: r.alpha + alpha, beta: r.beta + beta }).where(eq(sourceEventStats.id, r.id));
  }
  return { before: s.trust, after: trust };
}
/** Source trust, nudged by how that source has done on this kind of event (worth at most what the trades behind it are worth). */
export async function trustFor(key: string, eventType?: string | null): Promise<number> {
  const s = await ensureSource(key);
  if (!eventType) return s.trust;
  const [r] = await (await getDb()).select().from(sourceEventStats).where(and(eq(sourceEventStats.source, key), eq(sourceEventStats.eventType, eventType)));
  if (!r) return s.trust;
  return (s.trust * PRIOR_STRENGTH + r.alpha) / (PRIOR_STRENGTH + r.alpha + r.beta);
}
