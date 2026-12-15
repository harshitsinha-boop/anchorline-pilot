import { z } from "zod";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = z.preprocess(blank, z.string().optional());
const def = (d: string) => z.preprocess(blank, z.string().default(d));
const num = (d: number) => z.preprocess(blank, z.coerce.number().min(0).default(d));
const date = (d: string) => z.preprocess(blank, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").default(d));

const schema = z.object({
  MOCK_MODE: z.preprocess(blank, z.enum(["true", "false"]).default("true")).transform((v) => v === "true"),
  PILOT_START: date("2026-12-14"),
  PILOT_END: date("2026-12-18"),
  APP_BASE_URL: def("http://localhost:3000"),
  DATABASE_URL: opt, DATABASE_URL_DIRECT: opt, SUPABASE_URL: opt, SUPABASE_SERVICE_ROLE_KEY: opt, PGLITE_DIR: opt,
  ALPACA_API_KEY_ID: opt, ALPACA_API_SECRET_KEY: opt,
  ALPACA_TRADING_URL: def("https://paper-api.alpaca.markets"),
  ALPACA_DATA_URL: def("https://data.alpaca.markets"),
  ALPACA_DATA_FEED: z.preprocess(blank, z.enum(["iex", "sip", "delayed_sip"]).default("iex")),
  ANTHROPIC_API_KEY: opt,
  ANTHROPIC_MODEL_TRIAGE: def("claude-haiku-5-5"),
  ANTHROPIC_MODEL_DECIDE: def("claude-sonnet-5-5"),
  MAX_LLM_USD_PER_DAY: num(10),
  AGENTMAIL_API_KEY: opt, AGENTMAIL_INBOX_ID: opt, AGENTMAIL_WEBHOOK_SECRET: opt,
  CONTROL_SENDER: def("squad_1@pg27.mesaschool.co"),
  REPORT_TO: def("squad_1@pg27.mesaschool.co"),
  FINNHUB_API_KEY: opt, FRED_API_KEY: opt, SEC_USER_AGENT: opt,
  CRON_SECRET: opt, ADMIN_TOKEN: opt,
  GITHUB_REPO_URL: opt, ELEVENLABS_API_KEY: opt, ELEVENLABS_VOICE_ID: opt, HEALTHCHECKS_PING_URL: opt,
  PLAN_USD_VERCEL: num(0), PLAN_USD_SUPABASE: num(0), PLAN_USD_AGENTMAIL: num(0), PLAN_USD_FINNHUB: num(0),
}).refine((e) => e.PILOT_START <= e.PILOT_END, { message: "PILOT_START must not be after PILOT_END" });

export type Env = z.infer<typeof schema>;

/** Parsed on every call so tests and config changes are picked up; it is cheap. */
export function env(): Env {
  const r = schema.safeParse(process.env);
  if (!r.success) throw new Error("Invalid environment: " + r.error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`).join("; "));
  return r.data;
}
export const isMock = () => env().MOCK_MODE;

export const SECRET_KEYS = [
  "DATABASE_URL", "DATABASE_URL_DIRECT", "SUPABASE_SERVICE_ROLE_KEY", "ALPACA_API_KEY_ID", "ALPACA_API_SECRET_KEY",
  "ANTHROPIC_API_KEY", "AGENTMAIL_API_KEY", "AGENTMAIL_WEBHOOK_SECRET", "FINNHUB_API_KEY", "FRED_API_KEY", "CRON_SECRET",
  "ADMIN_TOKEN", "ELEVENLABS_API_KEY", "HEALTHCHECKS_PING_URL",
] as const;

/** Last line of defence: strips any configured secret, and anything key-shaped, from outgoing text. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const k of SECRET_KEYS) {
    const v = process.env[k];
    if (v && v.length >= 8) out = out.split(v).join("[redacted]");
  }
  return out
    .replace(/\bsk-ant-[\w-]{10,}/g, "[redacted]")
    .replace(/\bwhsec_[\w+/=]{10,}/g, "[redacted]")
    .replace(/\b(?:PK|AK)[A-Z0-9]{16,}\b/g, "[redacted]")
    .replace(/postgres(?:ql)?:\/\/[^\s"']+/g, "[redacted]");
}
