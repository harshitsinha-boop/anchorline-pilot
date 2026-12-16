/**
 * The owner runs this: it finds the keys in a PDF or text file, tries each one against its own service with a harmless
 * call, and says which work. Keys are shown by their last four characters only.
 *   npm run check-keys -- "~/Downloads/keys.pdf"          test only
 *   npm run check-keys -- "~/Downloads/keys.pdf" --save   also fill the blank lines in .env.local with the ones that work
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { redactSecrets } from "../lib/config/env";
import { connect } from "../lib/db/connect";
import { askGemini } from "../lib/llm/gemini";

const tail = (k: string) => `…${k.slice(-4)}`;
const uniq = (a: string[]) => [...new Set(a)];
const say = (ok: boolean | null, name: string, note: string) => console.log(`  ${ok === null ? "NOTE" : ok ? "WORKS" : "FAILS"}`.padEnd(9) + name.padEnd(26) + note);
const why = (e: unknown) => redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 170);

function read(file: string): string {
  if (!/\.pdf$/i.test(file)) return fs.readFileSync(file, "utf8");
  // PDFKit is part of macOS, so nothing has to be installed or uploaded.
  const js = 'function run(a){ObjC.import("PDFKit");const d=$.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0]));if(d.isNil())throw new Error("could not open the PDF");return ObjC.unwrap(d.string)||""}';
  return execFileSync("osascript", ["-l", "JavaScript", "-e", js, file], { encoding: "utf8" });
}
/** A long key can wrap in a PDF, so each line is also read joined to the one or two after it. */
export function find(text: string, rx: RegExp): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const hits: string[] = [];
  lines.forEach((l, i) => { for (const s of [l, l + (lines[i + 1] ?? ""), l + (lines[i + 1] ?? "") + (lines[i + 2] ?? "")]) for (const m of s.matchAll(rx)) if (m.index < l.length) hits.push(m[1] ?? m[0]); });
  return uniq(hits);
}
/** Tokens with no telltale prefix are only tried where the file names the service, so no key is sent to the wrong company. */
function near(text: string, label: RegExp, rx: RegExp, lines = 5): string[] {
  const ls = text.split(/\r?\n/);
  return uniq(ls.flatMap((l, i) => (label.test(l) ? find(ls.slice(i, i + lines).join("\n"), rx) : [])));
}
async function get(url: string, headers: Record<string, string>): Promise<unknown> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`answered ${r.status}${r.status === 401 || r.status === 403 ? " (not accepted)" : ""}`);
  return r.json();
}
/** Several readings of one wrapped key share a beginning; only one of them can be right. */
const groups = (ks: string[]) => { const g = new Map<string, string[]>(); for (const k of ks) g.set(k.slice(0, 14), [...(g.get(k.slice(0, 14)) ?? []), k]); return [...g.values()]; };

