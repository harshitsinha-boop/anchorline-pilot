import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Webhook } from "svix";
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", () => ({ after: (f: () => Promise<void>) => void f() }));
import { POST as inbound } from "@/app/api/email/inbound/route";
import { POST as selftest } from "@/app/api/admin/selftest/route";
import { POST as pause } from "@/app/api/admin/pause/route";
import { POST as tickRoute } from "@/app/api/tick/route";
import { getBroker } from "@/lib/broker";
import { mockDeliver } from "@/lib/email/mailer";
import { getRules } from "@/lib/rules";
import { fresh } from "./helpers/db";

const SECRET = "test-secret-that-is-long-enough";
const req = (headers: Record<string, string> = {}, body = "{}") => new Request("http://localhost/api", { method: "POST", headers, body });
beforeAll(() => fresh("2026-12-14", "08:30"));
afterEach(() => vi.unstubAllEnvs());
describe("protected addresses", () => {
  it.each([["tick", tickRoute, "CRON_SECRET"], ["selftest", selftest, "ADMIN_TOKEN"], ["pause", pause, "ADMIN_TOKEN"]] as const)("%s needs its own secret", async (_n, route, name) => {
    vi.stubEnv("CRON_SECRET", ""); vi.stubEnv("ADMIN_TOKEN", "");
    expect((await route(req({ authorization: "Bearer " }))).status).toBe(503);
    vi.stubEnv(name, SECRET);
    expect((await route(req())).status).toBe(401); expect((await route(req({ authorization: "Bearer wrong" }))).status).toBe(401);
  });
  it("runs a check with the right secret", async () => { vi.stubEnv("CRON_SECRET", SECRET); const r = await tickRoute(req({ authorization: `Bearer ${SECRET}` })); expect(r.status).toBe(200); expect((await r.json()).ok).toBe(true); });
  it("runs the self-test without placing an order", async () => { vi.stubEnv("ADMIN_TOKEN", SECRET); const n = (await getBroker().getOrders({ status: "all" })).length; const r = await (await selftest(req({ authorization: `Bearer ${SECRET}` }))).json(); expect(r.ordersPlaced).toBe(0); expect(r.pipeline.filter((s: { ok: boolean | null }) => s.ok === false)).toEqual([]); expect((await getBroker().getOrders({ status: "all" })).length).toBe(n); });
  it("pauses, and only pauses", async () => { vi.stubEnv("ADMIN_TOKEN", SECRET); const v = (await getRules()).version; await pause(req({ authorization: `Bearer ${SECRET}` })); await pause(req({ authorization: `Bearer ${SECRET}` })); expect((await getRules()).rules.trading_paused).toBe(true); expect((await getRules()).version).toBe(v + 1); });
});
describe("the email webhook", () => {
  const wh = `whsec_${Buffer.from("0123456789abcdef0123456789abcdef").toString("base64")}`;
  const signed = (body: string, at = new Date()) => ({ "svix-id": "msg_1", "svix-timestamp": String(Math.floor(+at / 1000)), "svix-signature": new Webhook(wh).sign("msg_1", at, body) });
  it("refuses unsigned, altered and replayed calls", async () => {
    vi.stubEnv("AGENTMAIL_WEBHOOK_SECRET", wh);
    const body = JSON.stringify({ event_type: "message.received", message: { message_id: "x" } });
    expect((await inbound(req({}, body))).status).toBe(401);
    expect((await inbound(req(signed(body), body.replace("x", "y")))).status).toBe(401);
    expect((await inbound(req(signed(body, new Date(Date.now() - 600_000)), body))).status).toBe(401);
    expect((await inbound(req(signed(body), body))).status).toBe(200);
  });
  it("stores the email a signed call announces, once", async () => {
    vi.stubEnv("AGENTMAIL_WEBHOOK_SECRET", wh);
    const m = await mockDeliver({ from: "stranger@example.com", subject: "Hello", text: "Hi", receivedAt: new Date("2026-12-14T13:00:00Z").toISOString() });
    const body = JSON.stringify({ event_type: "message.received", message: { message_id: m.messageId, inbox_id: "pilot@mock.invalid" } });
    expect(await (await inbound(req(signed(body), body))).json()).toEqual({ ok: true, stored: true });
    expect(await (await inbound(req(signed(body), body))).json()).toEqual({ ok: true, stored: false });
  });
  it("stays shut without a secret", async () => { vi.stubEnv("AGENTMAIL_WEBHOOK_SECRET", ""); expect((await inbound(req())).status).toBe(503); });
});
