import { revalidatePath } from "next/cache";
import { env } from "@/lib/config/env";
import { countDemoRows, wipeDemoRows } from "@/lib/db";
import { bearerOk, deny } from "@/lib/ops/auth";
export const dynamic = "force-dynamic";
export async function POST(req: Request) {
  const secret = env().ADMIN_TOKEN;
  if (!bearerOk(req, secret)) return deny(secret);
  const before = await countDemoRows();
  await wipeDemoRows();
  revalidatePath("/", "layout");
  return Response.json({ ok: true, removed: before, left: await countDemoRows() });
}
