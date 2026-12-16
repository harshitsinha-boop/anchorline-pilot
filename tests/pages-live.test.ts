import { afterEach, expect, it, vi } from "vitest";
import { AlpacaBroker } from "@/lib/broker/alpaca";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("asks for the calendar in a way saved pages allow, and for everything else fresh", async () => {
  vi.stubEnv("ALPACA_API_KEY_ID", "k"); vi.stubEnv("ALPACA_API_SECRET_KEY", "s");
  const f = vi.fn(async (url: string, _i: RequestInit & { next?: { revalidate?: number } }) => new Response(JSON.stringify(url.includes("calendar") ? [{ date: "2026-12-16", open: "09:30", close: "16:00" }] : { is_open: true })));
  vi.stubGlobal("fetch", f);
  const b = new AlpacaBroker();
  await b.getSessions("2026-12-16", "2026-12-16"); await b.isOpen();
  expect(f.mock.calls[0]![1].cache).toBeUndefined(); expect(f.mock.calls[0]![1].next).toEqual({ revalidate: 3600 });
  expect(f.mock.calls[1]![1].cache).toBe("no-store"); expect(f.mock.calls[1]![1].next).toBeUndefined();
});
