import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { ai, redactSecrets } from "@/lib/config/env";
import { costUsd } from "@/lib/config/prices";
import { getDb, resetDbHandle } from "@/lib/db";
import { llmCalls } from "@/lib/db/schema";
import { callTool } from "@/lib/llm/client";
import { readInteraction } from "@/lib/llm/gemini";

const KEY = "AIzaTestOnlyTestOnlyTestOnlyTestOnly00";
const reply = (text: string, status = "completed") => ({ status, model: "gemini-4-hydrogen", steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text }] }], usage: { total_input_tokens: 1000, total_cached_tokens: 200, total_output_tokens: 50, total_thought_tokens: 150 } });
const ask = () => callTool({ job: "t", tier: "decide", system: "S", prompt: "P", effort: "medium", tool: { name: "r", description: "D", schema: z.object({ n: z.number().max(5) }) }, stub: () => ({ n: 0 }) });
const serve = (...rs: [number, unknown][]) => { const f = vi.fn(async (_u: string, _i: RequestInit) => { const r = rs.shift()!; return new Response(JSON.stringify(r[1]), { status: r[0] }); }); vi.stubGlobal("fetch", f); return f; };

describe("gemini", () => {
  beforeEach(() => { vi.stubEnv("MOCK_MODE", "true"); vi.stubEnv("PGLITE_DIR", "memory"); vi.stubEnv("DATABASE_URL", ""); vi.stubEnv("LLM_STUB", ""); vi.stubEnv("GEMINI_API_KEY", KEY); resetDbHandle(); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("sends the schema, keeps nothing at Google, and puts the key only in a header", async () => {
    const f = serve([200, reply('{"n":3}')]);
    expect((await ask())?.data).toEqual({ n: 3 });
    const [url, init] = f.mock.calls[0]!;
    const body = JSON.parse(String(init.body));
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
    expect(body).toMatchObject({ model: "gemini-4-hydrogen", store: false, response_format: { mime_type: "application/json", schema: { type: "object", required: ["n"] } }, generation_config: { thinking_level: "medium" } });
    expect(url + init.body).not.toContain(KEY);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(KEY);
  });
  it("logs thinking as output and prices cached input apart", async () => {
    serve([200, reply('{"n":3}')]);
    await ask();
    const [row] = await (await getDb()).select().from(llmCalls);
    expect(row).toMatchObject({ model: "gemini-4-hydrogen", inputTokens: 800, outputTokens: 200, cacheReadTokens: 200, estimated: false, ok: true });
    expect(row!.costUsd).toBeCloseTo((800 * 1.5 + 200 * 7.5 + 200 * 0.075) / 1e6, 10);
    expect(costUsd("gemini-3.5-flash-lite", { input: 1e6, output: 1e6 })).toEqual({ usd: 2.8, estimated: false });
  });
  it("asks once more after an invalid or cut-short answer, then gives up with no decision", async () => {
    const f = serve([200, reply('{"n":9}')], [200, reply('{"n":')]);
    expect(await ask()).toBeNull();
    expect(f).toHaveBeenCalledTimes(2);
    serve([200, reply("", "incomplete")], [200, reply('{"n":2}')]);
    expect((await ask())?.data).toEqual({ n: 2 });
  });
  it("retries a busy service once and never retries a bad key", async () => {
    const busy = serve([429, { error: { message: "quota" } }], [200, reply('{"n":1}')]);
    expect((await ask())?.data).toEqual({ n: 1 });
    expect(busy).toHaveBeenCalledTimes(2);
    const bad = serve([403, { error: { message: "denied" } }]);
    expect(await ask()).toBeNull();
    expect(bad).toHaveBeenCalledTimes(1);
  });
  it("is the default, and Claude is used only when it alone has a key", () => {
    expect(ai().name).toBe("Gemini");
    vi.stubEnv("ANTHROPIC_API_KEY", "x"); expect(ai().name).toBe("Gemini");
    vi.stubEnv("GEMINI_API_KEY", ""); expect(ai().name).toBe("Claude");
    vi.stubEnv("ANTHROPIC_API_KEY", ""); expect(ai().name).toBe("Gemini");
  });
  it("keeps Google keys out of any text that leaves the app", () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(redactSecrets(`a ${KEY} b AQ.${"x".repeat(30)} c`)).toBe("a [redacted] b [redacted] c");
  });
  it("reads an empty reply as no text", () => expect(readInteraction({}, "m")).toMatchObject({ text: "", status: "unknown", model: "m" }));
});
