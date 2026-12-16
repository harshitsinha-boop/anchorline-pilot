import { testSender } from "../email/auth";
import Anthropic from "@anthropic-ai/sdk";
import { AgentMailClient } from "agentmail";
import { sql } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import { ai, env, redactSecrets } from "../config/env";
import { askGemini } from "../llm/gemini";
import { sourceDef } from "../config/sources";
import { assertPaperOnly, PAPER_HOST } from "../config/invariants";
import { countDemoRows, getDb, kvGet, rowsOf } from "../db";
import { FX_URL } from "../fx";
import { newsSources } from "../news/registry";
import { getJson } from "../news/http";
import { now } from "../time/clock";
import { addMin } from "../time/et";
import { inWindow } from "../time/sessions";

/** ok: true is green, false is red, null is a warning that does not stop the pilot. */
export interface Check { area: string; name: string; ok: boolean | null; detail: string }
/** A failed query hides the reason, such as a wrong password, one level down. */
export const reason = (x: unknown): string => { const c = x instanceof Error ? x.cause : undefined; return c instanceof Error && c.message ? c.message : x instanceof Error ? x.message : String(x); };

export async function runDoctor(): Promise<Check[]> {
  const e = env();
  const mock = e.MOCK_MODE;
  const out: Check[] = [];
  const put = (area: string, name: string, ok: boolean | null, detail: string) => out.push({ area, name, ok, detail: redactSecrets(detail).slice(0, 260) });
  const run = async (area: string, name: string, f: () => Promise<[boolean | null, string]>, soft = false) => { try { const [ok, d] = await f(); put(area, name, ok, d); } catch (x) { put(area, name, soft ? null : false, reason(x)); } };

  put("Mode", "MOCK_MODE", true, mock ? "true: fictional market, no real services" : "false: live services, paper money");
  const need = ["DATABASE_URL", "ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY", "AGENTMAIL_API_KEY", "AGENTMAIL_INBOX_ID", "AGENTMAIL_WEBHOOK_SECRET", "CRON_SECRET", "ADMIN_TOKEN"] as const;
  put("Settings", ai(e).keyName, ai(e).key ? true : mock ? null : false, ai(e).key ? "set" : mock ? "not needed in mock mode" : "missing");
  const soft = { DATABASE_URL_DIRECT: "only npm run db:migrate uses it", FINNHUB_API_KEY: "company sectors stay unknown, and a sector block then stops every trade", SEC_USER_AGENT: "SEC refuses requests without a contact address, so the two best sources are lost", FRED_API_KEY: "the saved release calendar is used alone", GITHUB_REPO_URL: "the verify page cannot link the code", HEALTHCHECKS_PING_URL: "no outside alarm if the scheduler stops" } as const;
  for (const k of need) put("Settings", k, e[k] ? true : mock ? null : false, e[k] ? "set" : mock ? "not needed in mock mode" : "missing");
  for (const [k, why] of Object.entries(soft)) { const v = e[k as keyof typeof soft]; const bad = !v || /<|contact-email/.test(v); put("Settings", k, bad ? null : true, bad ? `not set: ${why}` : "set"); }
  put("Settings", "Pilot window", true, `${e.PILOT_START} to ${e.PILOT_END}`);
  put("Settings", "APP_BASE_URL", !mock && /localhost|127\.0\.0\.1/.test(e.APP_BASE_URL) ? false : true, e.APP_BASE_URL);
  for (const k of ["CRON_SECRET", "ADMIN_TOKEN"] as const) if (e[k] && e[k]!.length < 24) put("Settings", `${k} strength`, false, "use at least 24 random characters");
  await run("Safety", "Paper trading address", async () => { assertPaperOnly(); return [true, `only ${PAPER_HOST} is possible`]; });

  await run("Database", "Connection and tables", async () => { const r = rowsOf<{ n: number }>(await (await getDb()).execute(sql`select count(*)::int as n from pg_tables where schemaname = 'public'`)); return [(r[0]?.n ?? 0) >= 20, `${r[0]?.n} tables`]; });
  await run("Database", "Row level security on every table", async () => { const r = rowsOf<{ relname: string }>(await (await getDb()).execute(sql`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)); return [r.length === 0, r.length ? `off on: ${r.map((x) => x.relname).join(", ")}` : "on everywhere"]; });
  await run("Database", "No public access rules", async () => { const r = rowsOf<{ tablename: string }>(await (await getDb()).execute(sql`select tablename from pg_policies where schemaname = 'public'`)); return [r.length === 0, r.length ? `policies on: ${r.map((x) => x.tablename).join(", ")}` : "none, so only the server can read"]; });
  await run("Database", "Demo rows", async () => { const n = await countDemoRows(); return [mock ? true : n === 0, mock ? `${n} demo rows, clearly labelled` : n ? `${n} demo rows: run npm run reset-demo` : "none"]; });

  await run("Broker", "Account", async () => { const a = await getBroker().getAccount(); return [a.status === "ACTIVE" && !a.tradingBlocked, `${a.status}, $${a.equity.toLocaleString("en-US")}, cash $${a.cash.toLocaleString("en-US")}`]; });
  await run("Broker", "Shorting off, no borrowing", async () => { const c = await getBroker().enforceLongOnly(); return [c.noShorting && Number(c.maxMarginMultiplier) === 1, `shorting ${c.noShorting ? "off" : "ON"}, ${c.maxMarginMultiplier}x`]; });
  await run("Broker", "Trading days in the pilot", async () => { const s = inWindow(await getSessions(), e.PILOT_START, e.PILOT_END); return [s.length > 0, `${s.length}: ${s.map((x) => x.date.slice(5)).join(", ")}`]; });
  await run("Broker", "Market prices", async () => { const s = (await getBroker().getSnaps(["SPY"])).get("SPY"); return [!!s?.last, s?.last ? `SPY ${s.last}` : "no price"]; });

  const a = ai(e);
  if (!mock || a.key) for (const m of [...new Set([a.triage, a.decide])]) await run(a.name, m, async () => {
    if (a.provider === "anthropic") { const r = await new Anthropic({ apiKey: a.key, timeout: 15_000 }).models.retrieve(m); return [true, `${r.display_name} is available`]; }
    const r = await askGemini({ model: m, prompt: "Reply with the word OK.", effort: "low", maxTokens: 500, timeoutMs: 30_000 });
    return [r.status === "completed", r.status === "completed" ? "key works, model answers" : `answered, but status ${r.status}`];
  });
  else put(a.name, "Models", true, "scripted answers in mock mode");
  if (!mock) await run("Email", "AgentMail inbox", async () => { const r = await new AgentMailClient({ apiKey: e.AGENTMAIL_API_KEY! }).inboxes.get(e.AGENTMAIL_INBOX_ID!); return [true, `${r.inboxId} answers`]; });
  else put("Email", "AgentMail inbox", true, "mock outbox");
  put("Email", "Rule changes accepted from", true, e.CONTROL_SENDER);
  const test = testSender();
  if (test) put("Email", "Test address, for now", true, `on until ${test.until.toISOString()}`);
  put("Email", "Reports go to", true, e.REPORT_TO);

  await Promise.all(newsSources().map((s) => run("News", sourceDef(s.key).name, async () => { const r = await s.fetchSince(addMin(now(), -24 * 60), { watch: ["AAPL"] }); return [r.items.length ? true : null, `${r.items.length} items in the last day`]; }, true)));
  if (!mock) await run("News", "Exchange rate (Frankfurter)", async () => { await getJson(FX_URL); return [true, "answers"]; }, true);

  await run("Scheduler", "Last check", async () => { const t = await kvGet<{ at: string; source: string }>("last_tick"); if (!t) return [mock ? null : false, "no check has run yet"]; const min = (+now() - +new Date(t.at)) / 60_000; return [min <= 10 ? true : mock ? null : false, `${min.toFixed(0)} minutes ago, from ${t.source}`]; });
  if (!mock) {
    await run("Scheduler", "Supabase cron jobs", async () => { const r = rowsOf<{ jobname: string; active: boolean }>(await (await getDb()).execute(sql`select jobname, active from cron.job where jobname like 'anchorline-%'`)); const on = r.filter((x) => x.active).map((x) => x.jobname); return [["anchorline-tick", "anchorline-tick-fast", "anchorline-cleanup"].every((j) => on.includes(j)), on.join(", ") || "none: run supabase/cron.sql"]; });
    await run("Scheduler", "Recent cron runs", async () => { const r = rowsOf<{ jobname: string; status: string; start_time: string }>(await (await getDb()).execute(sql`select distinct on (j.jobname) j.jobname, d.status, d.start_time::text from cron.job j join cron.job_run_details d on d.jobid = j.jobid where j.jobname like 'anchorline-%' order by j.jobname, d.start_time desc`)); return [r.length > 0 && r.every((x) => x.status === "succeeded" || x.status === "running"), r.map((x) => `${x.jobname} ${x.status}`).join(", ") || "no runs yet; wait five minutes"]; });
    await run("Scheduler", "Answers to cron calls", async () => { const r = rowsOf<{ status_code: number | null; n: number }>(await (await getDb()).execute(sql`select status_code, count(*)::int as n from net._http_response where created > now() - interval '30 minutes' group by 1`)); const good = r.filter((x) => x.status_code === 200 || x.status_code === 207).reduce((a, x) => a + x.n, 0); return [good > 0, r.length ? r.map((x) => `${x.status_code ?? "timeout"}: ${x.n}`).join(", ") : "none in 30 minutes"]; }, true);
  }
  return out;
}
