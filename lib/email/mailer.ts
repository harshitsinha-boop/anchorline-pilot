import { AgentMailClient } from "agentmail";
import { env, isMock } from "../config/env";
import { kvGet, kvSet } from "../db";
import { hash } from "../mock/world";
import { now } from "../time/clock";

export interface InMessage {
  messageId: string; threadId: string | null; from: string; to: string[]; replyTo: string[]; subject: string; text: string; labels: string[];
  auth: { spf?: string; dkim?: string; dmarc?: string; dkimDomain?: string } | null; autoReply: boolean; receivedAt: string;
}
export interface OutMessage { to: string; subject: string; text: string; html: string; inReplyTo?: string }
export interface Mailer {
  readonly name: "agentmail" | "mock";
  address(): string;
  list(after: Date): Promise<InMessage[]>;
  get(messageId: string): Promise<InMessage | null>;
  send(m: OutMessage): Promise<{ messageId: string; threadId: string | null }>;
}

class AgentMail implements Mailer {
  readonly name = "agentmail" as const;
  private c = new AgentMailClient({ apiKey: env().AGENTMAIL_API_KEY! });
  private inbox = env().AGENTMAIL_INBOX_ID!;
  address() { return this.inbox; }
  async list(after: Date): Promise<InMessage[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    do {
      // Spam and unauthenticated mail is fetched too, so that everything that arrived can be shown on /inbox.
      const r = await this.c.inboxes.messages.list(this.inbox, { after, limit: 50, ascending: true, includeSpam: true, includeUnauthenticated: true, includeBlocked: true, pageToken });
      ids.push(...r.messages.filter((m) => !m.labels.includes("sent")).map((m) => m.messageId));
      pageToken = r.nextPageToken;
    } while (pageToken && ids.length < 200);
    return (await Promise.all(ids.map((i) => this.get(i)))).filter((x): x is InMessage => !!x);
  }
  async get(id: string): Promise<InMessage | null> {
    const m = await this.c.inboxes.messages.get(this.inbox, id);
    if (m.labels.includes("sent")) return null;
    const a = m.authenticationResults;
    const h = Object.fromEntries(Object.entries(m.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    return {
      messageId: m.messageId, threadId: m.threadId, from: m.from, to: m.to, replyTo: m.replyTo ?? [], subject: m.subject ?? "(no subject)", text: m.extractedText ?? m.text ?? (m.html ?? "").replace(/<[^>]+>/g, " "), labels: m.labels,
      auth: a ? { spf: a.spf, dkim: a.dkim, dmarc: a.dmarc, dkimDomain: a.dkimDomain } : null, autoReply: /auto-(replied|generated)/i.test(h["auto-submitted"] ?? ""), receivedAt: new Date(m.timestamp).toISOString(),
    };
  }
  async send(m: OutMessage) {
    const body = { to: [m.to], text: m.text, html: m.html };
    // "to" is always explicit, so a Reply-To header on the incoming mail can never redirect an answer.
    const r = m.inReplyTo ? await this.c.inboxes.messages.reply(this.inbox, m.inReplyTo, body) : await this.c.inboxes.messages.send(this.inbox, { ...body, subject: m.subject });
    return { messageId: r.messageId, threadId: r.threadId };
  }
}
/** Mock mail: incoming messages come from a list the simulator fills; outgoing ones are only stored. */
class MockMail implements Mailer {
  readonly name = "mock" as const;
  address() { return "pilot@mock.invalid"; }
  async list(after: Date) { return ((await kvGet<InMessage[]>("mock_inbox")) ?? []).filter((m) => new Date(m.receivedAt) > after && new Date(m.receivedAt) <= now()); }
  async get(id: string) { return ((await kvGet<InMessage[]>("mock_inbox")) ?? []).find((m) => m.messageId === id) ?? null; }
  async send(m: OutMessage) { const n = ((await kvGet<number>("mock_mail_seq")) ?? 0) + 1; await kvSet("mock_mail_seq", n); return { messageId: `<mock-out-${n}-${Math.floor(hash(m.subject + n) * 1e6)}@mock.invalid>`, threadId: m.inReplyTo ?? null }; }
}
let inst: Mailer | null = null;
export const getMailer = (): Mailer => (inst ??= isMock() ? new MockMail() : new AgentMail());
export const resetMailer = () => { inst = null; };
export async function mockDeliver(m: Partial<InMessage> & Pick<InMessage, "from" | "subject" | "text" | "receivedAt">): Promise<InMessage> {
  if (!isMock()) throw new Error("mockDeliver is for mock mode only");
  const box = (await kvGet<InMessage[]>("mock_inbox")) ?? [];
  const full: InMessage = { messageId: `<mock-in-${box.length + 1}@mock.invalid>`, threadId: null, to: ["pilot@mock.invalid"], replyTo: [], labels: ["received"], auth: { spf: "pass", dkim: "pass", dmarc: "pass" }, autoReply: false, ...m };
  await kvSet("mock_inbox", [...box, full]);
  return full;
}
