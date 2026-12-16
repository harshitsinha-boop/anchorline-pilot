import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { Webhook } from "svix";
import { z } from "zod";
import { env } from "@/lib/config/env";
import { handleEmail, receive } from "@/lib/email/inbound";
import { getMailer } from "@/lib/email/mailer";
import { acquireLease, releaseLease } from "@/lib/jobs/scheduler";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const payload = z.object({ event_type: z.string(), message: z.object({ message_id: z.string(), inbox_id: z.string().optional() }).optional() });

/** AgentMail signs its webhooks with Svix. An unsigned, altered or replayed (over five minutes old) request is refused. */
export async function POST(req: Request) {
  const secret = env().AGENTMAIL_WEBHOOK_SECRET;
  if (!secret) return Response.json({ ok: false, error: "not configured" }, { status: 503 });
  const body = await req.text();
  let raw: unknown;
  try {
    new Webhook(secret).verify(body, { "svix-id": req.headers.get("svix-id") ?? "", "svix-timestamp": req.headers.get("svix-timestamp") ?? "", "svix-signature": req.headers.get("svix-signature") ?? "" });
    raw = JSON.parse(body); // verify() only throws or returns; it does not hand back the content
  } catch { return Response.json({ ok: false, error: "bad signature" }, { status: 401 }); }
  const p = payload.safeParse(raw);
  if (!p.success || !p.data.event_type.startsWith("message.received") || !p.data.message) return Response.json({ ok: true, ignored: true });
  if (p.data.message.inbox_id && p.data.message.inbox_id !== getMailer().address()) return Response.json({ ok: true, ignored: true });

  // The webhook only says that something arrived. The message itself is read back from AgentMail.
  const m = await getMailer().get(p.data.message.message_id);
  const row = m ? await receive(m) : null;
  if (row) after(async () => {
    // Waits its turn behind a running tick, so two processes never trade at once. If it never gets one, the next tick handles the email.
    const holder = randomUUID();
    for (let i = 0; i < 20; i++) {
      if (await acquireLease(holder)) { try { await handleEmail(row); revalidatePath("/", "layout"); } catch (e) { console.error("[inbound]", e); } finally { await releaseLease(holder); } return; }
      await new Promise((r) => setTimeout(r, 3000));
    }
  });
  return Response.json({ ok: true, stored: !!row });
}
