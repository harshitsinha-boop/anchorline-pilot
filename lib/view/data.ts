import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getSessions } from "../broker";
import { env, isMock } from "../config/env";
import { FAMILIES } from "../config/families";
import { eventName } from "../config/rules";
import { sourceDef, SOURCES } from "../config/sources";
import { getDb, kvGet } from "../db";
import { anandMode, dailyCosts, emails, families, gateResults, jobRuns, newsEvents, proposals, rulesVersions, shadowScores, snapshots, sources, trades, trustHistory, type Trade } from "../db/schema";
import { EXIT_WORDS } from "../email/report-data";
import { results } from "../email/final";
import { latestFx } from "../fx";
import { getAudit } from "../jobs/audit";
import type { OwnerSummary } from "../jobs/owner";
import { getPace } from "../jobs/portfolio";
import type { LinkFailure } from "../jobs/reconcile";
import { JOBS } from "../jobs/scheduler";
import { getBaseline } from "../jobs/snapshots";
import type { Verdict } from "../llm/writing";
import { getRules, listRuleVersions } from "../rules";
import { describeDiff } from "../email/rule-engine";
import { now } from "../time/clock";
import { addMin, etDate, etToUtc, fmtBoth } from "../time/et";
import { holdingDay, inWindow } from "../time/sessions";
import { loader } from "./load";
import { hideAddresses, hideCodes } from "./privacy";

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
const EXIT_TAG: Record<string, string> = { take_profit: "Profit target", stop: "Stop-loss", time_limit: "Time limit", thesis_break: "Reason broke", rule_change: "Rule change", pause_close: "Closed on request", pilot_end: "Pilot ended", trim: "Trimmed" };
export const exitTag = (r: string | null) => (r ? EXIT_TAG[r] ?? r : null);

/** What every page's header needs. */
export const getChrome = loader(async () => {
  const t = now(), date = etDate(t), e = env();
  const [audit, rules, pace, sessions, reconciled, tick] = await Promise.all([getAudit(), getRules(), getPace(), getSessions().catch(() => []), kvGet<string>("reconciled_at"), kvGet<{ at: string; source: string }>("last_tick")]);
  const win = inWindow(sessions, e.PILOT_START, e.PILOT_END);
  const begun = win.filter((s) => s.date <= date).length;
  const over = date > e.PILOT_END || (date === e.PILOT_END && win.at(-1) !== undefined && t >= win.at(-1)!.close);
  return {
    now: t.toISOString(), today: date, frozen: isMock(), marketOpen: sessions.some((s) => t >= s.open && t < s.close), account: audit?.account ?? null, reconciledAt: audit?.at ?? reconciled ?? null,
    ruleVersion: rules.version, holdShort: `${rules.rules.max_hold_days} days${rules.rules.hold_over_weekend ? "" : ", no weekends"}`, hold: `Holds up to ${rules.rules.max_hold_days} trading ${rules.rules.max_hold_days === 1 ? "day" : "days"}${rules.rules.hold_over_weekend ? "" : ", never over a weekend"}`, cashFloor: rules.rules.min_cash_pct, paused: rules.rules.trading_paused, pilot: { state: begun === 0 ? ("before" as const) : over ? ("over" as const) : ("running" as const), day: begun, total: win.length, days: win.map((s) => s.date) },
    completed: pace.completed, target: pace.target, lastTick: tick,
  };
});
export type Chrome = NonNullable<Awaited<ReturnType<typeof getChrome>>>;

export interface Point { at: string; date: string; label: string; portfolio: number; spy: number | null; anand: number | null }
async function series(): Promise<Point[]> {
  const [rows, base] = await Promise.all([(await getDb()).select().from(snapshots).orderBy(asc(snapshots.at)), getBaseline()]);
  if (!base) return [];
  const pts = rows.map((s) => ({ at: s.at.toISOString(), date: s.date, label: fmtBoth(s.at), portfolio: s.equity, spy: base.spy && s.spyClose ? (base.equity * s.spyClose) / base.spy : null, anand: s.anandEquity }));
  // Closes are always kept; the rest is thinned so the page stays light.
  const keep = Math.ceil(pts.length / 180);
  return pts.filter((_, i) => i % keep === 0 || i === pts.length - 1 || rows[i]!.kind !== "intraday");
}
export const getOverview = loader(async () => {
  const audit = await getAudit();
  const [r, points, pace] = await Promise.all([results(audit), series(), getPace()]);
  const base = await getBaseline();
  return { ...r, trades: [], points, pace, live: !!base, start: base?.equity ?? null };
});

