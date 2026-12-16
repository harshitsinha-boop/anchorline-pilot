import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import { env, redactSecrets } from "../config/env";
import { assertStartup } from "../config/invariants";
import { SCHEDULE } from "../config/rules";
import { countDemoRows, getDb, kvGet, kvSet, rowsOf } from "../db";
import { emails, jobRuns } from "../db/schema";
import { sendFinal } from "../email/final";
import { pollInbox, releaseStuckEmails } from "../email/inbound";
import { sendReport } from "../email/report";
import { refreshFx } from "../fx";
import { ensureAllSources } from "../learning/trust";
import { getRules } from "../rules";
import { now } from "../time/clock";
import { addDays, addMin, etDate, etToUtc } from "../time/et";
import type { Session } from "../time/sessions";
import { anandPick, anandSettle } from "./anand";
import { runAudit } from "./audit";
import { rollCosts } from "./costs";
import { executePlanned } from "./execute";
import { ingest, triageNew } from "./ingest";
import { learnFromTrades, scoreShadows } from "./learn";
import { exitsDue, monitor } from "./monitor";
import { saveMarketChart, saveTape } from "./market";
import { plan } from "./plan";
import { liveTrades } from "./portfolio";
import { recheckLinks, unknownPositions, verifyTrades } from "./reconcile";
import { closeSnapshot, ensureBaseline, ensureFamilies, getBaseline } from "./snapshots";

export interface Ctx { t: Date; date: string; minute: string; session: Session | null; pilotDay: boolean; inPilot: boolean; lastPilotDay: boolean; hasLive: boolean; reportAt: Date; planAt: Date; deadline: number; done: (job: string, key?: string) => Promise<boolean> }
type Result = string | { detail: string; again: boolean };
export interface Job { name: string; label: string; when: string; due: (c: Ctx) => Promise<string | null> | string | null; run: (c: Ctx) => Promise<Result> }
const at = (c: Ctx, hhmm: string) => etToUtc(c.date, hhmm);
const between = (t: Date, a: Date, b: Date) => t >= a && t < b;

