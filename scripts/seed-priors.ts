/**
 * Optional, once, before trading starts: sets the starting trust of Alpaca's news from its own last 60 days.
 * A headline with a clear direction is scored against the first close after it. Direction comes from fixed keyword
 * rules, not from Claude, so this costs nothing. The pages show "seeded from N events".
 */
import "./load-env";
import { eq } from "drizzle-orm";
import { getBroker, getSessions } from "../lib/broker";
import { isMock } from "../lib/config/env";
import { PRIOR_STRENGTH, sourceDef } from "../lib/config/sources";
import { getDb } from "../lib/db";
import { sources } from "../lib/db/schema";
import { outcome } from "../lib/jobs/learn";
import { blendTrust, ensureSource } from "../lib/learning/trust";
import { stubTriage } from "../lib/llm/triage";
import { alpacaNews } from "../lib/news/apis";
import type { RawItem } from "../lib/news/types";
import { addDays, etDate } from "../lib/time/et";
const DAYS = 60;
async function main() {
  if (isMock()) throw new Error("This needs real Alpaca keys and MOCK_MODE=false.");
  const items: RawItem[] = [];
  for (let d = DAYS; d > 1; d -= 2) { // samples every other day; each call reads up to 400 stories
    const from = new Date(Date.now() - d * 86_400_000);
    items.push(...(await alpacaNews.fetchSince(from, { watch: [] })).items);
    process.stdout.write(`\r${items.length} stories read`);
  }
  const uniq = [...new Map(items.map((i) => [i.id, i])).values()];
  const directional = uniq.flatMap((i, n) => { const t = stubTriage({ id: n, title: i.title, excerpt: "", tickers: i.tickers }); return t.direction === "neutral" ? [] : [{ i, dir: t.direction }]; });
  const sessions = await getSessions();
  const syms = [...new Set(directional.map((x) => x.i.tickers[0]!))];
  const bars = new Map<string, { date: string; close: number }[]>();
  for (let k = 0; k < syms.length; k += 100) for (const [s, b] of await getBroker().getDailyBars(syms.slice(k, k + 100), addDays(etDate(new Date()), -DAYS - 8), etDate(new Date()))) bars.set(s, b);
  const sum = new Map<string, { a: number; b: number; n: number }>();
  for (const { i, dir } of directional) {
    const next = sessions.find((s) => s.close > i.publishedAt)?.date;
    const b = bars.get(i.tickers[0]!) ?? [];
    const at = b.findIndex((x) => x.date === next);
    if (at < 1) continue;
    const ret = ((b[at]!.close - b[at - 1]!.close) / b[at - 1]!.close) * 100;
    const [x, y] = outcome(dir === "bullish" ? ret : -ret);
    const s = sum.get(i.source) ?? { a: 0, b: 0, n: 0 };
    sum.set(i.source, { a: s.a + x, b: s.b + y, n: s.n + 1 });
  }
  console.log("");
  for (const [key, s] of sum) {
    if (s.n < 30) { console.log(`${key}: only ${s.n} events, left alone`); continue; }
    const row = await ensureSource(key);
    // History shifts the starting point but keeps the same weight, so the pilot's own trades still move it.
    const d = sourceDef(key).prior * PRIOR_STRENGTH;
    const share = (d + s.a) / (PRIOR_STRENGTH + s.n);
    const next = { ...row, priorAlpha: share * PRIOR_STRENGTH, priorBeta: (1 - share) * PRIOR_STRENGTH };
    await (await getDb()).update(sources).set({ priorAlpha: next.priorAlpha, priorBeta: next.priorBeta, seededFrom: s.n, trust: blendTrust(next) }).where(eq(sources.key, key));
    console.log(`${key}: starting trust ${share.toFixed(2)}, seeded from ${s.n} events`);
  }
}
main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