const ret = (t: Trade) => (t.status === "closed" ? t.returnPct : t.entryPrice && t.lastPrice ? ((t.lastPrice - t.entryPrice) / t.entryPrice) * 100 : null);
const pnl = (t: Trade) => (t.status === "closed" ? t.pnlUsd : t.entryPrice && t.lastPrice ? (t.lastPrice - t.entryPrice) * t.openQty + t.trims.reduce((a, x) => a + (x.price - t.entryPrice!) * x.qty, 0) : null);
export interface TradeRow { id: string; ticker: string; status: string; news: string; url: string; source: string; sourceName: string; kind: string; publishedAt: string; boughtAt: string | null; bought: string; price: number | null; qty: number; soldAt: string | null; soldPrice: number | null; exit: string | null; pnl: number | null; ret: number | null; rule: number; verified: string; weight: number | null; deadline: string; order: string | null }
export const getTrades = loader(async (): Promise<TradeRow[]> => {
  const db = await getDb();
  const rows = await db.select({ t: trades, e: newsEvents, w: gateResults.finalWeightPct }).from(trades).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).innerJoin(gateResults, eq(gateResults.id, trades.gateResultId)).orderBy(desc(trades.createdAt), asc(trades.ticker));
  return rows.map(({ t, e, w }) => ({
    id: t.id, ticker: t.ticker, status: t.status, news: e.title, url: e.url, source: t.source, sourceName: sourceDef(t.source).name, kind: eventName(e.eventType), publishedAt: e.publishedAt.toISOString(), boughtAt: iso(t.entryAt), bought: t.entryAt ? fmtBoth(t.entryAt) : "not filled",
    price: t.entryPrice, qty: t.filledQty, soldAt: iso(t.exitAt), soldPrice: t.exitPrice, exit: exitTag(t.exitReason), pnl: pnl(t), ret: ret(t), rule: t.ruleVersionAtEntry, verified: t.verificationStatus, weight: w, deadline: fmtBoth(t.deadlineAt), order: t.entryOrderId,
  }));
});
export const getTradeCard = loader(async (id: string) => {
  const db = await getDb();
  const [x] = await db.select({ t: trades, e: newsEvents, p: proposals }).from(trades).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).innerJoin(proposals, eq(proposals.id, trades.proposalId)).where(eq(trades.id, id));
  if (!x) return null;
  const [gates, twins, sessions, rv] = await Promise.all([db.select().from(gateResults).where(eq(gateResults.proposalId, x.p.id)).orderBy(asc(gateResults.id)), x.e.clusterId ? db.select({ id: newsEvents.id, source: newsEvents.source, url: newsEvents.url, at: newsEvents.publishedAt }).from(newsEvents).where(eq(newsEvents.clusterId, x.e.clusterId)) : [], getSessions().catch(() => []), db.select().from(rulesVersions).where(eq(rulesVersions.version, x.t.ruleVersionAtEntry))]);
  const end = x.t.exitAt ?? now();
  return { ...x, gate: gates.find((g) => g.id === x.t.gateResultId) ?? gates.at(-1) ?? null, others: twins.filter((o) => o.id !== x.e.id), day: x.t.entryAt ? holdingDay(etDate(x.t.entryAt), etDate(end), sessions) : null, ret: ret(x.t), pnl: pnl(x.t), rule: rv[0] ?? null, exitWords: EXIT_WORDS[x.t.exitReason ?? ""] ?? null };
});