/** In running order: protect what is held, place what was decided, then look for more. */
export const JOBS: Job[] = [
  { name: "startup", label: "Safety settings and go-live baseline", when: "First check of each day", due: (c) => c.date,
    run: async (c) => { const cfg = await getBroker().enforceLongOnly(); await kvSet("long_only_confirmed", c.date); await ensureFamilies(); await ensureAllSources(); await getRules(); await refreshFx().catch((e) => console.error("[fx]", e)); return `shorting off, margin ${cfg.maxMarginMultiplier}x`; } },
  { name: "baseline", label: "Record starting balance", when: "Once, at go-live", due: async (c) => (c.inPilot && !(await getBaseline()) ? "once" : null), run: () => ensureBaseline() },
  { name: "inbox", label: "Read and answer email", when: "Every check, every day", due: (c) => c.minute, run: async (c) => { await releaseStuckEmails(); return pollInbox(c.deadline); } },
  { name: "exits", label: "Sell what is due", when: "From 20 minutes before the close (3:40 PM ET)", due: (c) => (c.session && (c.pilotDay || c.hasLive) && between(c.t, addMin(c.session.close, -SCHEDULE.exitsBeforeClose), c.session.close) ? c.minute : null), run: () => exitsDue() },
  { name: "execute", label: "Place the approved trades", when: "9:40 AM ET", due: async (c) => (c.pilotDay && between(c.t, at(c, SCHEDULE.execute), at(c, SCHEDULE.executeUntil)) && (await c.done("plan")) ? c.date : null), run: (c) => executePlanned(c.deadline) },
  { name: "monitor", label: "Watch positions, rules and new stories", when: "Every check while the market is open", due: (c) => (c.session && (c.pilotDay || c.hasLive) && between(c.t, c.session.open, c.session.close) ? c.minute : null), run: (c) => monitor(c.deadline) },
  { name: "ingest", label: "Collect news and filings", when: "4:00 AM to 8:00 PM ET, every check", due: (c) => (c.session && c.date >= addDays(env().PILOT_START, -1) && c.date <= env().PILOT_END && between(c.t, at(c, SCHEDULE.ingestStart), at(c, SCHEDULE.ingestEnd)) ? c.minute : null), run: () => ingest() },
  { name: "triage", label: "Rate each story", when: "After each collection", due: (c) => (c.session && c.date >= addDays(env().PILOT_START, -1) && c.date <= env().PILOT_END && between(c.t, at(c, SCHEDULE.ingestStart), at(c, SCHEDULE.ingestEnd)) ? c.minute : null), run: () => triageNew() },
  { name: "plan", label: "Choose today's trades", when: "8:30 AM ET", due: (c) => (c.pilotDay && between(c.t, c.planAt, at(c, SCHEDULE.planUntil)) ? c.date : null), run: () => plan() },
  // The report waits for the plan, but not for long: a late or failed plan must never stop the email.
  { name: "report", label: "Send the pre-open report", when: "8:45 AM ET (7:15 PM in India)", due: async (c) => (c.pilotDay && between(c.t, c.reportAt, at(c, SCHEDULE.reportUntil)) && ((await c.done("plan")) || c.t >= addMin(c.reportAt, 10)) ? c.date : null),
    run: async (c) => { const [had] = await (await getDb()).select({ id: emails.id }).from(emails).where(and(eq(emails.kind, "report"), sql`${emails.receivedAt} >= ${etToUtc(c.date, "00:00").toISOString()}::timestamptz`)).limit(1); return had ? "already sent today" : sendReport(); } },
  { name: "anand_pick", label: "Anand mode: pick the hottest story (simulated)", when: "9:30 AM ET", due: (c) => (c.pilotDay && between(c.t, at(c, SCHEDULE.anandPick), at(c, "15:30")) ? c.date : null), run: () => anandPick() },
  { name: "reconcile", label: "Match every record with the broker", when: "15 minutes after the close (4:15 PM ET)", due: (c) => (c.session && (c.pilotDay || c.hasLive) && c.t >= addMin(c.session.close, SCHEDULE.reconcileAfterClose) ? c.date : null),
    run: async () => { const v = await verifyTrades(true); const odd = await unknownPositions(); const an = await anandSettle(); await closeSnapshot(); const dead = await recheckLinks(); return `${v.checked} trades checked, ${v.mismatched} do not match; ${odd.length} unexplained positions; ${dead} dead links; ${an}`; } },
  { name: "learn", label: "Update source trust and write lessons", when: "45 minutes after the close (4:45 PM ET)", due: async (c) => (c.session && c.pilotDay && c.t >= addMin(c.session.close, SCHEDULE.learnAfterClose) && (await c.done("reconcile")) ? c.date : null), run: (c) => learnFromTrades(c.deadline) },
  { name: "shadow", label: "Score every story, traded or not", when: "4:45 PM ET", due: (c) => (c.session && c.pilotDay && c.t >= addMin(c.session.close, SCHEDULE.learnAfterClose) ? c.date : null), run: () => scoreShadows() },
  { name: "owner_summary", label: "Write Mr Anand's three lines", when: "After learning", due: async (c) => (c.session && c.pilotDay && (await c.done("learn")) ? c.date : null), run: async () => (await import("./owner")).writeOwnerSummary() },
  { name: "final_report", label: "Send the final report", when: "One hour after the last close (5:00 PM ET)", due: async (c) => (c.date >= env().PILOT_END && (await getBaseline()) && (c.date > env().PILOT_END || (c.session !== null && c.t >= addMin(c.session.close, SCHEDULE.finalAfterClose))) && ((await c.done("learn", env().PILOT_END)) || c.date > env().PILOT_END || (c.session !== null && c.t >= addMin(c.session.close, 90))) ? "once" : null), run: () => sendFinal() },
  { name: "audit", label: "Check the rules against the broker", when: "Every check in market hours, hourly otherwise", due: async (c) => (c.inPilot && (await getBaseline()) ? (c.session && between(c.t, c.session.open, addMin(c.session.close, 20)) ? c.minute : c.t.toISOString().slice(0, 13)) : null), run: async () => { const v = await verifyTrades(); const a = await runAudit(); await kvSet("reconciled_at", now().toISOString()); return `${a.checks.filter((x) => x.ok).length} of ${a.checks.length} rules hold, ${a.breaches.length} breaches ever; ${v.checked} trades compared`; } },
  { name: "market", label: "Save the market graph", when: "Each morning and after the close", due: (c) => (c.session && c.t >= addMin(c.session.close, SCHEDULE.reconcileAfterClose) ? `${c.date}-close` : c.date), run: () => saveMarketChart() },
  { name: "tape", label: "Refresh the market strip", when: "Every check on trading days", due: (c) => (c.session ? c.minute : null), run: () => saveTape() },
  { name: "costs", label: "Add up the running cost", when: "Every check", due: (c) => c.minute, run: async (c) => { await rollCosts(); if (c.t < etToUtc(c.date, "01:00")) await rollCosts(addDays(c.date, -1)); return "updated"; } },
  { name: "heartbeat", label: "Signal that the system is alive", when: "Every check", due: (c) => c.minute, run: async () => { const u = env().HEALTHCHECKS_PING_URL; if (u) await fetch(u, { signal: AbortSignal.timeout(5000) }).catch(() => null); await prune(); return "alive"; } },
];
/** Per-check rows pile up fast; three days are plenty for /status. */
async function prune(): Promise<void> { await (await getDb()).delete(jobRuns).where(and(inArray(jobRuns.jobName, ["inbox", "ingest", "triage", "monitor", "audit", "tape", "costs", "heartbeat"]), eq(jobRuns.status, "ok"), lt(jobRuns.startedAt, addMin(now(), -3 * 1440)))); }

