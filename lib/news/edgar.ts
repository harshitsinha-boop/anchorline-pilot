import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { env } from "../config/env";
import { FEEDS } from "../config/sources";
import { kvGet, kvSet } from "../db";
import { sleep } from "../broker/alpaca";
import { getJson, getText } from "./http";
import { decodeEntities, excerptOf, htmlToText } from "./text";
import type { NewsSource, RawItem, SourceResult } from "./types";

const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", processEntities: true, isArray: (n) => n === "entry" || n === "nonDerivativeTransaction" });
export interface EdgarEntry { form: string; name: string; cik: string; role: string; accession: string; url: string; at: Date; items: string[] }

/** The Atom feed of latest filings. Titles look like "8-K - Acme Corp (0000123456) (Filer)". */
export function parseEdgarAtom(body: string): EdgarEntry[] {
  const feed = xml.parse(body) as { feed?: { entry?: { title?: unknown; link?: { "@href"?: string }; summary?: unknown; updated?: string; id?: string }[] } };
  return (feed.feed?.entry ?? []).flatMap((e) => {
    const txt = (v: unknown) => decodeEntities(String(typeof v === "object" && v ? (v as { "#text"?: string })["#text"] ?? "" : v ?? ""));
    const m = /^(\S+(?:\/A)?)\s+-\s+(.*?)\s+\((\d{10})\)\s+\((.*?)\)\s*$/.exec(txt(e.title).trim());
    const acc = /accession-number=([\d-]+)/.exec(String(e.id ?? ""))?.[1];
    const url = e.link?.["@href"];
    if (!m || !acc || !url || !e.updated) return [];
    const items = [...txt(e.summary).matchAll(/Item\s+(\d\.\d{2})/g)].map((x) => x[1]!);
    return [{ form: m[1]!, name: m[2]!, cik: m[3]!, role: m[4]!, accession: acc, url, at: new Date(e.updated), items: [...new Set(items)] }];
  });
}
export const ITEM_NAMES: Record<string, string> = {
  "1.01": "Entry into a Material Definitive Agreement", "1.02": "Termination of a Material Definitive Agreement", "1.03": "Bankruptcy or Receivership", "2.01": "Completion of Acquisition or Disposition of Assets",
  "2.02": "Results of Operations and Financial Condition", "2.05": "Costs Associated with Exit or Disposal Activities", "2.06": "Material Impairments", "3.02": "Unregistered Sales of Equity Securities", "4.02": "Non-Reliance on Previously Issued Financial Statements",
  "5.02": "Departure or Election of Directors or Officers", "7.01": "Regulation FD Disclosure", "8.01": "Other Events",
};
const USEFUL = new Set(Object.keys(ITEM_NAMES));

async function tickerMap(): Promise<Map<string, string>> {
  const key = "sec_tickers";
  const c = await kvGet<{ at: number; map: [string, string][] }>(key);
  if (c && Date.now() - c.at < 86_400_000) return new Map(c.map);
  const raw = z.record(z.string(), z.object({ cik_str: z.number(), ticker: z.string() })).parse(await getJson(FEEDS.secTickers));
  const map = new Map<string, string>();
  for (const r of Object.values(raw)) { const k = String(r.cik_str).padStart(10, "0"); if (!map.has(k)) map.set(k, r.ticker.replace("-", ".")); } // first listed share class is the main one
  await kvSet(key, { at: Date.now(), map: [...map] });
  return map;
}
const gap = () => sleep(150); // under 7 requests a second; SEC allows 10
function requireUa() { if (!env().SEC_USER_AGENT || /<.*>/.test(env().SEC_USER_AGENT!)) throw new Error("SEC_USER_AGENT is not set; SEC needs a name and a contact"); }

async function listSince(base: string, since: Date, form: RegExp): Promise<EdgarEntry[]> {
  const out: EdgarEntry[] = [];
  for (let start = 0; start < 400; start += 100) {
    const page = parseEdgarAtom(await getText(`${base}&start=${start}`));
    out.push(...page.filter((e) => e.at > since && form.test(e.form)));
    if (page.length < 100 || page.some((e) => e.at <= since)) break;
    await gap();
  }
  return out.sort((a, b) => +a.at - +b.at);
}
const folder = (e: EdgarEntry) => `https://www.sec.gov/Archives/edgar/data/${Number(e.cik)}/${e.accession.replaceAll("-", "")}`;
async function files(e: EdgarEntry): Promise<string[]> {
  await gap();
  const j = z.object({ directory: z.object({ item: z.array(z.object({ name: z.string() })) }) }).parse(await getJson(`${folder(e)}/index.json`));
  return j.directory.item.map((i) => i.name);
}
async function seen(key: string, ids: string[]) {
  const old = (await kvGet<string[]>(key)) ?? [];
  return { has: new Set(old), add: () => kvSet(key, [...old, ...ids].slice(-3000)) };
}