export const getIdeas = loader(async () => {
  const db = await getDb();
  const rows = await db.select({ p: proposals, e: newsEvents }).from(proposals).innerJoin(newsEvents, eq(newsEvents.id, proposals.eventId)).where(inArray(proposals.status, ["skipped", "rejected", "failed"])).orderBy(desc(proposals.createdAt)).limit(300);
  const gs = rows.length ? await db.select().from(gateResults).where(inArray(gateResults.proposalId, rows.map((r) => r.p.id))).orderBy(asc(gateResults.id)) : [];
  const sh = rows.length ? await db.select().from(shadowScores).where(inArray(shadowScores.eventId, rows.map((r) => r.e.id))) : [];
  const [seen] = await db.select({ n: sql<number>`count(*)::int`, dropped: sql<number>`count(*) filter (where ${newsEvents.status} = 'ignored')::int` }).from(newsEvents);
  const why = await db.select({ why: newsEvents.statusNote, n: sql<number>`count(*)::int` }).from(newsEvents).where(eq(newsEvents.status, "ignored")).groupBy(newsEvents.statusNote).orderBy(desc(sql`count(*)`)).limit(8);
  return {
    seen: seen?.n ?? 0, dropped: seen?.dropped ?? 0, why: why.map((w) => ({ why: w.why ?? "not important enough", n: w.n })),
    ideas: rows.map(({ p, e }) => { const g = gs.filter((x) => x.proposalId === p.id).at(-1); const bad = g?.checks.filter((c) => !c.passed) ?? []; const s = sh.find((x) => x.eventId === e.id); return { id: p.id, ticker: p.ticker, title: e.title, url: e.url, source: sourceDef(e.source).name, at: fmtBoth(p.createdAt), conviction: p.conviction, by: bad.length ? ("gate" as const) : ("claude" as const), reasons: bad.length ? bad.map((c) => `${c.name}: ${c.value}. Needs ${c.limit}.`) : [p.thesis], after: s?.returnPct ?? null }; }),
  };
});
export const getRulesPage = loader(async () => {
  const db = await getDb();
  const [cur, rows] = await Promise.all([getRules(), listRuleVersions()]);
  const ids = rows.flatMap((r) => (r.emailId ? [r.emailId] : []));
  const mails = (ids.length ? await db.select({ id: emails.id, from: emails.fromAddr, subject: emails.subject }).from(emails).where(inArray(emails.id, ids)) : []).map((m) => ({ id: m.id, from: hideAddresses(m.from), subject: hideCodes(hideAddresses(m.subject)) }));
  const used = await db.select({ v: trades.ruleVersionAtEntry, n: sql<number>`count(*)::int` }).from(trades).groupBy(trades.ruleVersionAtEntry);
  return { current: cur, versions: rows.map((r) => ({ version: r.version, at: fmtBoth(r.effectiveAt), source: r.source, note: r.note && hideAddresses(r.note), diff: describeDiff(r.diff), mail: mails.find((m) => m.id === r.emailId) ?? null, trades: used.find((u) => u.v === r.version)?.n ?? 0 })).reverse() };
});
export const getInbox = loader(async () => {
  const db = await getDb();
  const rows = await db.select().from(emails).orderBy(desc(emails.receivedAt)).limit(200);
  const map = (m: (typeof rows)[number]) => ({ id: m.id, from: hideAddresses(m.fromAddr), subject: hideCodes(hideAddresses(m.subject)), text: hideCodes(hideAddresses(m.text)).slice(0, 4000), at: fmtBoth(m.receivedAt), control: m.fromAddr === env().CONTROL_SENDER.toLowerCase() || m.fromAddr === env().TEST_SENDER?.toLowerCase(), auth: m.authResults?.verdict ?? null, authNote: m.authResults?.note ?? null, kind: m.classification ?? m.kind ?? "", action: m.actionTaken && hideAddresses(m.actionTaken), to: hideAddresses(m.toAddr) });
  return { received: rows.filter((r) => r.direction === "in").map((m) => ({ ...map(m), reply: rows.filter((r) => r.messageId === m.replyMessageId && r.direction === "out").map(map)[0] ?? null })), sent: rows.filter((r) => r.direction === "out" && r.kind !== "reply").map(map) };
});
export const getSources = loader(async () => {
  const db = await getDb();
  const [src, hist, counts, sh] = await Promise.all([db.select().from(sources).orderBy(desc(sources.trust)), db.select().from(trustHistory).orderBy(asc(trustHistory.at), asc(trustHistory.id)), db.select({ s: trades.source, n: sql<number>`count(*)::int`, won: sql<number>`count(*) filter (where ${trades.pnlUsd} > 0)::int`, pnl: sql<number>`coalesce(sum(${trades.pnlUsd}),0)::float8` }).from(trades).where(eq(trades.status, "closed")).groupBy(trades.source),
    db.select({ s: shadowScores.source, n: sql<number>`count(*) filter (where ${shadowScores.scoredAt} is not null)::int`, hit: sql<number>`count(*) filter (where ${shadowScores.hit})::int` }).from(shadowScores).groupBy(shadowScores.source)]);
  const closed = await db.select({ c: trades.convictionAtEntry, r: trades.returnPct }).from(trades).where(eq(trades.status, "closed"));
  const buckets = [[0.6, 0.7], [0.7, 0.8], [0.8, 0.9], [0.9, 1.01]].map(([lo, hi]) => { const x = closed.filter((t) => (t.c ?? 0) >= lo! - 1e-9 && (t.c ?? 0) < hi! - 1e-9); return { label: `${(lo! * 100).toFixed(0)} to ${Math.min(100, hi! * 100).toFixed(0)}%`, mid: (lo! + Math.min(1, hi!)) / 2, n: x.length, won: x.filter((t) => (t.r ?? 0) > 0).length }; });
  return { buckets, list: src.map((s) => { const d = SOURCES.find((x) => x.key === s.key), c = counts.find((x) => x.s === s.key), w = sh.find((x) => x.s === s.key), h = hist.filter((x) => x.source === s.key); return { key: s.key, name: s.displayName, kind: s.kind, why: d?.why ?? "Publisher met through a news service. It starts low until it proves itself.", trust: s.trust, start: s.priorAlpha / (s.priorAlpha + s.priorBeta), seeded: s.seededFrom, trades: c?.n ?? 0, won: c?.won ?? 0, pnl: c?.pnl ?? 0, scored: w?.n ?? 0, hit: w?.hit ?? 0, path: h.map((x) => x.trust), notes: h.slice(-4).reverse().map((x) => ({ at: fmtBoth(x.at), trust: x.trust, reason: x.reason })), okAt: iso(s.lastOkAt), error: s.lastErrorAt && (!s.lastOkAt || s.lastErrorAt > s.lastOkAt) ? s.lastError : null }; }) };
});
export const getCosts = loader(async () => (await getDb()).select().from(dailyCosts).orderBy(desc(dailyCosts.date)));
export const getAuditView = loader(() => getAudit());
export const getAnand = loader(async () => { const rows = await (await getDb()).select({ a: anandMode, url: newsEvents.url, title: newsEvents.title }).from(anandMode).leftJoin(newsEvents, eq(newsEvents.id, anandMode.eventId)).orderBy(desc(anandMode.date)); return rows.map((r) => ({ ...r.a, url: r.url, title: r.title })); });
export const getOwner = loader(async () => ({ summary: await kvGet<OwnerSummary>("owner_summary"), final: await kvGet<{ at: string; verdict: Verdict }>("final") }));

