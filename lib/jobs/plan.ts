import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getSessions } from "../broker";
import { LIMITS, type Rules } from "../config/rules";
import { getDb, kvGet } from "../db";
import { eventClusters, gateResults, newsEvents, proposals, sources, trades, type NewsEvent } from "../db/schema";
import { evaluateGate } from "../gate/gate";
import { trustFor } from "../learning/trust";
import { decide, type Candidate, type DecideContext } from "../llm/decide";
import { sectorOf } from "../news/apis";
import { macroFor } from "../news/macro";
import { now } from "../time/clock";
import { addMin, etDate } from "../time/et";
import { holdingDay } from "../time/sessions";
import { executeApprovedProposal } from "./execute";
import { buildGateState, getPace, lastLessons, loadPortfolio, type Portfolio } from "./portfolio";

/** Ranks by materiality × novelty × trust. One entry per event, using its best source. */
async function shortlist(intraday: boolean, limit: number, rules: Rules, held: string[]): Promise<Candidate[]> {
  const db = await getDb();
  const since = addMin(now(), -60 * (intraday ? LIMITS.newsMaxAgeHoursIntraday : LIMITS.newsMaxAgeHoursPreopen));
  const rows = await db.select({ c: eventClusters, e: newsEvents }).from(eventClusters).innerJoin(newsEvents, eq(newsEvents.id, eventClusters.canonicalEventId))
    .where(and(eq(newsEvents.status, "triaged"), eq(newsEvents.direction, "bullish"), gte(newsEvents.publishedAt, since), inArray(newsEvents.eventType, rules.allowed_event_types)));
  const busy = new Set([...held, ...(await db.select({ t: proposals.ticker }).from(proposals).where(eq(proposals.sessionDate, etDate(now())))).map((x) => x.t)]);
  const watch = new Set((await kvGet<string[]>("watchlist")) ?? []);
  const scored: (Candidate & { score: number })[] = [];
  for (const { c, e } of rows) {
    if (busy.has(e.tickers[0]!) || (e.materiality ?? 0) < 0.4) continue;
    const trust = await trustFor(e.source, e.eventType);
    scored.push({ event: e, trust, sector: null, sourceCount: c.sourceCount, score: (e.materiality ?? 0) * (e.novelty ?? 0) * trust * (watch.has(e.tickers[0]!) ? 1.15 : 1) });
  }
  const top = new Map<string, (typeof scored)[number]>();
  for (const s of scored.sort((a, b) => b.score - a.score)) if (!top.has(s.event.tickers[0]!)) top.set(s.event.tickers[0]!, s);
  return Promise.all([...top.values()].slice(0, limit).map(async (s) => ({ event: s.event, trust: s.trust, sourceCount: s.sourceCount, sector: await sectorOf(s.event.tickers[0]!) })));
}
async function context(p: Portfolio, behind: boolean): Promise<DecideContext> {
  const tr = await (await getDb()).select().from(sources).orderBy(desc(sources.trust));
  return { rules: p.rules.rules, ruleVersion: p.rules.version, equity: p.account.equity, cash: p.account.cash - p.reservedCash, open: p.live, trust: tr.slice(0, 14).map((t) => ({ name: t.displayName, trust: t.trust })), lessons: await lastLessons(), macro: await macroFor(etDate(now())), watchlist: (await kvGet<string[]>("watchlist")) ?? [], behindPace: behind };
}
/** Prices move between ingestion and the decision, so each candidate gets a fresh snapshot. */
async function refreshPrices(cands: Candidate[]): Promise<void> {
  const { getBroker } = await import("../broker");
  const snaps = await getBroker().getSnaps(cands.map((c) => c.event.tickers[0]!));
  for (const c of cands) { const s = snaps.get(c.event.tickers[0]!); if (s?.last) { c.event = { ...c.event, priceSnap: { prevClose: s.prevClose, last: s.last, pctChange: s.prevClose ? ((s.last - s.prevClose) / s.prevClose) * 100 : null, avgDollarVolume: c.event.priceSnap?.avgDollarVolume ?? null, at: now().toISOString() } }; await (await getDb()).update(newsEvents).set({ priceSnap: c.event.priceSnap }).where(eq(newsEvents.id, c.event.id)); } }
}
async function decideAndGate(cands: Candidate[], p: Portfolio, phase: "open" | "intraday", behind: boolean): Promise<{ approved: number[]; detail: string }> {
  const db = await getDb();
  const ctx = await context(p, behind);
  await refreshPrices(cands);
  const chunks: Candidate[][] = [];
  for (let i = 0; i < cands.length; i += LIMITS.decideChunk) chunks.push(cands.slice(i, i + LIMITS.decideChunk));
  const results = await Promise.all(chunks.map((c) => decide(c, ctx)));
  const all = results.flatMap((r) => (r ? r.decisions.map((d) => ({ d, r })) : [])).sort((a, b) => b.d.conviction - a.d.conviction);
  const extra = { cash: 0, count: 0, tickers: [] as string[] };
  const approved: number[] = [];
  let skips = 0, blocked = 0;
  for (const { d, r } of all) {
    const e = cands.find((c) => c.event.id === d.event_id)!.event;
    const [row] = await db.insert(proposals).values({
      eventId: e.id, ticker: d.ticker, action: d.action, thesis: d.thesis, evidenceQuote: d.evidence_quote, whatWouldProveWrong: d.what_would_prove_wrong, expectedMovePct: d.expected_move_pct, horizonDays: d.horizon_days, conviction: d.conviction, stopPct: d.stop_pct, takeProfitPct: d.take_profit_pct, suggestedWeightPct: d.suggested_weight_pct,
      phase, status: d.action === "SKIP" ? "skipped" : "proposed", sessionDate: etDate(now()), model: r.model, promptHash: r.promptHash, rawOutputJson: d,
    }).returning();
    await db.update(newsEvents).set({ status: "shortlisted" }).where(eq(newsEvents.id, e.id));
    if (d.action === "SKIP") { skips++; continue; }
    const st = await buildGateState(p, e, phase === "open" ? "plan" : "execute", extra);
    const g = evaluateGate({ ticker: d.ticker, action: d.action, conviction: d.conviction, suggestedWeightPct: d.suggested_weight_pct, stopPct: d.stop_pct, takeProfitPct: d.take_profit_pct, decidedAt: row!.createdAt, intraday: phase === "intraday" }, e, st, p.rules.rules);
    await db.insert(gateResults).values({ proposalId: row!.id, phase: "plan", approved: g.approved, ruleVersion: p.rules.version, checks: g.checks, finalWeightPct: g.weightPct, qty: g.qty, limitPrice: g.limitPrice });
    await db.update(proposals).set({ status: g.approved ? "approved" : "rejected" }).where(eq(proposals.id, row!.id));
    if (!g.approved) { blocked++; continue; }
    approved.push(row!.id);
    extra.cash += g.qty * g.limitPrice! * (1 + LIMITS.cashBufferPct / 100); extra.count++; extra.tickers.push(d.ticker);
  }
  const lost = cands.length - all.length;
  return { approved, detail: `${cands.length} considered: ${approved.length} approved, ${skips} skipped, ${blocked} stopped by the gate${lost ? `, ${lost} without a usable answer` : ""}` };
}
export async function plan(): Promise<string> {
  const [p, pace] = await Promise.all([loadPortfolio(), getPace()]);
  if (p.rules.rules.trading_paused) return "trading is paused, so nothing was planned";
  // Holdings that must be sold today free their slot only later, so they still count as held here.
  const c = await shortlist(false, pace.behind ? LIMITS.shortlistWide : LIMITS.shortlist, p.rules.rules, p.live.map((t) => t.ticker));
  if (!c.length) return "no fresh, material, positive news to consider";
  return (await decideAndGate(c, p, "open", pace.behind)).detail;
}
export async function intradayEntries(): Promise<string> {
  const [p, pace] = await Promise.all([loadPortfolio(), getPace()]);
  if (p.rules.rules.trading_paused || !p.marketOpen) return "";
  if (p.live.length >= p.rules.rules.max_open_positions || p.today.length >= p.rules.rules.max_new_entries_per_day) return "";
  const c = await shortlist(true, pace.behind ? LIMITS.shortlistIntradayWide : LIMITS.shortlistIntraday, p.rules.rules, p.live.map((t) => t.ticker));
  if (!c.length) return "";
  const r = await decideAndGate(c, p, "intraday", pace.behind);
  const out: string[] = [];
  for (const id of r.approved) { const x = await executeApprovedProposal(id); out.push(x.placed ? x.tradeId! : x.why!); }
  return `intraday: ${r.detail}${out.length ? ` (${out.join("; ")})` : ""}`;
}
/** Fresh, material bad news on something we hold ends the reason for holding it. */
export async function thesisBreaks(): Promise<{ tradeId: string; event: NewsEvent }[]> {
  const db = await getDb();
  const open = await db.select().from(trades).where(eq(trades.status, "open"));
  const out: { tradeId: string; event: NewsEvent }[] = [];
  for (const t of open) {
    const bad = await db.select().from(newsEvents).where(and(sql`${newsEvents.tickers}[1] = ${t.ticker}`, eq(newsEvents.direction, "bearish"), gte(newsEvents.materiality, 0.6), gte(newsEvents.publishedAt, t.entryAt ?? t.createdAt), inArray(newsEvents.status, ["triaged", "shortlisted"]))).limit(3);
    for (const e of bad) if ((await trustFor(e.source, e.eventType)) >= 0.35) { out.push({ tradeId: t.id, event: e }); break; }
  }
  return out;
}
export const dayOf = async (t: { entryAt: Date | null; createdAt: Date }) => holdingDay(etDate(t.entryAt ?? t.createdAt), etDate(now()), await getSessions());