export const sec8k: NewsSource = {
  key: "sec_8k",
  async fetchSince(since): Promise<SourceResult> {
    requireUa();
    const map = await tickerMap();
    const list = (await listSince(FEEDS.sec8k, since, /^8-K$/)).filter((e) => map.has(e.cik) && e.items.some((i) => USEFUL.has(i)));
    const items: RawItem[] = [];
    let cursor = since;
    for (const e of list.slice(0, 15)) { // the rest follow on the next tick
      const names = await files(e);
      const ex = names.find((x) => /ex.?-?99.*\.html?$/i.test(x)) ?? names.find((x) => /\.html?$/i.test(x) && !/index|^R\d+/i.test(x));
      let text = "";
      if (ex) { await gap(); text = htmlToText(await getText(`${folder(e)}/${ex}`)); }
      const hint = e.items.filter((i) => USEFUL.has(i)).map((i) => `Item ${i} ${ITEM_NAMES[i]}`).join("; ");
      const head = text.split("\n").map((l) => l.trim()).find((l) => l.length > 35 && l.length < 220 && !/exhibit|securities and exchange|form 8-k|for immediate release/i.test(l));
      items.push({ source: "sec_8k", id: e.accession, url: e.url, title: head ? `${e.name}: ${head}` : `${e.name} files 8-K: ${hint}`, text: excerptOf(`${hint}\n${text}`), tickers: [map.get(e.cik)!], publishedAt: e.at, hint });
      cursor = e.at;
    }
    if (list.length <= 15 && list.length) cursor = list[list.length - 1]!.at;
    return { items, cursor };
  },
};

/** Keeps open-market purchases (code P) only; grants, option exercises and sales say little. */
export function parseForm4(body: string): { symbol: string; owner: string; title: string; shares: number; value: number } | null {
  const d = (xml.parse(body) as { ownershipDocument?: Record<string, unknown> }).ownershipDocument;
  if (!d) return null;
  const v = (o: unknown, ...path: string[]): string => { let c: unknown = o; for (const p of path) c = (c as Record<string, unknown> | undefined)?.[p]; return String((c as { value?: unknown })?.value ?? c ?? ""); };
  const tx = ((d.nonDerivativeTable as { nonDerivativeTransaction?: unknown[] } | undefined)?.nonDerivativeTransaction ?? []).filter((t) => v(t, "transactionCoding", "transactionCode") === "P");
  let shares = 0, value = 0;
  for (const t of tx) { const s = Number(v(t, "transactionAmounts", "transactionShares")), p = Number(v(t, "transactionAmounts", "transactionPricePerShare")); if (s > 0 && p > 0) { shares += s; value += s * p; } }
  const own = Array.isArray(d.reportingOwner) ? d.reportingOwner[0] : d.reportingOwner;
  const symbol = v(d, "issuer", "issuerTradingSymbol").toUpperCase();
  if (!shares || !/^[A-Z.]{1,6}$/.test(symbol)) return null;
  return { symbol, owner: v(own, "reportingOwnerId", "rptOwnerName"), title: v(own, "reportingOwnerRelationship", "officerTitle") || (v(own, "reportingOwnerRelationship", "isDirector").match(/1|true/) ? "Director" : "Insider"), shares, value };
}
export const secForm4: NewsSource = {
  key: "sec_form4",
  async fetchSince(since): Promise<SourceResult> {
    requireUa();
    const all = (await listSince(FEEDS.secForm4, since, /^4$/)).filter((e) => /issuer/i.test(e.role));
    const batch = all.slice(0, 20);
    const s = await seen("seen:sec_form4", batch.map((b) => b.accession));
    const items: RawItem[] = [];
    for (const e of batch) {
      if (s.has.has(e.accession)) continue;
      const name = (await files(e)).find((x) => /\.xml$/i.test(x));
      if (!name) continue;
      await gap();
      const f = parseForm4(await getText(`${folder(e)}/${name}`));
      if (!f || f.value < 100_000) continue;
      const usd = `$${Math.round(f.value).toLocaleString("en-US")}`;
      items.push({ source: "sec_form4", id: e.accession, url: e.url, title: `${e.name}: ${f.title} buys ${usd} of shares in the open market`, text: `Form 4 filed with the SEC. Reporting owner: ${f.owner} (${f.title}). Open-market purchase (transaction code P) of ${f.shares.toLocaleString("en-US")} shares of ${f.symbol} for about ${usd}, an average price of $${(f.value / f.shares).toFixed(2)} per share.`, tickers: [f.symbol], publishedAt: e.at, hint: "Form 4 open-market purchase" });
    }
    await s.add();
    return { items, cursor: batch.length ? batch[batch.length - 1]!.at : since };
  },
};