export const getFamily = loader(async (slug: string) => {
  const db = await getDb();
  const def = FAMILIES.find((f) => f.slug === slug);
  if (!def) return null;
  const [[f], snaps, fx, base, tr, rules, audit] = await Promise.all([db.select().from(families).where(eq(families.slug, slug)), db.select().from(snapshots).orderBy(asc(snapshots.at)), latestFx(), getBaseline(), db.select().from(trades).where(inArray(trades.status, ["open", "closed"])), getRules(), getAudit()]);
  const units = f?.units ?? def.units, put = f?.contributionUsd ?? def.contributionUsd;
  const all = FAMILIES.reduce((a, x) => a + x.units, 0);
  const equity = audit?.equity ?? snaps.at(-1)?.equity ?? base?.equity ?? null;
  const unit = equity === null ? null : equity / all;
  const closed = tr.filter((t) => t.status === "closed");
  return {
    name: f?.displayName ?? def.name, units, put, value: unit === null ? null : unit * units, unit, fx: fx ? { rate: fx.usdInr, date: fx.date, source: fx.source } : null, at: audit?.at ?? iso(snaps.at(-1)?.at), since: base?.at ?? null,
    share: (units / all) * 100, bought: tr.length, sold: closed.length, won: closed.filter((t) => (t.pnlUsd ?? 0) > 0).length, best: [...closed].sort((a, b) => (b.returnPct ?? 0) - (a.returnPct ?? 0))[0] ?? null, worst: [...closed].sort((a, b) => (a.returnPct ?? 0) - (b.returnPct ?? 0))[0] ?? null,
    rules: rules.rules, cashPct: audit?.cashPct ?? null, breaches: audit?.breaches.length ?? null, path: snaps.filter((s) => s.kind !== "intraday").map((s) => ({ date: s.date, value: s.navPerUnit * units })),
  };
});

