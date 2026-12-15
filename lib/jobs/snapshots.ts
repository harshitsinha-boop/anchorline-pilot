import { and, desc, eq, sql } from "drizzle-orm";
import { getBroker } from "../broker";
import { FAMILIES } from "../config/families";
import { getDb, kvGet, kvSet } from "../db";
import { anandMode, families, snapshots } from "../db/schema";
import { now } from "../time/clock";
import { etDate } from "../time/et";

/** The moment the system went live: everything is measured from here. */
export interface Baseline { at: string; equity: number; spy: number | null }
export const getBaseline = () => kvGet<Baseline>("baseline");
export const UNITS = FAMILIES.reduce((a, f) => a + f.units, 0);

export async function spyPrice(): Promise<number | null> { return (await getBroker().getSnaps(["SPY"])).get("SPY")?.last ?? null; }

export async function takeSnapshot(kind: "baseline" | "intraday" | "close", spy?: number | null): Promise<void> {
  const b = getBroker();
  const db = await getDb();
  const [a, pos, s] = await Promise.all([b.getAccount(), b.getPositions(), spy === undefined ? spyPrice() : Promise.resolve(spy)]);
  const [an] = await db.select().from(anandMode).orderBy(desc(anandMode.date)).limit(1);
  const base = await getBaseline();
  await db.insert(snapshots).values({
    kind, date: etDate(now()), at: now(), equity: a.equity, cash: a.cash, spyClose: s, anandEquity: an?.equity ?? base?.equity ?? a.equity,
    navPerUnit: a.equity / UNITS, positions: pos.map((p) => ({ symbol: p.symbol, qty: p.qty, marketValue: p.marketValue, weightPct: (p.marketValue / a.equity) * 100 })),
  }).onConflictDoNothing();
}
export async function ensureBaseline(): Promise<string> {
  const have = await getBaseline();
  if (have) return "already recorded";
  const a = await getBroker().getAccount();
  const spy = await spyPrice();
  await kvSet("baseline", { at: now().toISOString(), equity: a.equity, spy } satisfies Baseline);
  await takeSnapshot("baseline", spy);
  return `went live with $${a.equity.toFixed(2)}`;
}
export async function ensureFamilies(): Promise<void> {
  const db = await getDb();
  for (const f of FAMILIES) await db.insert(families).values({ id: f.id, slug: f.slug, displayName: f.name, contributionUsd: f.contributionUsd, units: f.units }).onConflictDoNothing();
}
export async function closeSnapshot(): Promise<void> {
  const db = await getDb();
  const [have] = await db.select({ id: snapshots.id }).from(snapshots).where(and(eq(snapshots.kind, "close"), eq(snapshots.date, etDate(now()))));
  if (have) await db.delete(snapshots).where(eq(snapshots.id, have.id));
  await takeSnapshot("close");
}
export async function lastSnapshotAge(): Promise<number> {
  const [r] = await (await getDb()).select({ at: snapshots.at }).from(snapshots).orderBy(desc(snapshots.at)).limit(1);
  return r ? (+now() - +r.at) / 60_000 : Infinity;
}
export const maxWeightSeen = async () => (await (await getDb()).select({ m: sql<number | null>`max((p->>'weightPct')::float8)` }).from(sql`${snapshots}, jsonb_array_elements(${snapshots.positions}) p`))[0]?.m ?? null;
