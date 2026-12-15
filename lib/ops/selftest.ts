import { getBroker } from "../broker";
import type { NewsEvent } from "../db/schema";
import { evaluateGate } from "../gate/gate";
import { buildGateState, loadPortfolio } from "../jobs/portfolio";
import { decide } from "../llm/decide";
import { triage } from "../llm/triage";
import { sectorOf } from "../news/apis";
import { macroFor } from "../news/macro";
import { newsSources } from "../news/registry";
import { excerptOf, sha256 } from "../news/text";
import { now } from "../time/clock";
import { addMin, etDate } from "../time/et";
import { trustFor } from "../learning/trust";

export interface Step { name: string; ok: boolean | null; detail: string }
/**
 * News → triage → decision → risk gate on one real story, with nothing stored and no order sent.
 * This file never imports the execution code, so it cannot trade.
 */
export async function pipelineDryRun(): Promise<Step[]> {
  const out: Step[] = [];
  const add = (name: string, ok: boolean | null, detail: string) => out.push({ name, ok, detail });
  try {
    const lists = await Promise.all(newsSources().map((s) => s.fetchSince(addMin(now(), -18 * 60), { watch: [] }).then((r) => r.items, () => [])));
    const items = lists.flat().filter((i) => i.tickers[0]);
    add("Read the news", items.length > 0 ? true : null, items.length ? `${items.length} items about listed companies in the last 18 hours` : "nothing in the last 18 hours; normal at a weekend");
    const b = getBroker();
    let pick: (typeof items)[number] | null = null;
    for (const i of items.slice(-40).reverse()) { const a = await b.getAsset(i.tickers[0]!); if (a?.tradable) { pick = i; break; } }
    if (!pick) { add("Choose one story", null, "no tradable company in the latest items"); return out; }
    const s = (await b.getSnaps([pick.tickers[0]!])).get(pick.tickers[0]!);
    const text = excerptOf(pick.text) || pick.title;
    const e = { id: 1, source: pick.source, sourceItemId: pick.id, url: pick.url, title: pick.title, excerpt: text, textSha256: sha256(text), tickers: pick.tickers, publishedAt: pick.publishedAt, fetchedAt: now(), clusterId: null, hint: pick.hint ?? null, eventType: null, direction: null, materiality: null, novelty: null, linkOk: true, priceSnap: s ? { prevClose: s.prevClose, last: s.last, pctChange: s.prevClose && s.last ? ((s.last - s.prevClose) / s.prevClose) * 100 : null, avgDollarVolume: null, at: now().toISOString() } : null } as unknown as NewsEvent;
    add("Choose one story", true, `${pick.tickers[0]}: ${pick.title.slice(0, 120)}`);
    const t = await triage([e]);
    if (!t?.items[0]) { add("Rate it with Claude", false, "no valid answer"); return out; }
    add("Rate it with Claude", true, `${t.items[0].event_type}, ${t.items[0].direction}, importance ${t.items[0].materiality}`);
    const rated = { ...e, eventType: t.items[0].event_type, direction: t.items[0].direction, materiality: t.items[0].materiality, novelty: t.items[0].novelty } as NewsEvent;
    const p = await loadPortfolio();
    const trust = await trustFor(e.source, rated.eventType);
    const d = await decide([{ event: rated, trust, sector: await sectorOf(e.tickers[0]!), sourceCount: 1 }], { rules: p.rules.rules, ruleVersion: p.rules.version, equity: p.account.equity, cash: p.account.cash, open: p.live, trust: [], lessons: [], macro: await macroFor(etDate(now())), watchlist: [], behindPace: false });
    if (!d?.decisions[0]) { add("Decide with Claude", false, "no valid answer"); return out; }
    const x = d.decisions[0];
    add("Decide with Claude", true, `${x.action}, conviction ${x.conviction}`);
    const g = evaluateGate({ ticker: x.ticker, action: "BUY", conviction: x.conviction, suggestedWeightPct: x.suggested_weight_pct || 4, stopPct: x.stop_pct, takeProfitPct: x.take_profit_pct, decidedAt: now(), intraday: false }, rated, await buildGateState(p, rated, "plan"), p.rules.rules);
    add("Run the risk gate", g.checks.length === 12, `12 checks ran, ${g.failed.length} would have stopped it`);
    add("Place an order", true, "switched off in the self-test");
  } catch (err) { add("Dry run", false, err instanceof Error ? err.message : String(err)); }
  return out;
}
