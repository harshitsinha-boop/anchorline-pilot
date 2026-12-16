import { isMock } from "../config/env";
import { mockStories } from "../mock/world";
import { uaFor } from "./http";
import { articleBody, coverage, htmlToText, looksEnglish } from "./text";
export interface LinkResult { status: number | null; ok: boolean | null; note?: string; text?: string; url?: string }
const PAYWALLED = /(^|\.)(wsj|ft|bloomberg|barrons|nytimes|economist|seekingalpha|marketwatch|theinformation|investors|washingtonpost)\.com$/i;
/**
 * ok=true opens for anyone; ok=false is broken or paywalled; ok=null means the site refuses automated checks (403/429),
 * so a person can probably open it but we could not prove it. Those are used only if no proven link exists.
 */
export async function checkLink(url: string): Promise<LinkResult> {
  let u: URL;
  try { u = new URL(url); } catch { return { status: null, ok: false, note: "not a valid address" }; }
  if (!/^https?:$/.test(u.protocol)) return { status: null, ok: false, note: "not a web address" };
  if (isMock()) { const ok = mockStories().find((s) => s.url === url)?.linkOk ?? false; return { status: ok ? 200 : 402, ok, note: ok ? undefined : "paywalled" }; }
  if (PAYWALLED.test(u.hostname)) return { status: null, ok: false, note: "known paywall" };
  for (const method of ["HEAD", "GET"] as const) {
    try {
      const r = await fetch(url, { method, redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(7000), headers: { "user-agent": uaFor(url), ...(method === "GET" ? { range: "bytes=0-2047" } : {}) } });
      await r.body?.cancel();
      if (r.ok) return /\/(login|signin|subscribe)\b/i.test(r.url) ? { status: r.status, ok: false, note: "redirects to a login" } : { status: r.status, ok: true };
      if (method === "HEAD") continue; // some servers only answer GET
      if (r.status === 403 || r.status === 429) return { status: r.status, ok: null, note: "site blocks automated checks" };
      return { status: r.status, ok: false, note: `answered ${r.status}` };
    } catch { if (method === "GET") return { status: null, ok: null, note: "no answer in time" }; }
  }
  return { status: null, ok: null };
}

/** The big press-release sites are free to read but refuse cloud servers. Their addresses spell out the headline, so that is compared instead. */
const OPEN_WIRE = /(^|\.)(globenewswire|prnewswire|businesswire)\.com$/i;
/** A story has its own address: a long headline slug or an article number. "/industry/health" is a list that changes daily. */
export function isStoryAddress(url: string): boolean {
  try { return new URL(url).pathname.split("/").some((p) => (p.match(/[-_]/g)?.length ?? 0) >= 3 || /\d{5,}/.test(p)); } catch { return false; }
}
/**
 * For links that arrive through a news feed: the page must open, be in English and carry this headline.
 * Feeds often point at list pages, translations or a different article, and a person checking the trade would find nothing.
 */
export async function checkStory(url: string, title: string): Promise<LinkResult> {
  if (isMock()) return checkLink(url);
  const forwarder = /(^|\.)finnhub\.io$/i.test(new URL(url).hostname); // sends the reader on to the publisher
  if (!forwarder && !isStoryAddress(url)) return { status: null, ok: false, note: "a list page, not one story" };
  if (PAYWALLED.test(new URL(url).hostname)) return { status: null, ok: false, note: "known paywall" };
  try {
    const r = await fetch(url, { redirect: "follow", cache: "no-store", signal: AbortSignal.timeout(9000), headers: { "user-agent": uaFor(url) } });
    if ((r.status === 403 || r.status === 429) && OPEN_WIRE.test(new URL(url).hostname) && !/\/(?!en\/)[a-z]{2}\//.test(new URL(url).pathname) && coverage(title, new URL(url).pathname.replace(/[-/]/g, " ")) >= 0.5) { await r.body?.cancel(); return { status: r.status, ok: null, note: "site blocks automated checks" }; }
    if (!r.ok) { await r.body?.cancel(); return { status: r.status, ok: false, note: `could not be confirmed, answered ${r.status}` }; }
    if (/\/(login|signin|subscribe)\b/i.test(r.url)) { await r.body?.cancel(); return { status: r.status, ok: false, note: "redirects to a login" }; }
    if (forwarder && (!r.url || new URL(r.url).hostname.endsWith("finnhub.io") || !isStoryAddress(r.url) || PAYWALLED.test(new URL(r.url).hostname))) { await r.body?.cancel(); return { status: r.status, ok: false, note: "does not lead to one open story" }; }
    const page = await r.text();
    const lang = /<html[^>]*\slang=["']?([a-z]{2})/i.exec(page)?.[1]?.toLowerCase();
    if (lang && lang !== "en") return { status: r.status, ok: false, note: "not in English" };
    const body = articleBody(page), story = body ? htmlToText(body) : null;
    if (story && !looksEnglish(story)) return { status: r.status, ok: false, note: "not in English" };
    const head = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] ?? "";
    return coverage(title, `${head} ${story ?? htmlToText(page)}`) >= 0.6 ? { status: r.status, ok: true, ...(forwarder ? { url: r.url } : {}), ...(story && story.length > 300 ? { text: story } : {}) } : { status: r.status, ok: false, note: "the page does not carry this story" };
  } catch { return { status: null, ok: false, note: "no answer in time" }; }
}
