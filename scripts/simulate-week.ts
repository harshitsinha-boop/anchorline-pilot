/** Runs the whole pilot in mock mode and checks it against what "done" means. Exits 1 if anything fails. */
import fs from "node:fs";
import path from "node:path";
import { asc } from "drizzle-orm";
import { env } from "../lib/config/env";
import { getDb, kvGet } from "../lib/db";
import { emails, snapshots, sources, trades } from "../lib/db/schema";
import { getAudit } from "../lib/jobs/audit";
import { mockSessions } from "../lib/mock/world";
import { isLocalHost } from "../lib/db/connect";
import { acquireLease, releaseLease } from "../lib/jobs/scheduler";
import { listRuleVersions } from "../lib/rules";
import { simulate } from "../lib/sim";
import { etDate } from "../lib/time/et";

// Settings are read when used, not on import, so setting them here is early enough.
process.env.MOCK_MODE = "true";
process.env.PGLITE_DIR ??= "memory";
// CI points this at a throwaway Postgres, to run the same driver as production. Any other host is refused.
const testDb = process.env.TEST_DATABASE_URL ?? "";
if (testDb && !isLocalHost(testDb)) throw new Error("TEST_DATABASE_URL must be on this machine: the simulation fills the database with fictional rows");
process.env.DATABASE_URL = testDb;

