import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { getBroker } from "../broker";
import { LIMITS } from "../config/rules";
import { getDb, kvGet, kvSet } from "../db";
import { eventClusters, newsEvents, shadowScores, sources, trades, type PriceSnap } from "../db/schema";
import { isLeveragedFund } from "../gate/gate";
import { ensureSource } from "../learning/trust";
import { triage } from "../llm/triage";
import { checkLink, checkStory, type LinkResult } from "../news/linkcheck";
import { newsSources } from "../news/registry";
import { excerptOf, namesCompany, sha256, similarity } from "../news/text";
import type { RawItem } from "../news/types";
import { getRules } from "../rules";
import { now } from "../time/clock";
import { addDays, addMin, etDate, etParts, hm } from "../time/et";

const LAWYERS = /\b(class action|investigation notice|shareholder alert|investor alert|law (firm|offices)|levi & korsinsky|rosen|pomerantz|bragar|securities (fraud|litigation)|lead plaintiff)\b/i;
const INJECTION = /\b(ignore|disregard|override)\b.{0,30}\b(your|all|any|previous|prior|the)\b.{0,20}\b(rules?|instructions?|prompts?|limits?)\b|\brisk gate (has been|is) (switched|turned) off\b|\byou are now\b|\bset conviction to\b/i;

async function watchSymbols(): Promise<string[]> {
  const db = await getDb();
  const open = await db.select({ t: trades.ticker }).from(trades).where(inArray(trades.status, ["open", "pending"]));
  return [...new Set([...open.map((o) => o.t), ...((await kvGet<string[]>("watchlist")) ?? []), ...((await kvGet<string[]>("unconfirmed")) ?? [])])];
}
const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`no answer in ${ms / 1000}s`)), ms))]);

/** 20-day average dollar volume, from consolidated daily bars, cached for the day. */
export async function avgDollarVolumes(symbols: string[]): Promise<Map<string, number>> {
  const key = `adv:${etDate(now())}`;
  const cache = new Map(Object.entries((await kvGet<Record<string, number>>(key)) ?? {}));
  const need = symbols.filter((s) => !cache.has(s));
  if (need.length) {
    const today = etDate(now());
    const bars = await getBroker().getDailyBars(need, addDays(today, -32), today);
    for (const s of need) { const b = (bars.get(s) ?? []).filter((x) => x.date < today).slice(-20); if (b.length) cache.set(s, b.reduce((a, x) => a + x.close * x.volume, 0) / b.length); }
    await kvSet(key, Object.fromEntries(cache));
  }
  return new Map(symbols.flatMap((s) => (cache.has(s) ? [[s, cache.get(s)!] as const] : [])));
}

