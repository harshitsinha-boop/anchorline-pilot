import { isMock } from "../config/env";
import { mockStories } from "../mock/world";
import { uaFor } from "./http";
export interface LinkResult { status: number | null; ok: boolean | null; note?: string }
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
