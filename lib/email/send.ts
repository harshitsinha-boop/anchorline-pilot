import { and, eq, gte, sql } from "drizzle-orm";
import { env, isMock, redactSecrets } from "../config/env";
import { LIMITS } from "../config/rules";
import { getDb } from "../db";
import { emails } from "../db/schema";
import { now } from "../time/clock";
import { etDate, etToUtc } from "../time/et";
import { controlAddresses } from "./auth";
import { renderBlocks, type Block, type Inline } from "./html";
import { getMailer } from "./mailer";

/** Nothing is ever sent anywhere but these configured addresses, whatever an email or a model asks for. */
export const allowedRecipients = () => [...new Set([env().REPORT_TO, ...controlAddresses()].map((x) => x.trim().toLowerCase()))];
export function assertRecipient(to: string): void { if (!allowedRecipients().includes(to.trim().toLowerCase())) throw new Error("refused: recipient is not REPORT_TO or CONTROL_SENDER"); }
export const base = () => env().APP_BASE_URL.replace(/\/$/, "");
export const FOOTER = (): Inline[] => ["Paper trading with no real money. A learning exercise; nothing here is investment advice. ", { text: "Dashboard", href: base() }, " · ", { text: "How to verify", href: `${base()}/verify` }];

export async function sendEmail(o: { to: string; subject: string; blocks: Block[]; kind: string; inReplyTo?: string; title?: string }): Promise<{ id: number; messageId: string }> {
  assertRecipient(o.to);
  const r = renderBlocks(o.title ?? o.subject, isMock() ? "Demonstration data. No real market, news or account." : null, o.blocks, FOOTER());
  const text = redactSecrets(r.text), html = redactSecrets(r.html), subject = redactSecrets(o.subject).replace(/[\r\n]+/g, " ");
  const m = getMailer();
  const sent = await m.send({ to: o.to, subject, text, html, inReplyTo: o.inReplyTo });
  const [row] = await (await getDb()).insert(emails).values({ direction: "out", messageId: sent.messageId, threadId: sent.threadId, fromAddr: m.address(), toAddr: o.to, subject, text, html, kind: o.kind, receivedAt: now(), handledAt: now() }).returning();
  return { id: row!.id, messageId: sent.messageId };
}
/** Stops two automatic mailboxes from answering each other for ever. */
export async function replyAllowed(to: string): Promise<boolean> {
  const [r] = await (await getDb()).select({ n: sql<number>`count(*)::int` }).from(emails).where(and(eq(emails.direction, "out"), eq(emails.kind, "reply"), eq(emails.toAddr, to), gte(emails.receivedAt, etToUtc(etDate(now()), "00:00"))));
  return (r?.n ?? 0) < LIMITS.replyMaxPerDay;
}
