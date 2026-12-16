import { and, asc, desc, eq, gte, inArray, lt, ne, sql } from "drizzle-orm";
import type { Rules } from "../config/rules";
import { sourceDef } from "../config/sources";
import { getDb, kvGet } from "../db";
import { anandMode, dailyCosts, emails, gateResults, jobRuns, newsEvents, proposals, snapshots, sources, trades, trustHistory, type NewsEvent, type Proposal, type Trade } from "../db/schema";
import { getAudit, type Audit } from "../jobs/audit";
import { getPace, type Pace } from "../jobs/portfolio";
import { getBaseline, type Baseline } from "../jobs/snapshots";
import { getBroker, getSessions } from "../broker";
import { macroFor, type MacroRelease } from "../news/macro";
import { getRules, listRuleVersions } from "../rules";
import { now } from "../time/clock";
import { addDays, etDate, fmtDay } from "../time/et";
import { holdingDay, prevSession } from "../time/sessions";
import { describeDiff } from "./rule-engine";
import { base } from "./send";

export interface TradeLine { id: string; ticker: string; qty: number; price: number | null; exitPrice: number | null; pnlUsd: number | null; returnPct: number | null; reason: string; url: string; sourceName: string; exit: string | null; card: string; deadline: Date; day: number; unrealizedUsd: number | null; unrealizedPct: number | null; lastPrice: number | null; trimmed: number }
export interface ReportData {
  date: string; baseline: Baseline | null; first: boolean; since: Date | null;
  equity: number; cash: number; days: { date: string; pct: number }[]; dayPct: number | null; sincePct: number; spyPct: number | null; anandPct: number | null;
  bought: TradeLine[]; sold: TradeLine[]; trimmed: TradeLine[]; open: TradeLine[];
  planned: { ticker: string; weightPct: number | null; thesis: string; url: string; sourceName: string }[]; ideas: { ticker: string; title: string; url: string; why: string }[];
  why: string; ruleVersion: number; rules: Rules; ruleChanges: { version: number; at: Date; lines: string[]; note: string | null }[];
  mail: { from: string; subject: string; action: string }[]; movers: { name: string; before: number; after: number }[]; pace: Pace;
  cost: { date: string; total: number; perTrade: number | null; estimated: boolean } | null; health: string[]; macro: MacroRelease[]; audit: Audit | null;
}
export const EXIT_WORDS: Record<string, string> = { take_profit: "it reached its profit target", stop: "it hit its stop-loss", time_limit: "it reached its time limit", thesis_break: "new bad news broke the reason for holding it", rule_change: "a rule change required it", pause_close: "Karthik asked for everything to be closed", pilot_end: "the pilot ended", trim: "it had grown too close to the cap" };