async function main(): Promise<void> {
  const args = process.argv.slice(2), save = args.find((a) => a.startsWith("--save")), target = save?.split("=")[1] ?? ".env.local", file = args.find((a) => !a.startsWith("--"))?.replace(/^~/, os.homedir());
  if (!file) throw new Error('Give the file, for example: npm run check-keys -- "~/Downloads/keys.pdf"');
  const text = read(file);
  if (text.trim().length < 20) throw new Error("No text could be read. If the PDF is a picture of the keys, they must be copied by hand");
  const good: Record<string, string> = {};
  const keep = (name: string, v: string) => { good[name] ??= v; };
  const first = async (ks: string[], f: (k: string) => Promise<string>): Promise<{ k: string; note?: string; err?: unknown }> => { let err: unknown; for (const k of ks) try { return { k, note: await f(k) }; } catch (e) { err ??= e; } return { k: ks[0]!, err }; };
  const each = async (title: string, ks: string[], name: string, f: (k: string) => Promise<string>) => {
    console.log(`\n${title}`);
    if (!ks.length) return say(null, "none found in the file", "");
    for (const g of groups(ks)) { const r = await first(g, f); if (r.note !== undefined) keep(name, r.k); say(r.note !== undefined, `key ${tail(r.k)}`, r.note ?? why(r.err)); }
  };

  await each("Gemini", find(text, /(?:AIza[\w-]{35}|AQ\.[\w.-]{20,})/g), "GEMINI_API_KEY", async (k) => {
    process.env.GEMINI_API_KEY = k;
    for (const model of ["gemini-3.5-flash-lite", "gemini-4-hydrogen"]) await askGemini({ model, prompt: "Reply with the word OK.", effort: "low", maxTokens: 500, timeoutMs: 30_000 });
    return "both models answer";
  });
  delete process.env.GEMINI_API_KEY;

  console.log("\nAlpaca (paper)");
  const ids = find(text, /\b(PK[A-Z0-9]{16,30})(?![A-Za-z0-9])/g);
  const secrets = near(text, /alpaca|secret|\bPK[A-Z0-9]{16}/i, /(?<![\w-])([A-Za-z0-9]{38,48})(?![\w-])/g, 6).filter((s) => !/^PK[A-Z0-9]+$/.test(s));
  if (!ids.length || !secrets.length) say(null, !ids.length ? "no key starting with PK" : "no secret found", "");
  for (const g of groups(ids)) {
    let done = false, err: unknown;
    for (const id of g) for (const s of secrets) if (!done) try {
      const h = { "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": s };
      const a = (await get("https://paper-api.alpaca.markets/v2/account", h)) as { status: string; equity: string };
      const o = (await get("https://paper-api.alpaca.markets/v2/orders?status=all&limit=1", h)) as unknown[];
      done = true;
      if (!good.ALPACA_API_KEY_ID) { keep("ALPACA_API_KEY_ID", id); keep("ALPACA_API_SECRET_KEY", s); }
      say(true, `key ${tail(id)}`, `${a.status}, $${Number(a.equity).toLocaleString("en-US")}, ${o.length ? "HAS OLD ORDERS: use a fresh paper account" : "unused"}`);
    } catch (e) { err ??= e; }
    if (!done && secrets.length) say(false, `key ${tail(g[0]!)}`, why(err));
  }

  await each("AgentMail", find(text, /\bam_[\w-]{20,}/g), "AGENTMAIL_API_KEY", async (k) => {
    const r = (await get("https://api.agentmail.to/v0/inboxes", { authorization: `Bearer ${k}` })) as { inboxes?: { inbox_id?: string }[] };
    const ids = (r.inboxes ?? []).flatMap((i) => i.inbox_id ?? []);
    if (ids.length === 1) keep("AGENTMAIL_INBOX_ID", ids[0]!); // with several, the owner chooses
    return `inboxes: ${ids.join(", ") || "none yet"}`;
  });
  const hooks = find(text, /whsec_[A-Za-z0-9+/=]{20,}/g).sort((a, b) => a.length - b.length);
  if (hooks[0]) { keep("AGENTMAIL_WEBHOOK_SECRET", hooks[0]); say(null, `webhook secret ${tail(hooks[0])}`, "found; only a real email can prove it"); } else say(null, "no webhook secret found", "it starts with whsec_");

  console.log("\nSupabase database");
  const dbs = find(text, /postgres(?:ql)?:\/\/[^\s"'<>]+/g).filter((u) => /\/postgres(\?\S*)?$/.test(u));
  if (!dbs.length) say(null, "none found in the file", "it starts with postgres");
  for (const u of dbs) {
    if (/YOUR-PASSWORD|\[|\]/.test(u)) { say(false, "connection string", "put the password in place of [YOUR-PASSWORD]"); continue; }
    try {
      const c = connect(u, 1);
      try {
        const [r] = await c<{ n: number }[]>`select count(*)::int as n from pg_tables where schemaname = 'public'`;
        const ok = new URL(u).port === "6543";
        if (ok) keep("DATABASE_URL", u);
        say(true, `port ${new URL(u).port || "5432"}`, `${r!.n} tables${ok ? "" : "; the app needs the port 6543 string"}`);
      } finally { await c.end({ timeout: 3 }); }
    } catch (e) { say(false, "connection string", why(e)); }
  }

  await each("Finnhub (optional)", near(text, /finnhub/i, /(?<![\w-])([a-z0-9]{20,40})(?![\w-])/g), "FINNHUB_API_KEY", async (k) => { await get("https://finnhub.io/api/v1/quote?symbol=AAPL", { "X-Finnhub-Token": k }); return "answers"; });

  if (!save) { console.log("\nNothing was saved. Add --save to fill the blank lines in .env.local with the keys that work."); return; }
  let out = fs.readFileSync(target, "utf8");
  const put: string[] = [];
  for (const [k, v] of Object.entries(good)) {
    const blank = new RegExp(`^(?:# ?)?${k}=[ \\t]*$`, "m");
    if (blank.test(out)) { out = out.replace(blank, () => `${k}=${v}`); put.push(k); } // a filled line is never overwritten
  }
  fs.writeFileSync(target, out, { mode: 0o600 });
  console.log(`\nSaved to ${target}: ${put.join(", ") || "nothing new"}`);
}
main().then(() => process.exit(0), (e) => { console.error(why(e)); process.exit(1); });