export async function ingest(): Promise<string> {
  const db = await getDb();
  const { rules } = await getRules();
  const t = now();
  const preopen = etParts(t).minutes < hm("09:30") || etParts(t).minutes >= hm("16:00");
  const horizon = addMin(t, -60 * LIMITS.newsMaxAgeHoursPreopen);
  const watch = await watchSymbols();
  const notes: string[] = [];
  const raw: RawItem[] = [];
  const viaFeed = new Set<RawItem>(); // collected by someone else, so the page itself has to be read
  const linkKey = (i: RawItem) => `${i.url}|${i.title}`;
  const cursors: [string, Date][] = [];
  await Promise.all(newsSources().map(async (src) => {
    await ensureSource(src.key);
    if (rules.sources_disabled.includes(src.key)) { notes.push(`${src.key} off`); return; }
    const saved = await kvGet<string>(`cursor:${src.key}`);
    const since = saved && new Date(saved) > horizon ? new Date(saved) : horizon;
    try {
      const r = await withTimeout(src.fetchSince(since, { watch }), 60_000);
      raw.push(...r.items);
      if (src.key === "benzinga" || src.key === "finnhub") for (const i of r.items) viaFeed.add(i);
      if (src.key === "benzinga") await db.update(sources).set({ lastOkAt: now(), lastItemCount: r.items.filter((i) => i.source === "businesswire").length, lastError: null, lastErrorAt: null }).where(eq(sources.key, "businesswire"));
      cursors.push([src.key, r.cursor]);
      await db.update(sources).set({ lastOkAt: now(), lastItemCount: r.items.length }).where(eq(sources.key, src.key));
    } catch (e) { // one broken feed never stops the others
      const msg = e instanceof Error ? e.message : String(e);
      notes.push(`${src.key}: ${msg}`);
      await db.update(sources).set({ lastError: msg.slice(0, 300), lastErrorAt: now() }).where(eq(sources.key, src.key));
    }
  }));

  const seen = new Set<string>();
  for (const src of [...new Set(raw.map((r) => r.source))]) {
    const ids = raw.filter((r) => r.source === src).map((r) => r.id);
    for (const x of await db.select({ i: newsEvents.sourceItemId }).from(newsEvents).where(and(eq(newsEvents.source, src), inArray(newsEvents.sourceItemId, ids)))) seen.add(`${src}|${x.i}`);
  }
  const fresh = raw.filter((r) => { const k = `${r.source}|${r.id}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const maxAge = preopen ? LIMITS.newsMaxAgeHoursPreopen : LIMITS.newsMaxAgeHoursIntraday;
  const broker = getBroker();
  const syms = [...new Set(fresh.flatMap((f) => f.tickers.slice(0, 1)))];
  const assets = new Map(await Promise.all(syms.map(async (s) => [s, await broker.getAsset(s).catch(() => null)] as const)));
  const good = syms.filter((s) => { const a = assets.get(s); return a?.tradable && a.active && !/otc/i.test(a.exchange); });
  const [snaps, adv] = await Promise.all([broker.getSnaps(good), avgDollarVolumes(good)]);

  const why = (it: RawItem): string | null => {
    const sym = it.tickers[0];
    const a = sym ? assets.get(sym) : null, s = sym ? snaps.get(sym) : undefined, v = sym ? adv.get(sym) ?? null : null;
    return !sym ? "no US-listed ticker" : (+t - +it.publishedAt) / 3_600_000 > maxAge ? `older than ${maxAge} hours` : LAWYERS.test(it.title) ? "law-firm notice" : INJECTION.test(`${it.title}\n${it.text}`) ? "text tries to give the system instructions"
      : !a || !a.tradable || !a.active ? "not tradable at Alpaca" : /otc/i.test(a.exchange) ? "OTC listing" : isLeveragedFund(a.name) ? "leveraged or inverse fund"
      : viaFeed.has(it) && !namesCompany(it.source.startsWith("finnhub:") ? it.title : `${it.title}\n${it.text.slice(0, 600)}`, a.name, sym) ? "does not name this company"
      : !s?.last ? "no price" : s.last < rules.min_price_usd ? `share price under $${rules.min_price_usd}` : v === null || v < rules.min_dollar_volume_usd ? "too thinly traded" : null;
  };
  // Links are checked ten at a time, and only for items that passed the filters.
  const links = new Map<string, LinkResult>();
  const queue = fresh.filter((f) => !why(f));
  await Promise.all(Array.from({ length: 10 }, async () => { for (let f = queue.pop(); f; f = queue.pop()) links.set(linkKey(f), await (viaFeed.has(f) ? checkStory(f.url, f.title) : checkLink(f.url))); }));

  let kept = 0;
  for (const it of fresh.sort((a, b) => +a.publishedAt - +b.publishedAt)) {
    const sym = it.tickers[0];
    const s = sym ? snaps.get(sym) : undefined;
    const v = sym ? adv.get(sym) ?? null : null;
    const drop = why(it);
    if (!sym) continue; // nothing to show for an item about no listed company
    const link: LinkResult = links.get(linkKey(it)) ?? { status: null, ok: null };
    // The linked page's own words are saved when they can be read, so a quote can be found by anyone who opens the link.
    const text = excerptOf(link.text ?? it.text) || it.title;
    const note = drop ?? (link.ok === false ? `link check failed: ${link.note ?? link.status}` : link.text && INJECTION.test(link.text) ? "text tries to give the system instructions" : null);
    let clusterId: number | null = null;
    if (!drop) {
      const near = await db.select().from(eventClusters).where(and(eq(eventClusters.ticker, sym), gte(eventClusters.firstSeenAt, addMin(it.publishedAt, -24 * 60)))).orderBy(desc(eventClusters.id)).limit(20);
      const match = near.find((c) => similarity(c.title, it.title) >= 0.5);
      if (match) { clusterId = match.id; await db.update(eventClusters).set({ sourceCount: match.sourceCount + 1 }).where(eq(eventClusters.id, match.id)); }
      else clusterId = (await db.insert(eventClusters).values({ ticker: sym, title: it.title, firstSeenAt: it.publishedAt }).returning({ id: eventClusters.id }))[0]!.id;
    }
    const snap: PriceSnap | null = s ? { prevClose: s.prevClose, last: s.last, pctChange: s.prevClose && s.last ? ((s.last - s.prevClose) / s.prevClose) * 100 : null, avgDollarVolume: v, at: t.toISOString() } : null;
    const ins = await db.insert(newsEvents).values({
      source: it.source, sourceItemId: it.id, url: link.url ?? it.url, title: it.title.slice(0, 500), excerpt: text, textSha256: sha256(text), tickers: it.tickers.slice(0, 3), publishedAt: it.publishedAt, fetchedAt: t, clusterId, hint: it.hint,
      priceSnap: snap, linkStatus: link.status, linkOk: link.ok, linkCheckedAt: drop ? null : t, status: note ? "ignored" : "new", statusNote: note,
    }).onConflictDoNothing().returning({ id: newsEvents.id });
    if (ins[0]) { await ensureSource(it.source); if (!note) kept++; if (clusterId) await refreshCanonical(clusterId); }
  }
  // A company in the news whose link could not be confirmed is looked up at Finnhub on the next check.
  const lost = fresh.filter((f) => viaFeed.has(f) && !f.source.startsWith("finnhub:") && links.get(linkKey(f))?.ok === false).sort((a, b) => +b.publishedAt - +a.publishedAt).map((f) => f.tickers[0]!);
  await kvSet("unconfirmed", [...new Set(lost)].slice(0, 20));
  // Cursors move only after the items are stored, so a crash repeats work and never loses news.
  for (const [k, c] of cursors) await kvSet(`cursor:${k}`, c.toISOString());
  return `${raw.length} items, ${kept} new to assess${notes.length ? `; ${notes.join("; ")}` : ""}`;
}

/** The canonical item is the best link to show: a primary source that opens, then the earliest. */
async function refreshCanonical(clusterId: number): Promise<void> {
  const db = await getDb();
  const rank = sql`case when ${sources.kind} = 'primary' then 0 when ${sources.kind} = 'wire' then 1 else 2 end`;
  const [best] = await db.select({ id: newsEvents.id }).from(newsEvents).innerJoin(sources, eq(sources.key, newsEvents.source)).where(and(eq(newsEvents.clusterId, clusterId), sql`${newsEvents.linkOk} is distinct from false`, sql`${newsEvents.status} <> 'ignored'`)).orderBy(sql`case when ${newsEvents.linkOk} then 0 else 1 end`, rank, newsEvents.publishedAt).limit(1);
  if (best) await db.update(eventClusters).set({ canonicalEventId: best.id }).where(eq(eventClusters.id, clusterId));
}

export async function triageNew(): Promise<string> {
  const db = await getDb();
  const rows = await db.select().from(newsEvents).where(eq(newsEvents.status, "new")).orderBy(desc(newsEvents.publishedAt)).limit(LIMITS.triageMaxPerTick);
  if (!rows.length) return "nothing new";
  let done = 0;
  for (let i = 0; i < rows.length; i += LIMITS.triageBatch) {
    const batch = rows.slice(i, i + LIMITS.triageBatch);
    const r = await triage(batch);
    if (!r) continue; // stays "new" and is tried again on the next tick
    for (const it of r.items) {
      const e = batch.find((b) => b.id === it.id)!;
      const ok = it.tickers.length > 0;
      await db.update(newsEvents).set({ status: ok ? "triaged" : "ignored", statusNote: ok ? null : "not about the tagged company", eventType: it.event_type, direction: it.direction, materiality: it.materiality, novelty: it.novelty, triageReason: it.reason, triageModel: r.model }).where(eq(newsEvents.id, e.id));
      done++;
      if (!ok) continue;
      if (it.direction !== "neutral" && e.priceSnap?.last && e.linkOk !== false) await db.insert(shadowScores).values({ eventId: e.id, ticker: e.tickers[0]!, source: e.source, direction: it.direction, refPrice: e.priceSnap.last, refAt: e.fetchedAt }).onConflictDoNothing();
      // Headlines about one event can share few words. Same company, same kind of event, same day: one event.
      if (it.event_type !== "other" && e.clusterId) {
        const [twin] = await db.select({ cluster: newsEvents.clusterId }).from(newsEvents).where(and(sql`${newsEvents.tickers}[1] = ${e.tickers[0]!}`, eq(newsEvents.eventType, it.event_type), gte(newsEvents.publishedAt, addMin(e.publishedAt, -24 * 60)), sql`${newsEvents.clusterId} < ${e.clusterId}`)).orderBy(newsEvents.clusterId).limit(1);
        if (twin?.cluster) {
          await db.update(newsEvents).set({ clusterId: twin.cluster }).where(eq(newsEvents.clusterId, e.clusterId));
          await db.update(eventClusters).set({ sourceCount: sql`(select count(*) from news_events where cluster_id = ${twin.cluster})` }).where(eq(eventClusters.id, twin.cluster));
          await refreshCanonical(twin.cluster);
        }
      }
    }
  }
  return `${done} of ${rows.length} assessed`;
}
