import { env } from "@/lib/config/env";
import { runDoctor } from "@/lib/ops/doctor";
import { pipelineDryRun } from "@/lib/ops/selftest";
import { bearerOk, deny } from "@/lib/ops/auth";
import { syncDemoClock } from "@/lib/ops/clock";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
/** Every service plus a full dry run from news to risk gate. It has no way to place an order. */
export async function POST(req: Request) {
  const secret = env().ADMIN_TOKEN;
  if (!bearerOk(req, secret)) return deny(secret);
  await syncDemoClock();
  const [services, pipeline] = [await runDoctor(), await pipelineDryRun()];
  return Response.json({ ok: services.every((s) => s.ok !== false) && pipeline.every((s) => s.ok !== false), ordersPlaced: 0, services, pipeline });
}