const NEXT_AT: Record<string, string> = { startup: "04:00", plan: "08:30", report: "08:45", anand_pick: "09:30", execute: "09:40", exits: "15:40", reconcile: "16:15", learn: "16:45", shadow: "16:45", owner_summary: "16:50", final_report: "17:00" };
export const getStatus = loader(async () => {
  const db = await getDb();
  const t = now();
  const [last, fails, sess, chrome, links, odd, news, snap, mism, cls] = await Promise.all([
    db.selectDistinctOn([jobRuns.jobName]).from(jobRuns).orderBy(jobRuns.jobName, desc(jobRuns.startedAt)), db.select().from(jobRuns).where(and(eq(jobRuns.status, "failed"), gte(jobRuns.startedAt, addMin(t, -2 * 1440)))).orderBy(desc(jobRuns.startedAt)).limit(10), getSessions().catch(() => []), getChrome(),
    kvGet<LinkFailure[]>("link_failures"), kvGet<string[]>("position_mismatch"), db.select({ at: newsEvents.fetchedAt }).from(newsEvents).orderBy(desc(newsEvents.fetchedAt)).limit(1), db.select({ at: snapshots.at }).from(snapshots).orderBy(desc(snapshots.at)).limit(1), db.select({ id: trades.id, note: trades.verificationNote }).from(trades).where(eq(trades.verificationStatus, "mismatch")), db.select().from(sources).orderBy(asc(sources.displayName)),
  ]);
  const win = inWindow(sess, env().PILOT_START, env().PILOT_END);
  const next = (job: string): string => {
    if (job === "baseline") return "Runs once";
    const hhmm = NEXT_AT[job];
    if (!hhmm) return "Next check";
    const days = job === "final_report" ? win.slice(-1) : win;
    const d = days.map((s) => (job === "exits" ? addMin(s.close, -20) : ["reconcile", "learn", "shadow", "owner_summary"].includes(job) ? addMin(s.close, { reconcile: 15, learn: 45, shadow: 45, owner_summary: 50 }[job]!) : etToUtc(s.date, hhmm))).find((x) => x > t);
    return d ? fmtBoth(d) : "None left in this pilot";
  };
  return {
    chrome, jobs: JOBS.map((j) => { const r = last.find((x) => x.jobName === j.name); return { name: j.name, label: j.label, when: j.when, next: next(j.name), status: r?.status ?? null, at: r ? fmtBoth(r.startedAt) : null, ms: r?.finishedAt ? Math.max(0, +r.finishedAt - +r.startedAt) : null, detail: r?.error ?? r?.detail ?? null }; }),
    fails: fails.map((f) => ({ id: f.id, job: JOBS.find((j) => j.name === f.jobName)?.label ?? f.jobName, at: fmtBoth(f.startedAt), error: f.error })), links: links ?? [], odd: odd ?? [], mismatches: mism, newsAt: iso(news[0]?.at), snapAt: iso(snap[0]?.at),
    sources: cls.map((s) => ({ name: s.displayName, okAt: iso(s.lastOkAt), error: s.lastErrorAt && (!s.lastOkAt || s.lastErrorAt > s.lastOkAt) ? s.lastError : null, count: s.lastItemCount })),
  };
});
