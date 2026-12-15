import { createHash, timingSafeEqual } from "node:crypto";
const h = (s: string) => createHash("sha256").update(s).digest();
/** Constant-time check. A missing secret always means "closed", never "open". */
export function bearerOk(req: Request, secret: string | undefined): boolean {
  if (!secret || secret.length < 16) return false;
  const got = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  return !!got && timingSafeEqual(h(got), h(secret));
}
export const deny = (secret: string | undefined) => Response.json({ ok: false, error: secret && secret.length >= 16 ? "unauthorized" : "not configured" }, { status: secret && secret.length >= 16 ? 401 : 503 });
