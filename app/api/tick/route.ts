import { revalidatePath } from "next/cache";
import { env, redactSecrets } from "@/lib/config/env";
import { tick } from "@/lib/jobs/scheduler";
import { syncDemoClock } from "@/lib/ops/clock";
import { bearerOk, deny } from "@/lib/ops/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: Request) {
  const secret = env().CRON_SECRET;
  if (!bearerOk(req, secret)) return deny(secret);
  try {
    await syncDemoClock();
    const r = await tick({ source: req.headers.get("x-tick-source") ?? (req.headers.get("user-agent")?.includes("vercel-cron") ? "vercel" : "unknown") });
    if (r.ran.some((x) => !["costs", "heartbeat"].includes(x.job))) revalidatePath("/", "layout");
    return Response.json(r, { status: r.ok ? 200 : 207 });
  } catch (e) {
    const error = redactSecrets(e instanceof Error ? e.message : String(e));
    console.error("[tick]", error);
    return Response.json({ ok: false, error }, { status: 500 });
  }
}
export const POST = handle;
export const GET = handle; // Vercel Cron sends GET