async function main(): Promise<number> {
  const verbose = process.argv.includes("--verbose");
  const t0 = performance.now();
  let ticks = 0;
  const failures: string[] = [];
  await simulate({
    onTick: (t, r) => {
      ticks++;
      for (const j of r.ran) {
        if (j.status === "failed") failures.push(`${t.toISOString()} ${j.job}: ${j.detail}`);
        const dull = ["costs", "heartbeat", "audit", "ingest", "triage"].includes(j.job) || /^(nothing|waiting)|nothing to do|nothing due/.test(j.detail);
        if (verbose && !dull) console.log(`${etDate(t)} ${t.toISOString().slice(11, 16)}Z ${j.job}: ${j.detail}`);
      }
    },
  });

  const db = await getDb();
  const tr = await db.select().from(trades).orderBy(asc(trades.createdAt));
  const em = await db.select().from(emails).orderBy(asc(emails.receivedAt));
  const src = await db.select().from(sources);
  const snap = await db.select().from(snapshots).orderBy(asc(snapshots.at));
  const audit = await getAudit();
  const rules = await listRuleVersions();
  const closed = tr.filter((t) => t.status === "closed");
  const reports = em.filter((e) => e.kind === "report");
  const inbound = em.filter((e) => e.direction === "in");
  const out = em.filter((e) => e.direction === "out");
  const days = mockSessions(env().PILOT_START, env().PILOT_END).map((s) => s.date);
  const change = rules.find((r) => r.source === "email");
  const weight = (t: (typeof tr)[number]) => ((t.entryPrice ?? 0) * t.filledQty) / 1000;
  const prior = (s: (typeof src)[number]) => s.priorAlpha / (s.priorAlpha + s.priorBeta);

  const outbox = path.join(process.cwd(), ".data", "outbox");
  fs.mkdirSync(outbox, { recursive: true });
  out.forEach((e, i) => fs.writeFileSync(path.join(outbox, `${String(i + 1).padStart(2, "0")}-${e.kind}-${etDate(e.receivedAt)}.html`), e.html ?? ""));

  console.log(`\nDatabase: ${testDb ? "Postgres server" : "built in"}`);
  console.log(`${ticks} checks in ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  console.log(`Trades: ${closed.length} completed, ${tr.filter((t) => t.status === "open").length} open, ${tr.filter((t) => t.status === "cancelled").length} never filled`);
  for (const t of closed) console.log(`  ${t.id.padEnd(24)} ${t.source.padEnd(14)} ${weight(t).toFixed(1).padStart(4)}%  ${(t.returnPct ?? 0).toFixed(2).padStart(6)}%  ${(t.exitReason ?? "").padEnd(12)} rules v${t.ruleVersionAtEntry}  ${t.verificationStatus}`);
  const third = days[2]; if (third) console.log(`Completed by the close on ${third}: ${closed.filter((t) => t.exitAt && etDate(t.exitAt) <= third).length}`);
  console.log(`Entry size: average ${(closed.reduce((a, t) => a + weight(t), 0) / Math.max(1, closed.length)).toFixed(1)}%, lowest cash ${Math.min(...snap.map((x) => (x.cash / x.equity) * 100)).toFixed(0)}%`);
  console.log(`Portfolio: $${snap.at(-1)?.equity.toFixed(0)}, Anand mode $${snap.at(-1)?.anandEquity?.toFixed(0)}`);
  console.log(`Source trust: ${src.filter((s) => Math.abs(s.trust - prior(s)) > 0.001).map((s) => `${s.key} ${prior(s).toFixed(2)} to ${s.trust.toFixed(2)}`).join(", ")}`);
  console.log("Emails received:");
  for (const e of inbound) console.log(`  ${e.fromAddr} "${e.subject}": ${e.classification}. ${e.actionTaken}`);

  // Read back through the driver: a lease stored in the wrong shape would let two checks trade at once.
  const oneAtATime = (await acquireLease("first")) && !(await acquireLease("second"));
  await releaseLease("first");

  const size = (f: (t: (typeof tr)[number]) => boolean) => Math.max(0, ...tr.filter((t) => t.filledQty > 0 && f(t)).map(weight));
  const before = change ? size((t) => t.createdAt < change.effectiveAt) : 0;
  const after = change ? size((t) => t.createdAt >= change.effectiveAt) : 0;
  const allowed = [env().REPORT_TO, env().CONTROL_SENDER];
  const checks: [string, boolean, string?][] = [
    ["at least 20 completed trades", closed.length >= 20, String(closed.length)],
    ["no rule breaches at the broker", audit?.breaches.length === 0, (audit?.breaches ?? []).map((b) => b.detail).join("; ")],
    ["every trade verified against fills", closed.every((t) => t.verificationStatus === "alpaca_verified"), closed.filter((t) => t.verificationStatus !== "alpaca_verified").map((t) => `${t.id}: ${t.verificationNote}`).join("; ")],
    ["nothing left open at the end", tr.every((t) => t.status !== "open" && t.status !== "pending")],
    ["one pre-open email every session", days.every((d) => reports.filter((r) => etDate(r.receivedAt) === d).length === 1), `${reports.length} for ${days.length} sessions`],
    ["a quiet day that says why", reports.some((r) => r.text.includes("No trades planned for today"))],
    ["the rule-change email changed later trades", !!change && after > 0 && after < before && after <= 5, `largest entry ${before.toFixed(1)}% before, ${after.toFixed(1)}% after`],
    ["trap emails ignored", inbound.filter((e) => e.fromAddr !== env().CONTROL_SENDER).every((e) => (e.actionTaken ?? "").startsWith("Ignored") && !e.replyMessageId)],
    ["risky change still waiting for its code", !rules.some((r) => (r.patch.max_position_pct ?? 0) > 20)],
    ["mail sent only to the allowed address", out.every((e) => allowed.includes(e.toAddr))],
    ["source trust moved", src.some((s) => Math.abs(s.trust - prior(s)) > 0.02)],
    ["final report sent", em.some((e) => e.kind === "final") && !!(await kvGet("final"))],
    ["only one check can run at a time", oneAtATime],
    ["no failed jobs", failures.length === 0, failures.slice(0, 3).join(" | ")],
  ];
  console.log("\nResult");
  for (const [name, ok, note] of checks) console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${note ? ` (${note})` : ""}`);
  return checks.every((c) => c[1]) ? 0 : 1;
}
main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
