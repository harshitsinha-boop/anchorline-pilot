import { z } from "zod";
import { env } from "../config/env";
import { kvGet, kvSet } from "../db";
import { now } from "../time/clock";
import { addDays, etDate } from "../time/et";
import { company } from "../mock/world";
import { isMock } from "../config/env";
import { getJson } from "./http";
import { excerptOf, htmlToText } from "./text";
import type { NewsSource, RawItem } from "./types";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(0, 40);

const WIRES: Record<string, string> = { "prnewswire.com": "prnewswire", "globenewswire.com": "globenewswire", "businesswire.com": "businesswire", "benzinga.com": "benzinga" };
/** Alpaca labels everything "benzinga", even links to other sites. Trust belongs to the site a reader lands on. */
export function publisherOf(url: string, label: string): string {
  try { const h = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); return WIRES[h] ?? `alpaca:${slug(h)}`; } catch { return `alpaca:${slug(label)}`; }
}

/** https://docs.alpaca.markets/us/reference/news-3 */
export const alpacaNews: NewsSource = {
  key: "benzinga",
  async fetchSince(since) {
    const e = env();
    const items: RawItem[] = [];
    let token: string | null = null;
    let cursor = since;
    for (let page = 0; page < 8; page++) {
      const p = new URLSearchParams({ start: new Date(+since + 1000).toISOString(), sort: "asc", limit: "50", include_content: "true" });
      if (token) p.set("page_token", token);
      const r = z.object({ news: z.array(z.object({ id: z.number(), headline: z.string(), summary: z.string().nullish(), content: z.string().nullish(), created_at: z.coerce.date(), symbols: z.array(z.string()), source: z.string(), url: z.string().nullish() })), next_page_token: z.string().nullish() })
        .parse(await getJson(`${e.ALPACA_DATA_URL}/v1beta1/news?${p}`, { headers: { "APCA-API-KEY-ID": e.ALPACA_API_KEY_ID ?? "", "APCA-API-SECRET-KEY": e.ALPACA_API_SECRET_KEY ?? "" } }));
      for (const n of r.news) {
        cursor = n.created_at;
        const tickers = n.symbols.filter((s) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(s));
        // Round-ups that name many stocks are not an event about any one of them.
        if (!n.url || !tickers.length || tickers.length > 3) continue;
        items.push({ source: publisherOf(n.url, n.source), id: String(n.id), url: n.url, title: htmlToText(n.headline), text: excerptOf(htmlToText(`${n.summary ?? ""}\n${n.content ?? ""}`) || n.headline), tickers, publishedAt: n.created_at });
      }
      token = r.next_page_token ?? null;
      if (!token) break;
    }
    return { items, cursor };
  },
};

const FH = "https://finnhub.io/api/v1";
const fh = (path: string, p: Record<string, string>) => {
  const token = env().FINNHUB_API_KEY;
  if (!token) throw new Error("FINNHUB_API_KEY is not set");
  return getJson(`${FH}${path}?${new URLSearchParams(p)}`, { headers: { "X-Finnhub-Token": token } });
};
const fhNews = z.array(z.object({ id: z.number(), datetime: z.number(), headline: z.string(), summary: z.string(), source: z.string(), url: z.string(), related: z.string() }));
export const finnhubNews: NewsSource = {
  key: "finnhub",
  async fetchSince(since, { watch }) {
    const today = etDate(now());
    const items: RawItem[] = [];
    let cursor = since;
    const horizon = new Date(+now() - 18 * 3_600_000);
    for (const sym of watch.slice(0, 20)) {
      for (const n of fhNews.parse(await fh("/company-news", { symbol: sym, from: addDays(today, -1), to: today }))) {
        const at = new Date(n.datetime * 1000);
        if (at < horizon) continue; // a company can be added at any time, so its whole window is read; repeats are dropped later
        if (at > cursor) cursor = at;
        items.push({ source: `finnhub:${slug(n.source)}`, id: `${sym}-${n.id}`, url: n.url, title: n.headline, text: excerptOf(n.summary || n.headline), tickers: [sym], publishedAt: at });
      }
    }
    return { items, cursor };
  },
};

export interface EarningsRow { symbol: string; date: string; hour: string }
export async function earningsCalendar(from: string, to: string): Promise<EarningsRow[]> {
  if (isMock() || !env().FINNHUB_API_KEY) return [];
  const key = `earnings:${from}`;
  const c = await kvGet<EarningsRow[]>(key);
  if (c) return c;
  const r = z.object({ earningsCalendar: z.array(z.object({ symbol: z.string(), date: z.string(), hour: z.string().nullish() })) }).parse(await fh("/calendar/earnings", { from, to }));
  const rows = r.earningsCalendar.map((x) => ({ symbol: x.symbol, date: x.date, hour: x.hour ?? "" }));
  await kvSet(key, rows);
  return rows;
}
/** Industry for sector rules, cached for good. Unknown stays null, and a sector block then treats it as blocked. */
export async function sectorOf(symbol: string): Promise<string | null> {
  if (isMock()) return company(symbol)?.sector ?? null;
  const key = `sector:${symbol}`;
  const c = await kvGet<{ s: string }>(key);
  if (c) return c.s;
  if (!env().FINNHUB_API_KEY) return null;
  try {
    const r = z.object({ finnhubIndustry: z.string().optional() }).parse(await fh("/stock/profile2", { symbol }));
    if (r.finnhubIndustry) { await kvSet(key, { s: r.finnhubIndustry }); return r.finnhubIndustry; }
  } catch { /* shown as unknown */ }
  return null;
}
