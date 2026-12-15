import { XMLParser } from "fast-xml-parser";
import { FEEDS } from "../config/sources";
import { getText } from "./http";
import { decodeEntities, excerptOf, htmlToText, tickersInText } from "./text";
import type { NewsSource, RawItem } from "./types";

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", isArray: (n) => n === "item" || n === "category" });
const str = (v: unknown): string => (typeof v === "object" && v !== null ? String((v as { "#text"?: unknown })["#text"] ?? "") : String(v ?? ""));
export interface RssItem { title: string; link: string; guid: string; at: Date; description: string; tickers: string[] }
export function parseRss(body: string): RssItem[] {
  const c = (xml.parse(body) as { rss?: { channel?: { item?: Record<string, unknown>[]; description?: unknown } } }).rss?.channel;
  if (!c) throw new Error("not an RSS feed");
  if (!c.item?.length && /deactivated/i.test(str(c.description))) throw new Error("the publisher has deactivated this feed");
  return (c.item ?? []).flatMap((i) => {
    const at = new Date(str(i.pubDate));
    const link = str(i.link).trim();
    if (!link || Number.isNaN(+at)) return [];
    const cats = ((i.category as unknown[]) ?? []).map(str).join(" ");
    const description = htmlToText(str(i.description));
    // GlobeNewswire lists tickers as categories such as "Nasdaq:ABCD".
    return [{ title: decodeEntities(str(i.title)).trim(), link, guid: str(i.guid) || link, at, description, tickers: [...new Set([...tickersInText(`${cats} ${description}`)])] }];
  });
}
/** Feed summaries are cut short and often omit the ticker, so each new release is opened once. */
function wire(key: string, feed: string, opts: { openArticle: boolean; keep?: (i: RssItem) => boolean }): NewsSource {
  return {
    key,
    async fetchSince(since) {
      const fresh = parseRss(await getText(feed)).filter((i) => i.at > since && (opts.keep?.(i) ?? true)).sort((a, b) => +a.at - +b.at);
      const items: RawItem[] = [];
      for (const i of fresh) {
        let text = i.description;
        let tickers = i.tickers;
        if (opts.openArticle) {
          try {
            const page = await getText(i.link, { timeoutMs: 8000 });
            const body = /<section[^>]*release-body[\s\S]*?<\/section>/i.exec(page)?.[0] ?? /<article[\s\S]*?<\/article>/i.exec(page)?.[0] ?? /<div[^>]*(?:main-body|article-body|bw-release)[\s\S]*<\/div>/i.exec(page)?.[0];
            if (body) text = htmlToText(body);
            if (!tickers.length) tickers = tickersInText(text.slice(0, 6000)).slice(0, 3);
          } catch { /* keep the summary */ }
        }
        items.push({ source: key, id: i.guid, url: i.link, title: i.title, text: excerptOf(text), tickers, publishedAt: i.at });
      }
      return { items, cursor: fresh.length ? fresh[fresh.length - 1]!.at : since };
    },
  };
}
export const prNewswire = wire("prnewswire", FEEDS.prnewswire, { openArticle: true });
export const globeNewswire = wire("globenewswire", FEEDS.globenewswire, { openArticle: true });
export const businessWire = wire("businesswire", FEEDS.businesswire, { openArticle: true });
export const fda = wire("fda", FEEDS.fda, { openArticle: true, keep: (i) => /approv|clear|authoriz|reject/i.test(i.title) });