const RETRY = { quick: 3, thenEveryMin: 10 } as const;
/** Unique (job, key) makes a repeated tick harmless. Failures retry three times at once, then every ten minutes while the job is due; a crashed run is picked up after five minutes. */
export async function runJob(j: Job, key: string, c: Ctx): Promise<{ ran: boolean; status?: string; detail?: string }> {
  const db = await getDb();
  const [fresh] = await db.insert(jobRuns).values({ jobName: j.name, runKey: key, startedAt: now(), status: "running" }).onConflictDoNothing().returning();
  let row = fresh;
  if (!row) {
    const [old] = await db.select().from(jobRuns).where(and(eq(jobRuns.jobName, j.name), eq(jobRuns.runKey, key)));
    if (!old || old.status === "ok") return { ran: false };
    const stale = old.status === "running" && +now() - +old.startedAt > 5 * 60_000;
    // The spacing lets an outage pass without losing the day's report, and keeps a broken job from running on every check.
    const rested = old.attempts < RETRY.quick || +now() - +(old.finishedAt ?? old.startedAt) >= RETRY.thenEveryMin * 60_000;
    if (!(old.status === "continue" || ((old.status === "failed" || stale) && rested))) return { ran: false };
    [row] = await db.update(jobRuns).set({ status: "running", startedAt: now(), finishedAt: null, attempts: old.status === "continue" ? old.attempts : old.attempts + 1 }).where(and(eq(jobRuns.id, old.id), eq(jobRuns.status, old.status), eq(jobRuns.attempts, old.attempts))).returning();
    if (!row) return { ran: false };
  }
  try {
    const r = await j.run(c);
    const o = typeof r === "string" ? { detail: r, again: false } : r;
    const status = o.again ? "continue" : "ok";
    await db.update(jobRuns).set({ status, finishedAt: now(), detail: redactSecrets(o.detail).slice(0, 1000), error: null }).where(eq(jobRuns.id, row.id));
    return { ran: true, status, detail: o.detail };
  } catch (e) {
    const msg = redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 1000);
    console.error(`[job ${j.name}]`, msg);
    await db.update(jobRuns).set({ status: "failed", finishedAt: now(), error: msg }).where(eq(jobRuns.id, row.id));
    return { ran: true, status: "failed", detail: msg };
  }
}
export async function makeCtx(budgetMs: number = SCHEDULE.tickBudgetMs): Promise<Ctx> {
  const t = now(), e = env(), date = etDate(t);
  const sessions = await getSessions();
  const session = sessions.find((s) => s.date === date) ?? null;
  const pilotDay = !!session && date >= e.PILOT_START && date <= e.PILOT_END;
  const { rules } = await getRules();
  const reportAt = etToUtc(date, rules.report_time_et);
  const planAt = new Date(Math.min(+etToUtc(date, SCHEDULE.plan), +addMin(reportAt, -15)));
  const done = async (job: string, key = date) => { const [r] = await (await getDb()).select({ s: jobRuns.status }).from(jobRuns).where(and(eq(jobRuns.jobName, job), eq(jobRuns.runKey, key))).orderBy(desc(jobRuns.id)).limit(1); return r?.s === "ok"; };
  return { t, date, minute: t.toISOString().slice(0, 16), session, pilotDay, inPilot: date >= e.PILOT_START, lastPilotDay: date === e.PILOT_END, hasLive: (await liveTrades()).length > 0, reportAt, planAt, deadline: Date.now() + budgetMs, done };
}
/**
 * One tick at a time. An advisory lock guards a short lease row: a session lock would not survive Supabase's
 * transaction pooler, and holding a transaction open for a whole tick would block everything else.
 */
