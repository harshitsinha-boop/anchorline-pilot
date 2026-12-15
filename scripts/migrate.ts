/** Applies the migrations in drizzle/ over the direct connection. Safe to run again. */
import "./load-env";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { redactSecrets } from "../lib/config/env";
const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) { console.error("Set DATABASE_URL_DIRECT first (Supabase > Connect > Direct connection or Session pooler)."); process.exit(1); }
const client = postgres(url, { max: 1, prepare: false, onnotice: () => undefined });
migrate(drizzle(client), { migrationsFolder: "drizzle" })
  .then(async () => { const r = await client`select count(*)::int as n from pg_tables where schemaname = 'public'`; console.log(`Migrations applied. ${r[0]?.n} tables.`); await client.end(); })
  .catch((e) => { console.error(redactSecrets(String(e))); process.exit(1); });
