import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { getSessions } from "../broker";
import { env } from "../config/env";
import { eventName, SCHEDULE } from "../config/rules";
import { sourceDef } from "../config/sources";
import { getDb, kvGet } from "../db";
import { gateResults, newsEvents, proposals, sources, trades } from "../db/schema";
import type { MarketChart } from "../jobs/market";
import { getRules } from "../rules";
import { now } from "../time/clock";
import { addMin, etToUtc, fmtDay, istClock } from "../time/et";
import { inWindow } from "../time/sessions";
import { loader } from "./load";

export interface Step { at: string; time: string; label: string; note: string; state: "done" | "next" | "later" }
export interface Story { id: number; title: string; url: string; source: string; ticker: string; kind: string; direction: string; weight: number; at: string }
/** What the system is doing today: its timetable, how far each story got, and what it read last. Every figure is counted from stored records. */
export const getPulse = loader(async () => {
  const db = await getDb(), t = now(), e = env();
  const [all, { rules: r }, market] = await Promise.all([getSessions().catch(() => []), getRules(), kvGet<MarketChart>("market_chart")]);
  const win = inWindow(all, e.PILOT_START, e.PILOT_END);
  // The day turns over once the evening's learning is finished.
  const s = win.find((x) => t < addMin(x.close, 60)) ?? win.at(-1) ?? null;
  const start = s ? etToUtc(s.date, SCHEDULE.ingestStart) : t;
  const n = sql<number>`count(*)::int`;
  const [[read], [rated], [judged], [passed], [bought], [sold], latest, trust] = await Promise.all([
    db.select({ n }).from(newsEvents).where(gte(newsEvents.fetchedAt, start)),
    db.select({ n }).from(newsEvents).where(and(gte(newsEvents.fetchedAt, start), isNotNull(newsEvents.eventType))),
    db.select({ n }).from(proposals).where(gte(proposals.createdAt, start)),
    db.select({ n: sql<number>`count(distinct ${gateResults.proposalId})::int` }).from(gateResults).where(and(gte(gateResults.createdAt, start), eq(gateResults.approved, true))),
    db.select({ n }).from(trades).where(gte(trades.entryAt, start)),
    db.select({ n }).from(trades).where(gte(trades.exitAt, start)),
    db.select().from(newsEvents).where(and(inArray(newsEvents.status, ["triaged", "shortlisted"]), isNotNull(newsEvents.eventType))).orderBy(desc(newsEvents.publishedAt)).limit(6),
    db.select({ key: sources.key, name: sources.displayName, trust: sources.trust, a: sources.priorAlpha, b: sources.priorBeta }).from(sources).orderBy(desc(sources.trust)).limit(8),
  ]);
  const raw: [Date, string, string][] = s ? [
    [start, "Starts reading the news", "Company filings, press releases, the FDA and news services, every 5 minutes"],
    [new Date(Math.min(+etToUtc(s.date, SCHEDULE.plan), +addMin(etToUtc(s.date, r.report_time_et), -15))), "Chooses the day's trades", "Each idea needs a written reason and must pass 12 checks"],
    [etToUtc(s.date, r.report_time_et), "Emails the report", "What it bought and sold, and why"],
    [s.open, "The US market opens", "It waits 10 minutes for prices to settle"],
    [etToUtc(s.date, SCHEDULE.execute), "Buys", "Then keeps watching for new stories through the session"],
    [addMin(s.close, -SCHEDULE.exitsBeforeClose), "Sells what is due", `Nothing is held for more than ${r.max_hold_days} trading ${r.max_hold_days === 1 ? "day" : "days"}`],
    [addMin(s.close, SCHEDULE.learnAfterClose), "Learns from the results", "Sources that misled it count for less tomorrow"],
  ] : [];
  const next = raw.findIndex(([at]) => at > t);
  return {
    now: t.toISOString(), day: s ? fmtDay(s.date) : null, begun: t >= start,
    steps: raw.map(([at, label, note], i): Step => ({ at: at.toISOString(), time: istClock(at), label, note, state: next === -1 || i < next ? "done" : i === next ? "next" : "later" })),
    counts: { read: read?.n ?? 0, rated: rated?.n ?? 0, judged: judged?.n ?? 0, passed: passed?.n ?? 0, bought: bought?.n ?? 0, sold: sold?.n ?? 0 },
    stories: latest.map((x): Story => ({ id: x.id, title: x.title, url: x.url, source: sourceDef(x.source).name, ticker: x.tickers[0] ?? "", kind: eventName(x.eventType), direction: x.direction ?? "neutral", weight: x.materiality ?? 0, at: x.publishedAt.toISOString() })),
    trust: trust.map((x) => ({ key: x.key, name: x.name, trust: x.trust, start: x.a / (x.a + x.b) })), market,
  };
});
export type Pulse = NonNullable<Awaited<ReturnType<typeof getPulse>>>;