export async function acquireLease(holder: string, seconds = 290): Promise<boolean> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const got = rowsOf<{ ok: boolean }>(await tx.execute(sql`select pg_try_advisory_xact_lock(727001) as ok`))[0]?.ok;
    if (!got) return false;
    const cur = rowsOf<{ value: { until: number } | null }>(await tx.execute(sql`select value from kv where key = 'tick_lease'`))[0]?.value;
    if (cur && cur.until > Date.now()) return false;
    const v = JSON.stringify({ holder, until: Date.now() + seconds * 1000 });
    await tx.execute(sql`insert into kv (key, value, created_at, updated_at, is_demo) values ('tick_lease', ${v}::jsonb, now(), now(), ${env().MOCK_MODE}) on conflict (key) do update set value = excluded.value, updated_at = now()`);
    return true;
  });
}
export async function releaseLease(holder: string): Promise<void> { const c = await kvGet<{ holder: string }>("tick_lease"); if (c?.holder === holder) await kvSet("tick_lease", { holder, until: 0 }); }

let demoChecked = false;
export interface TickResult { ok: boolean; skipped?: string; at: string; ran: { job: string; status: string; detail: string }[] }
export async function tick(o: { source?: string; budgetMs?: number } = {}): Promise<TickResult> {
  assertStartup();
  if (!env().MOCK_MODE && !demoChecked) { if ((await countDemoRows()) > 0) throw new Error("refusing to run: the database still holds demo rows. Run `npm run reset-demo` first"); demoChecked = true; }
  const holder = randomUUID();
  if (!(await acquireLease(holder))) return { ok: true, skipped: "another tick is running", at: now().toISOString(), ran: [] };
  const ran: TickResult["ran"] = [];
  try {
    await kvSet("last_tick", { at: now().toISOString(), source: o.source ?? "manual" });
    const c = await makeCtx(o.budgetMs);
    for (const j of JOBS) {
      if (Date.now() > c.deadline) { ran.push({ job: j.name, status: "postponed", detail: "out of time; the next tick carries on" }); break; }
      let key: string | null = null;
      try { key = await j.due(c); } catch (e) { ran.push({ job: j.name, status: "failed", detail: e instanceof Error ? e.message : String(e) }); continue; }
      if (!key) continue;
      const r = await runJob(j, key, c);
      if (r.ran) ran.push({ job: j.name, status: r.status!, detail: r.detail ?? "" });
    }
    return { ok: ran.every((r) => r.status !== "failed"), at: c.t.toISOString(), ran };
  } finally { await releaseLease(holder); }
}
