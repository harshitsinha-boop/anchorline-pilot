import path from "node:path";
import fs from "node:fs";
import { eq, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { env } from "../config/env";
import * as schema from "./schema";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
const MIGRATIONS = path.join(process.cwd(), "drizzle");
const g = globalThis as unknown as { __anchorlineDb?: Promise<Db> };

async function open(): Promise<Db> {
  const e = env();
  if (e.DATABASE_URL) {
    const [{ default: postgres }, { drizzle }] = await Promise.all([import("postgres"), import("drizzle-orm/postgres-js")]);
    // prepare:false because Supabase's transaction pooler does not support prepared statements.
    const client = postgres(e.DATABASE_URL, { prepare: false, max: 5, idle_timeout: 20, connect_timeout: 10 });
    return drizzle(client, { schema }) as unknown as Db;
  }
  if (!e.MOCK_MODE) throw new Error("DATABASE_URL is required when MOCK_MODE=false");
  // Mock mode without a database: an embedded Postgres, with the same migrations as production.
  const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([import("@electric-sql/pglite"), import("drizzle-orm/pglite"), import("drizzle-orm/pglite/migrator")]);
  let dir: string | undefined = e.PGLITE_DIR === "memory" || process.env.VERCEL ? undefined : path.resolve(/*turbopackIgnore: true*/ e.PGLITE_DIR ?? ".data/pglite");
  if (dir) { try { fs.mkdirSync(path.dirname(dir), { recursive: true }); } catch { dir = undefined; } }
  const db = drizzle(dir ? new PGlite(dir) : new PGlite(), { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return db as unknown as Db;
}
export function getDb(): Promise<Db> {
  g.__anchorlineDb ??= open().catch((err) => { g.__anchorlineDb = undefined; throw err; });
  return g.__anchorlineDb;
}
/** Tests and scripts only. */
export function resetDbHandle(): void { g.__anchorlineDb = undefined; }

export async function kvGet<T>(key: string): Promise<T | null> {
  const [row] = await (await getDb()).select().from(schema.kv).where(eq(schema.kv.key, key));
  return (row?.value as T) ?? null;
}
/** Setting a key to null removes it: the column never holds an empty value. */
export async function kvSet(key: string, value: unknown): Promise<void> {
  if (value === null || value === undefined) { await (await getDb()).delete(schema.kv).where(eq(schema.kv.key, key)); return; }
  await (await getDb()).insert(schema.kv).values({ key, value }).onConflictDoUpdate({ target: schema.kv.key, set: { value } });
}

export function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : ((res as { rows?: T[] }).rows ?? [])) as T[];
}

export async function countDemoRows(): Promise<number> {
  const db = await getDb();
  let n = 0;
  for (const t of Object.values(schema.ALL_TABLES)) {
    const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(t).where(eq(t.isDemo, true));
    n += r?.n ?? 0;
  }
  return n;
}
export async function wipeDemoRows(): Promise<void> {
  const db = await getDb();
  // Children first, so foreign keys hold.
  const T = schema.ALL_TABLES;
  for (const t of [T.trades, T.gateResults, T.proposals, T.shadowScores, T.newsEvents, T.eventClusters, T.rulesVersions, T.pendingConfirmations, T.emails, T.sourceEventStats, T.trustHistory, T.sources, T.snapshots, T.families, T.llmCalls, T.dailyCosts, T.jobRuns, T.fxRates, T.anandMode, T.kv]) {
    await db.delete(t).where(eq(t.isDemo, true));
  }
}
export { schema };
