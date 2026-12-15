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
/** Quotes must come from the saved text. Whitespace and typographic quotes are the only differences allowed. */
export function quoteInText(quote: string, text: string): boolean {
  const norm = (s: string) => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
  const q = norm(quote).replace(/^["']|["'.…]$/g, "");
  return q.length >= 12 && norm(text).includes(q);
}
