/**
 * Stores the address and the timer secret in Supabase Vault, which lets the scheduled calls begin.
 * Both are read from .env.local and sent as parameters, so the secret never appears in an SQL file or on screen.
 * Safe to run again, for example after CRON_SECRET changes.
 */
import "./load-env";
import { redactSecrets } from "../lib/config/env";
import { connect } from "../lib/db/connect";

async function main(): Promise<void> {
  const { DATABASE_URL: url, APP_BASE_URL: base, CRON_SECRET: secret } = process.env;
  if (!url || !base || !secret) throw new Error("DATABASE_URL, APP_BASE_URL and CRON_SECRET must all be set in .env.local");
  if (!base.startsWith("https://")) throw new Error("APP_BASE_URL must be the public https address");
  if (secret.length < 24) throw new Error("CRON_SECRET must have at least 24 characters");
  const db = connect(url, 1);
  try {
    for (const [name, value] of [["app_base_url", base], ["cron_secret", secret]] as const) {
      const [old] = await db<{ id: string }[]>`select id from vault.secrets where name = ${name}`;
      if (old) await db`select vault.update_secret(${old.id}::uuid, ${value}::text)`;
      else await db`select vault.create_secret(${value}::text, ${name}::text)`;
    }
    const jobs = await db<{ jobname: string }[]>`select jobname from cron.job where active and jobname like 'anchorline-tick%'`;
    if (!jobs.length) throw new Error("The secrets are stored, but the timer is missing. Run supabase/cron.sql first");
    console.log(`Timer started: ${jobs.length} schedules will call ${base}. The first call comes within five minutes; see /status.`);
  } finally { await db.end(); }
}
main().catch((e) => { console.error(redactSecrets(e instanceof Error ? e.message : String(e))); process.exit(1); });
