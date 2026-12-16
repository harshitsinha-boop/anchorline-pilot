import { createHash } from "node:crypto";
import { LIMITS } from "../config/rules";

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…", reg: "®", trade: "™" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") { const n = e[1]?.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
    return ENT[e.toLowerCase()] ?? m;
  });
}
export function htmlToText(html: string): string {
  return decodeEntities(html.replace(/<(script|style|head|ix:header)[\s\S]*?<\/\1>/gi, " ").replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[ \t ​]+/g, " ").replace(/ *\n[\s\n]*/g, "\n").trim();
}
export const excerptOf = (text: string) => text.slice(0, LIMITS.excerptMaxChars).trim();
export const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** "(NYSE: ABC)" and "(Nasdaq: ABC)" tags, as used in press releases. */
export function tickersInText(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\(?\b(?:NYSE(?:\s+(?:American|Arca|MKT))?|NASDAQ(?:\s*(?:GS|GM|CM))?|Nasdaq(?:GS|GM|CM)?|Cboe(?:\s+BZX)?)\s*(?:Global Select Market|Global Market|Capital Market)?\s*[:：]\s*["“]?([A-Z]{1,5}(?:\.[A-Z])?)\b/g)) out.add(m[1]!);
  return [...out];
}
const STOP = new Set("the a an and or of to in on for with by from at as its it is are be has have says said new inc corp co ltd plc company announces announced reports reported today after amid over up".split(" "));
const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)));
/** Share of the shorter title's meaningful words found in the other one. */
export function similarity(a: string, b: string): number {
  const x = tokens(a), y = tokens(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n++;
  return n / Math.min(x.size, y.size);
}
/** The release itself, without menus and footers, on the sites whose layout we know. */
export const articleBody = (page: string): string | undefined => /<section[^>]*release-body[\s\S]*?<\/section>/i.exec(page)?.[0] ?? /<article[\s\S]*?<\/article>/i.exec(page)?.[0] ?? /<div[^>]*(?:main-body|article-body|bw-release)[\s\S]*<\/div>/i.exec(page)?.[0];
/** English prose is full of these words; a translation inside an English site's frame is not. */
export function looksEnglish(text: string): boolean {
  const w = text.toLowerCase().match(/[a-zà-ÿ']+/g) ?? [];
  return w.length < 40 || w.filter((x) => /^(the|of|and|to|in|for|with|is|that|on)$/.test(x)).length / w.length >= 0.1;
}
const plain = (s: string) => ` ${s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim()} `;
const COMMON = new Set("american united first national general global international new north south west east advanced applied universal royal bank capital energy health".split(" "));
/** Tickers repeat across countries: TSCO is Tesco in London and Tractor Supply in New York. The text must name the US company. */
export function namesCompany(text: string, name: string, ticker: string): boolean {
  if (tickersInText(text).includes(ticker)) return true;
  const w = plain(name).trim().split(" ").filter((x) => x && x !== "the");
  const lead = COMMON.has(w[0] ?? "") || (w[0]?.length ?? 0) < 3 ? w.slice(0, 2).join(" ") : w[0];
  return !!lead && plain(text.replace(/['’]s\b/g, "")).includes(` ${lead.replace(/s$/, "")}`);
}
/** Share of a headline's meaningful words that appear in a page. */
export function coverage(title: string, page: string): number {
  const x = tokens(title), y = tokens(page);
  return x.size ? [...x].filter((w) => y.has(w)).length / x.size : 0;
}
/** Quotes must come from the saved text. Whitespace and typographic quotes are the only differences allowed. */
export function quoteInText(quote: string, text: string): boolean {
  const norm = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
  const q = norm(quote).replace(/^["']|["'.…]$/g, "");
  return q.length >= 12 && norm(text).includes(q);
}
