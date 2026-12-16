import { env } from "../config/env";
import type { AuthResults } from "../db/schema";
import type { InMessage } from "./mailer";
import { now } from "../time/clock";

/** A second address for the team's own tests. It needs an end time, and after that moment it is a stranger like any other. */
export function testSender(): { address: string; until: Date } | null {
  const e = env();
  if (!e.TEST_SENDER?.includes("@") || !e.TEST_SENDER_UNTIL) return null;
  const until = new Date(e.TEST_SENDER_UNTIL);
  return now() < until ? { address: e.TEST_SENDER.trim().toLowerCase(), until } : null;
}
export const controlAddresses = (): string[] => [...new Set([env().CONTROL_SENDER.trim().toLowerCase(), ...(testSender() ? [testSender()!.address] : [])])];

/** The real address in a From header. A display name proves nothing, and two addresses in one header prove less. */
export function parseAddress(raw: string): { address: string; display: string } | null {
  const angled = [...raw.matchAll(/<([^<>\s]+@[^<>\s]+)>/g)].map((m) => m[1]!);
  const bare = angled.length ? angled : [...raw.matchAll(/[^\s<>",;:()]+@[^\s<>",;:()]+/g)].map((m) => m[0]);
  if (bare.length !== 1) return null;
  if (angled.length === 1 && /,\s*[^\s<>,]+@[^\s<>,]+/.test(raw.slice(raw.lastIndexOf(">") + 1))) return null;
  return { address: bare[0]!.toLowerCase(), display: raw.replace(/<[^>]*>/, "").replace(/"/g, "").trim() };
}
const domainOf = (a: string) => a.split("@")[1] ?? "";
const aligned = (d: string | undefined, from: string) => !d || d === from || from.endsWith(`.${d}`) || d.endsWith(`.${from}`);
/**
 * pass: a mechanism vouches for the sender's domain. fail: the provider rejected it, or DMARC failed with nothing else
 * in support. unverified: no verdict either way, so anything that loosens control needs a code sent to the real address.
 */
export function judgeAuth(m: Pick<InMessage, "auth" | "labels" | "from">): AuthResults {
  const a = m.auth ?? {};
  const from = domainOf(parseAddress(m.from)?.address ?? "");
  const base = { spf: a.spf, dkim: a.dkim, dmarc: a.dmarc };
  if (m.labels.some((l) => l === "unauthenticated" || l === "blocked")) return { ...base, verdict: "fail", note: "the mail provider could not authenticate the sender" };
  if (a.dmarc === "pass" || a.spf === "pass" || (a.dkim === "pass" && aligned(a.dkimDomain, from))) return { ...base, verdict: "pass" };
  if (a.dmarc === "fail" || a.spf === "fail" || a.dkim === "fail") return { ...base, verdict: "fail", note: "SPF, DKIM or DMARC failed" };
  return { ...base, verdict: "unverified", note: "no authentication result was available" };
}
export type SenderVerdict = { control: true; auth: AuthResults; address: string } | { control: false; auth: AuthResults; address: string; why: string };
export function checkSender(m: InMessage): SenderVerdict {
  const auth = judgeAuth(m);
  const may = controlAddresses();
  const p = parseAddress(m.from);
  if (!p) return { control: false, auth, address: m.from.slice(0, 200), why: "the From header does not hold exactly one address" };
  if (!may.includes(p.address)) return { control: false, auth, address: p.address, why: /karthik|anchorline/i.test(p.display) || may.some((x) => p.display.toLowerCase().includes(x)) ? "the display name claims to be Karthik but the address is not the control address" : "not the control address" };
  if (auth.verdict === "fail") return { control: false, auth, address: p.address, why: `it claims the control address but failed authentication (${auth.note})` };
  const other = m.replyTo.map((r) => parseAddress(r)?.address).find((r) => r !== p.address);
  if (other !== undefined && m.replyTo.length) return { control: false, auth, address: p.address, why: "its Reply-To points to a different address" };
  return { control: true, auth, address: p.address };
}

/** Keeps only what the sender typed, without the quoted history below it. */
export function stripQuoted(text: string): string {
  const out: string[] = [];
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*>/.test(line)) continue;
    if (/^\s*On .{5,200}(wrote:|<[^>]+@[^>]+>)\s*$/.test(line) || /^\s*-{2,}\s*(Original|Forwarded) message\s*-{2,}/i.test(line) || /^_{10,}$/.test(line.trim()) || /^\s*From:\s.+@/.test(line)) break;
    if (/^--\s*$/.test(line)) break; // signature
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
