import { boolean, date, doublePrecision, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { now } from "../time/clock";
import { isMock } from "../config/env";
import type { Rules, RulePatch } from "../config/rules";

const ts = (n: string) => timestamp(n, { withTimezone: true, mode: "date" });
/** Columns on every table. `is_demo` marks rows written in mock mode; production refuses to run while any exist. */
const common = {
  createdAt: ts("created_at").notNull().$defaultFn(() => now()),
  updatedAt: ts("updated_at").notNull().$defaultFn(() => now()).$onUpdateFn(() => now()),
  isDemo: boolean("is_demo").notNull().$defaultFn(() => isMock()),
};

export interface PriceSnap { prevClose: number | null; last: number | null; pctChange: number | null; avgDollarVolume: number | null; at: string }
export interface GateCheck { id: number; name: string; passed: boolean; value: string; limit: string; note?: string }
export interface Trim { qty: number; price: number; at: string; orderId: string; reason: string }
export interface AuthResults { spf?: string; dkim?: string; dmarc?: string; verdict: "pass" | "fail" | "unverified"; note?: string }

export const eventClusters = pgTable("event_clusters", {
  id: serial("id").primaryKey(), ticker: text("ticker").notNull(), title: text("title").notNull(),
  canonicalEventId: integer("canonical_event_id"), firstSeenAt: ts("first_seen_at").notNull(), sourceCount: integer("source_count").notNull().default(1), ...common,
}, (t) => [index("clusters_ticker_seen").on(t.ticker, t.firstSeenAt)]);

export const newsEvents = pgTable("news_events", {
  id: serial("id").primaryKey(), source: text("source").notNull(), sourceItemId: text("source_item_id").notNull(), url: text("url").notNull(),
  title: text("title").notNull(), excerpt: text("excerpt").notNull(), textSha256: text("text_sha256").notNull(), tickers: text("tickers").array().notNull(),
  publishedAt: ts("published_at").notNull(), fetchedAt: ts("fetched_at").notNull(), clusterId: integer("cluster_id").references(() => eventClusters.id),
  hint: text("hint"), eventType: text("event_type"), direction: text("direction"), materiality: doublePrecision("materiality"), novelty: doublePrecision("novelty"),
  triageReason: text("triage_reason"), triageModel: text("triage_model"), priceSnap: jsonb("price_snap").$type<PriceSnap>(),
  linkStatus: integer("link_status"), linkOk: boolean("link_ok"), linkCheckedAt: ts("link_checked_at"),
  status: text("status").notNull().default("new"), statusNote: text("status_note"), ...common,
}, (t) => [uniqueIndex("news_source_item").on(t.source, t.sourceItemId), index("news_status").on(t.status, t.publishedAt), index("news_cluster").on(t.clusterId)]);

export const proposals = pgTable("proposals", {
  id: serial("id").primaryKey(), eventId: integer("event_id").notNull().references(() => newsEvents.id), ticker: text("ticker").notNull(), action: text("action").notNull(),
  thesis: text("thesis").notNull(), evidenceQuote: text("evidence_quote").notNull(), whatWouldProveWrong: text("what_would_prove_wrong").notNull(),
  expectedMovePct: doublePrecision("expected_move_pct"), horizonDays: integer("horizon_days"), conviction: doublePrecision("conviction").notNull(),
  stopPct: doublePrecision("stop_pct"), takeProfitPct: doublePrecision("take_profit_pct"), suggestedWeightPct: doublePrecision("suggested_weight_pct"),
  phase: text("phase").notNull(), status: text("status").notNull(), sessionDate: date("session_date").notNull(), model: text("model").notNull(), promptHash: text("prompt_hash").notNull(),
  rawOutputJson: jsonb("raw_output_json"), ...common,
}, (t) => [index("proposals_session").on(t.sessionDate, t.status), index("proposals_event").on(t.eventId)]);

export const gateResults = pgTable("gate_results", {
  id: serial("id").primaryKey(), proposalId: integer("proposal_id").notNull().references(() => proposals.id), phase: text("phase").notNull(), approved: boolean("approved").notNull(),
  ruleVersion: integer("rule_version").notNull(), checks: jsonb("checks").$type<GateCheck[]>().notNull(), finalWeightPct: doublePrecision("final_weight_pct"), qty: integer("qty"),
  limitPrice: doublePrecision("limit_price"), ...common,
}, (t) => [index("gate_proposal").on(t.proposalId)]);

export const trades = pgTable("trades", {
  id: text("id").primaryKey(), proposalId: integer("proposal_id").notNull().references(() => proposals.id), gateResultId: integer("gate_result_id").notNull().references(() => gateResults.id),
  eventId: integer("event_id").notNull().references(() => newsEvents.id), ticker: text("ticker").notNull(), sector: text("sector"), source: text("source").notNull(),
  entryOrderId: text("entry_order_id"), entrySubmittedAt: ts("entry_submitted_at"), entryPrice: doublePrecision("entry_price"), entryAt: ts("entry_at"),
  qty: integer("qty").notNull(), filledQty: integer("filled_qty").notNull().default(0), openQty: integer("open_qty").notNull().default(0),
  stopPrice: doublePrecision("stop_price"), takeProfitPrice: doublePrecision("take_profit_price"), tpOrderId: text("tp_order_id"), slOrderId: text("sl_order_id"),
  exitOrderId: text("exit_order_id"), exitPrice: doublePrecision("exit_price"), exitAt: ts("exit_at"), exitReason: text("exit_reason"), exitNote: text("exit_note"),
  trims: jsonb("trims").$type<Trim[]>().notNull().$defaultFn(() => []), deadlineAt: ts("deadline_at").notNull(), lastPrice: doublePrecision("last_price"),
  pnlUsd: doublePrecision("pnl_usd"), returnPct: doublePrecision("return_pct"), status: text("status").notNull(),
  alpacaVerifiedAt: ts("alpaca_verified_at"), verificationStatus: text("verification_status").notNull().default("unchecked"), verificationNote: text("verification_note"),
  postmortem: text("postmortem"), lesson: text("lesson"), learnedAt: ts("learned_at"), ruleVersionAtEntry: integer("rule_version_at_entry").notNull(),
  trustAtEntry: doublePrecision("trust_at_entry"), convictionAtEntry: doublePrecision("conviction_at_entry"), ...common,
}, (t) => [uniqueIndex("trades_proposal").on(t.proposalId), index("trades_status").on(t.status), index("trades_ticker").on(t.ticker)]);

export const rulesVersions = pgTable("rules_versions", {
  version: serial("version").primaryKey(), effectiveAt: ts("effective_at").notNull(), rules: jsonb("rules").$type<Rules>().notNull(), patch: jsonb("patch").$type<RulePatch>().notNull(),
  diff: jsonb("diff").$type<{ field: string; before: unknown; after: unknown }[]>().notNull(), source: text("source").notNull(), emailId: integer("email_id"), confirmed: boolean("confirmed").notNull(), note: text("note"), ...common,
});
export const pendingConfirmations = pgTable("pending_confirmations", {
  id: serial("id").primaryKey(), code: text("code").notNull(), emailId: integer("email_id").notNull(), patch: jsonb("patch").$type<RulePatch>().notNull(), reasons: text("reasons").array().notNull(),
  expiresAt: ts("expires_at").notNull(), usedAt: ts("used_at"), attempts: integer("attempts").notNull().default(0), ...common,
});

export const emails = pgTable("emails", {
  id: serial("id").primaryKey(), direction: text("direction").notNull(), messageId: text("message_id").notNull(), threadId: text("thread_id"), fromAddr: text("from_addr").notNull(), fromRaw: text("from_raw"),
  toAddr: text("to_addr").notNull(), subject: text("subject").notNull(), text: text("text").notNull(), html: text("html"), authResults: jsonb("auth_results").$type<AuthResults>(),
  classification: text("classification"), confidence: doublePrecision("confidence"), actionTaken: text("action_taken"), replyMessageId: text("reply_message_id"), notes: text("notes"),
  kind: text("kind"), receivedAt: ts("received_at").notNull(), handledAt: ts("handled_at"), ...common,
}, (t) => [uniqueIndex("emails_message").on(t.direction, t.messageId), index("emails_received").on(t.receivedAt)]);

export const sources = pgTable("sources", {
  key: text("key").primaryKey(), displayName: text("display_name").notNull(), kind: text("kind").notNull(), priorAlpha: doublePrecision("prior_alpha").notNull(), priorBeta: doublePrecision("prior_beta").notNull(),
  tradeAlpha: doublePrecision("trade_alpha").notNull().default(0), tradeBeta: doublePrecision("trade_beta").notNull().default(0), shadowAlpha: doublePrecision("shadow_alpha").notNull().default(0), shadowBeta: doublePrecision("shadow_beta").notNull().default(0),
  trust: doublePrecision("trust").notNull(), enabled: boolean("enabled").notNull().default(true), seededFrom: integer("seeded_from").notNull().default(0),
  lastOkAt: ts("last_ok_at"), lastError: text("last_error"), lastErrorAt: ts("last_error_at"), lastItemCount: integer("last_item_count"), ...common,
});
export const sourceEventStats = pgTable("source_event_stats", {
  id: serial("id").primaryKey(), source: text("source").notNull(), eventType: text("event_type").notNull(), alpha: doublePrecision("alpha").notNull().default(0), beta: doublePrecision("beta").notNull().default(0), ...common,
}, (t) => [uniqueIndex("source_event").on(t.source, t.eventType)]);
export const trustHistory = pgTable("trust_history", {
  id: serial("id").primaryKey(), source: text("source").notNull(), trust: doublePrecision("trust").notNull(), reason: text("reason").notNull(), at: ts("at").notNull(), ...common,
}, (t) => [index("trust_source_at").on(t.source, t.at)]);
export const shadowScores = pgTable("shadow_scores", {
  id: serial("id").primaryKey(), eventId: integer("event_id").notNull().references(() => newsEvents.id), ticker: text("ticker").notNull(), source: text("source").notNull(), direction: text("direction").notNull(),
  refPrice: doublePrecision("ref_price").notNull(), refAt: ts("ref_at").notNull(), nextClosePrice: doublePrecision("next_close_price"), returnPct: doublePrecision("return_pct"), hit: boolean("hit"), scoredAt: ts("scored_at"), ...common,
}, (t) => [uniqueIndex("shadow_event_ticker").on(t.eventId, t.ticker)]);

export const snapshots = pgTable("snapshots", {
  id: serial("id").primaryKey(), kind: text("kind").notNull(), date: date("date").notNull(), at: ts("at").notNull(), equity: doublePrecision("equity").notNull(), cash: doublePrecision("cash").notNull(),
  positions: jsonb("positions").$type<{ symbol: string; qty: number; marketValue: number; weightPct: number }[]>().notNull(), spyClose: doublePrecision("spy_close"), anandEquity: doublePrecision("anand_equity"), navPerUnit: doublePrecision("nav_per_unit").notNull(), ...common,
}, (t) => [uniqueIndex("snapshots_kind_at").on(t.kind, t.at), index("snapshots_date").on(t.date)]);

export const families = pgTable("families", { id: integer("id").primaryKey(), slug: text("slug").notNull().unique(), displayName: text("display_name").notNull(), contributionUsd: doublePrecision("contribution_usd").notNull(), units: doublePrecision("units").notNull(), ...common });

export const llmCalls = pgTable("llm_calls", {
  id: serial("id").primaryKey(), job: text("job").notNull(), model: text("model").notNull(), etDate: date("et_date").notNull(), inputTokens: integer("input_tokens").notNull(), outputTokens: integer("output_tokens").notNull(),
  cacheReadTokens: integer("cache_read_tokens").notNull().default(0), cacheWriteTokens: integer("cache_write_tokens").notNull().default(0), costUsd: doublePrecision("cost_usd").notNull(), estimated: boolean("estimated").notNull().default(false),
  latencyMs: integer("latency_ms").notNull(), ok: boolean("ok").notNull(), error: text("error"), ...common,
}, (t) => [index("llm_date").on(t.etDate)]);
export const dailyCosts = pgTable("daily_costs", {
  date: date("date").primaryKey(), llmUsd: doublePrecision("llm_usd").notNull(), otherApiUsd: doublePrecision("other_api_usd").notNull(), hostingUsd: doublePrecision("hosting_usd").notNull(), totalUsd: doublePrecision("total_usd").notNull(),
  tradesClosed: integer("trades_closed").notNull(), costPerTrade: doublePrecision("cost_per_trade"), byModel: jsonb("by_model").$type<{ model: string; calls: number; input: number; output: number; usd: number }[]>().notNull(),
  plans: jsonb("plans").$type<{ name: string; usd: number }[]>().notNull(), estimated: boolean("estimated").notNull().default(false), ...common,
});
export const jobRuns = pgTable("job_runs", {
  id: serial("id").primaryKey(), jobName: text("job_name").notNull(), runKey: text("run_key").notNull(), startedAt: ts("started_at").notNull(), finishedAt: ts("finished_at"), status: text("status").notNull(), attempts: integer("attempts").notNull().default(1), detail: text("detail"), error: text("error"), ...common,
}, (t) => [uniqueIndex("job_run_key").on(t.jobName, t.runKey), index("job_started").on(t.jobName, t.startedAt)]);
export const fxRates = pgTable("fx_rates", { date: date("date").primaryKey(), usdInr: doublePrecision("usd_inr").notNull(), source: text("source").notNull(), ...common });
export const anandMode = pgTable("anand_mode", {
  date: date("date").primaryKey(), ticker: text("ticker"), eventId: integer("event_id"), why: text("why").notNull(), entryPrice: doublePrecision("entry_price"), exitPrice: doublePrecision("exit_price"), returnPct: doublePrecision("return_pct"), equity: doublePrecision("equity").notNull(), ...common,
});
/** Small pieces of state: feed cursors, baseline, pause, locks, watchlist, cached sectors, mock broker. */
export const kv = pgTable("kv", { key: text("key").primaryKey(), value: jsonb("value").notNull(), ...common });

export const ALL_TABLES = { eventClusters, newsEvents, proposals, gateResults, trades, rulesVersions, pendingConfirmations, emails, sources, sourceEventStats, trustHistory, shadowScores, snapshots, families, llmCalls, dailyCosts, jobRuns, fxRates, anandMode, kv };
export type Trade = typeof trades.$inferSelect;
export type NewsEvent = typeof newsEvents.$inferSelect;
export type Proposal = typeof proposals.$inferSelect;
export type GateResult = typeof gateResults.$inferSelect;
export type EmailRow = typeof emails.$inferSelect;
export type SourceRow = typeof sources.$inferSelect;
export type Snapshot = typeof snapshots.$inferSelect;
export type DailyCost = typeof dailyCosts.$inferSelect;
export type JobRun = typeof jobRuns.$inferSelect;
export type RulesVersion = typeof rulesVersions.$inferSelect;
export type AnandRow = typeof anandMode.$inferSelect;