export async function tradeLines(rows: Trade[]): Promise<TradeLine[]> {
  if (!rows.length) return [];
  const db = await getDb();
  const ps = new Map((await db.select({ p: proposals, e: newsEvents }).from(proposals).innerJoin(newsEvents, eq(newsEvents.id, proposals.eventId)).where(inArray(proposals.id, rows.map((r) => r.proposalId)))).map((x) => [x.p.id, x]));
  const ss = await getSessions();
  return rows.map((t) => {
    const x = ps.get(t.proposalId) as { p: Proposal; e: NewsEvent };
    const u = t.status === "open" && t.lastPrice && t.entryPrice ? (t.lastPrice - t.entryPrice) * t.openQty : null;
    return { id: t.id, ticker: t.ticker, qty: t.filledQty, price: t.entryPrice, exitPrice: t.exitPrice, pnlUsd: t.pnlUsd, returnPct: t.returnPct, reason: x.e.title, url: x.e.url, sourceName: sourceDef(x.e.source).name, exit: t.exitReason ? (EXIT_WORDS[t.exitReason] ?? t.exitReason) : null, card: `${base()}/trades/${t.id}`, deadline: t.deadlineAt, day: holdingDay(etDate(t.entryAt ?? t.createdAt), etDate(now()), ss), unrealizedUsd: u, unrealizedPct: u !== null ? ((t.lastPrice! - t.entryPrice!) / t.entryPrice!) * 100 : null, lastPrice: t.lastPrice, trimmed: t.trims.reduce((a, b) => a + b.qty, 0) };
  });
}
/** The honest reason for a day without trades, taken from what actually happened. */
export async function quietReason(date: string, rules: Rules): Promise<string> {
  if (rules.trading_paused) return "Trading is paused at Karthik's request, so no new positions are being opened.";
  const db = await getDb();
  const ps = await db.select().from(proposals).where(eq(proposals.sessionDate, date)).orderBy(desc(proposals.conviction));
  const [n] = await db.select({ read: sql<number>`count(*)::int`, strong: sql<number>`count(*) filter (where ${newsEvents.direction} = 'bullish' and ${newsEvents.materiality} >= 0.4)::int` }).from(newsEvents).where(gte(newsEvents.fetchedAt, new Date(+now() - 18 * 3_600_000)));
  const read = n?.read ?? 0;
  if (!ps.length) return read ? `The system read ${read} news items since the last close and none was both positive and important enough to act on.` : "No company news reached the system since the last close.";
  const blocked = ps.filter((p) => p.status === "rejected");
  if (blocked.length) {
    const [g] = await db.select().from(gateResults).where(eq(gateResults.proposalId, blocked[0]!.id)).orderBy(desc(gateResults.id)).limit(1);
    const c = g?.checks.find((x) => !x.passed);
    return `${ps.length} ${ps.length === 1 ? "idea was" : "ideas were"} considered and none passed. The closest, ${blocked[0]!.ticker}, was stopped by the risk gate: ${c ? `${c.name.toLowerCase()} (${c.value}, needs ${c.limit})` : "a check failed"}.`;
  }
  return `${ps.length} ${ps.length === 1 ? "idea was" : "ideas were"} considered and all were skipped. The closest was ${ps[0]!.ticker}: ${ps[0]!.thesis}`;
}
export async function ideasNotTraded(date: string, limit = 5) {
  const db = await getDb();
  const rows = await db.select({ p: proposals, e: newsEvents }).from(proposals).innerJoin(newsEvents, eq(newsEvents.id, proposals.eventId)).where(and(eq(proposals.sessionDate, date), inArray(proposals.status, ["skipped", "rejected", "failed"]))).orderBy(desc(proposals.conviction)).limit(limit);
  const gs = rows.length ? await db.select().from(gateResults).where(inArray(gateResults.proposalId, rows.map((r) => r.p.id))).orderBy(asc(gateResults.id)) : [];
  return rows.map(({ p, e }) => { const g = gs.filter((x) => x.proposalId === p.id).at(-1); const c = g?.checks.find((x) => !x.passed); return { ticker: p.ticker, title: e.title, url: e.url, why: c ? `Risk gate: ${c.name.toLowerCase()} was ${c.value}, needs ${c.limit}` : p.thesis }; });
}
export async function health(): Promise<string[]> {
  const db = await getDb();
  const out: string[] = [];
  const since = new Date(+now() - 24 * 3_600_000);
  const failed = await db.select({ j: jobRuns.jobName, n: sql<number>`count(*)::int` }).from(jobRuns).where(and(eq(jobRuns.status, "failed"), gte(jobRuns.startedAt, since))).groupBy(jobRuns.jobName);
  if (failed.length) out.push(`Failed in the last day: ${failed.map((f) => `${f.j} (${f.n})`).join(", ")}`);
  const src = (await db.select().from(sources)).filter((s) => s.lastErrorAt && s.lastErrorAt >= since && (!s.lastOkAt || s.lastErrorAt > s.lastOkAt));
  if (src.length) out.push(`News sources not answering: ${src.map((s) => s.displayName).join(", ")}`);
  const links = (await kvGet<unknown[]>("link_failures")) ?? [];
  if (links.length) out.push(`${links.length} news ${links.length === 1 ? "link" : "links"} behind a trade stopped opening`);
  const odd = (await kvGet<string[]>("position_mismatch")) ?? [];
  if (odd.length) out.push(`Positions that do not match the broker: ${odd.join("; ")}`);
  const [bad] = await db.select({ n: sql<number>`count(*)::int` }).from(trades).where(eq(trades.verificationStatus, "mismatch"));
  if (bad?.n) out.push(`${bad.n} ${bad.n === 1 ? "trade does" : "trades do"} not match the broker's fills`);
  return out;
}
export async function collectReport(): Promise<ReportData> {
  const db = await getDb();
  const t = now();
  const date = etDate(t);
  const [acct, baseline, cur, pace, macro, audit] = await Promise.all([getBroker().getAccount(), getBaseline(), getRules(), getPace(), macroFor(date), getAudit()]);
  const [last] = await db.select({ at: emails.receivedAt }).from(emails).where(and(eq(emails.direction, "out"), eq(emails.kind, "report"))).orderBy(desc(emails.receivedAt)).limit(1);
  const since = last?.at ?? (baseline ? new Date(baseline.at) : null);
  const from = since ?? new Date(0);
  const prev = prevSession(await getSessions(), date);
  const before = prev ? prevSession(await getSessions(), prev.date) : null;
  const closes = await db.select().from(snapshots).where(inArray(snapshots.kind, ["close", "baseline"])).orderBy(asc(snapshots.at));
  const atPrev = closes.filter((c) => prev && c.date <= prev.date).at(-1), atBefore = closes.filter((c) => (before ? c.date <= before.date : false) || c.kind === "baseline").filter((c) => c !== atPrev).at(-1);
  const byDay = [...new Map(closes.map((c) => [c.kind === "baseline" ? "start" : c.date, c.equity])).entries()];
  const days = byDay.slice(1).map(([d, e], i) => ({ date: d, pct: ((e - byDay[i]![1]) / byDay[i]![1]) * 100 })).slice(-6);
  const [spy] = await db.select({ s: snapshots.spyClose }).from(snapshots).where(sql`${snapshots.spyClose} is not null`).orderBy(desc(snapshots.at)).limit(1);
  const [an] = await db.select().from(anandMode).orderBy(desc(anandMode.date)).limit(1);
  const [bought, sold, openRows] = await Promise.all([
    db.select().from(trades).where(and(gte(trades.entryAt, from), ne(trades.status, "cancelled"), gte(trades.filledQty, 1))).orderBy(asc(trades.entryAt)), db.select().from(trades).where(and(eq(trades.status, "closed"), gte(trades.exitAt, from))).orderBy(asc(trades.exitAt)), db.select().from(trades).where(eq(trades.status, "open")).orderBy(asc(trades.deadlineAt))]);
  const trimmed = openRows.filter((x) => x.trims.some((y) => new Date(y.at) >= from));
  const pl = await db.select({ p: proposals, e: newsEvents }).from(proposals).innerJoin(newsEvents, eq(newsEvents.id, proposals.eventId)).where(and(eq(proposals.sessionDate, date), inArray(proposals.status, ["approved", "executed"]))).orderBy(desc(proposals.conviction));
  const gs = pl.length ? await db.select().from(gateResults).where(inArray(gateResults.proposalId, pl.map((x) => x.p.id))) : [];
  const rv = (await listRuleVersions()).filter((v) => v.version > 1 && v.createdAt >= from);
  const mail = await db.select().from(emails).where(and(eq(emails.direction, "in"), gte(emails.receivedAt, from))).orderBy(asc(emails.receivedAt));
  const hist = await db.select().from(trustHistory).where(gte(trustHistory.at, from)).orderBy(asc(trustHistory.at));
  const movers = [...new Set(hist.map((h) => h.source))].flatMap((s) => { const a = hist.filter((h) => h.source === s); return [{ s, after: a.at(-1)!.trust, first: a[0]! }]; });
  const prior = movers.length ? await db.select().from(trustHistory).where(and(inArray(trustHistory.source, movers.map((m) => m.s)), lt(trustHistory.at, from))).orderBy(asc(trustHistory.at)) : [];
  const cd = addDays(date, -1);
  const [cost] = await db.select().from(dailyCosts).where(eq(dailyCosts.date, prev && prev.date < date ? prev.date : cd));
  const planned = pl.map(({ p, e }) => ({ ticker: p.ticker, weightPct: gs.filter((g) => g.proposalId === p.id).at(-1)?.finalWeightPct ?? null, thesis: p.thesis, url: e.url, sourceName: sourceDef(e.source).name }));
  return {
    date, baseline, first: !last, since, days, equity: acct.equity, cash: acct.cash,
    dayPct: atPrev && atBefore ? ((atPrev.equity - atBefore.equity) / atBefore.equity) * 100 : null, sincePct: baseline ? ((acct.equity - baseline.equity) / baseline.equity) * 100 : 0,
    spyPct: baseline?.spy && spy?.s ? ((spy.s - baseline.spy) / baseline.spy) * 100 : null, anandPct: baseline && an ? ((an.equity - baseline.equity) / baseline.equity) * 100 : null,
    bought: await tradeLines(bought), sold: await tradeLines(sold), trimmed: await tradeLines(trimmed), open: await tradeLines(openRows), planned, ideas: await ideasNotTraded(date), why: planned.length ? "" : await quietReason(date, cur.rules),
    ruleVersion: cur.version, rules: cur.rules, ruleChanges: rv.map((v) => ({ version: v.version, at: v.effectiveAt, lines: describeDiff(v.diff).map((d) => `${d.label}: ${d.before} → ${d.after}`), note: v.note })),
    mail: mail.map((m) => ({ from: m.fromAddr, subject: m.subject, action: m.actionTaken ?? "waiting to be handled" })),
    movers: movers.map((m) => ({ name: sourceDef(m.s).name, before: prior.filter((p) => p.source === m.s).at(-1)?.trust ?? m.first.trust, after: m.after })).filter((m) => Math.abs(m.after - m.before) >= 0.005).sort((a, b) => Math.abs(b.after - b.before) - Math.abs(a.after - a.before)).slice(0, 4),
    pace, cost: cost ? { date: cost.date, total: cost.totalUsd, perTrade: cost.costPerTrade, estimated: cost.estimated } : null, health: await health(), macro, audit,
  };
}
export const dayLabel = (d: string) => fmtDay(d);
export const ruleSummary = (r: Rules): string => `No stock above ${r.max_position_pct}% (new positions up to ${r.max_entry_pct}%), at least ${r.min_cash_pct}% in cash, sold within ${r.max_hold_days} trading ${r.max_hold_days === 1 ? "day" : "days"}${r.hold_over_weekend ? "" : " and before any weekend"}, at most ${r.max_open_positions} positions${r.trading_paused ? ", trading paused" : ""}${r.blocked_tickers.length ? `, not trading ${r.blocked_tickers.join(", ")}` : ""}${r.blocked_sectors.length ? `, avoiding ${r.blocked_sectors.join(", ")}` : ""}${r.allowed_tickers.length ? `, only ${r.allowed_tickers.join(", ")}` : ""}.`;
