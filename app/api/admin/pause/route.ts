import { revalidatePath } from "next/cache";
import { env } from "@/lib/config/env";
import { bearerOk, deny } from "@/lib/ops/auth";
import { addRuleVersion, getRules } from "@/lib/rules";
export const dynamic = "force-dynamic";
/** The owner's emergency switch, for when email is down. It can only stop trading; starting again takes an email from Karthik. */
export async function POST(req: Request) {
  const secret = env().ADMIN_TOKEN;
  if (!bearerOk(req, secret)) return deny(secret);
  const cur = await getRules();
  const v = cur.rules.trading_paused ? cur : await addRuleVersion({ trading_paused: true }, { source: "admin", note: "Paused by the operator" });
  revalidatePath("/", "layout");
  return Response.json({ ok: true, paused: true, ruleVersion: v.version });
}
