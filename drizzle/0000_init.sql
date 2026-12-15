CREATE TABLE "anand_mode" (
	"date" date PRIMARY KEY NOT NULL,
	"ticker" text,
	"event_id" integer,
	"why" text NOT NULL,
	"entry_price" double precision,
	"exit_price" double precision,
	"return_pct" double precision,
	"equity" double precision NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "daily_costs" (
	"date" date PRIMARY KEY NOT NULL,
	"llm_usd" double precision NOT NULL,
	"other_api_usd" double precision NOT NULL,
	"hosting_usd" double precision NOT NULL,
	"total_usd" double precision NOT NULL,
	"trades_closed" integer NOT NULL,
	"cost_per_trade" double precision,
	"by_model" jsonb NOT NULL,
	"plans" jsonb NOT NULL,
	"estimated" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "emails" (
	"id" serial PRIMARY KEY NOT NULL,
	"direction" text NOT NULL,
	"message_id" text NOT NULL,
	"thread_id" text,
	"from_addr" text NOT NULL,
	"from_raw" text,
	"to_addr" text NOT NULL,
	"subject" text NOT NULL,
	"text" text NOT NULL,
	"html" text,
	"auth_results" jsonb,
	"classification" text,
	"confidence" double precision,
	"action_taken" text,
	"reply_message_id" text,
	"notes" text,
	"kind" text,
	"received_at" timestamp with time zone NOT NULL,
	"handled_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_clusters" (
	"id" serial PRIMARY KEY NOT NULL,
	"ticker" text NOT NULL,
	"title" text NOT NULL,
	"canonical_event_id" integer,
	"first_seen_at" timestamp with time zone NOT NULL,
	"source_count" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "families" (
	"id" integer PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"contribution_usd" double precision NOT NULL,
	"units" double precision NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL,
	CONSTRAINT "families_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "fx_rates" (
	"date" date PRIMARY KEY NOT NULL,
	"usd_inr" double precision NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gate_results" (
	"id" serial PRIMARY KEY NOT NULL,
	"proposal_id" integer NOT NULL,
	"phase" text NOT NULL,
	"approved" boolean NOT NULL,
	"rule_version" integer NOT NULL,
	"checks" jsonb NOT NULL,
	"final_weight_pct" double precision,
	"qty" integer,
	"limit_price" double precision,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_name" text NOT NULL,
	"run_key" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"detail" text,
	"error" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kv" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_calls" (
	"id" serial PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"model" text NOT NULL,
	"et_date" date NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"cache_read_tokens" integer DEFAULT 0 NOT NULL,
	"cache_write_tokens" integer DEFAULT 0 NOT NULL,
	"cost_usd" double precision NOT NULL,
	"estimated" boolean DEFAULT false NOT NULL,
	"latency_ms" integer NOT NULL,
	"ok" boolean NOT NULL,
	"error" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "news_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"source_item_id" text NOT NULL,
	"url" text NOT NULL,
	"title" text NOT NULL,
	"excerpt" text NOT NULL,
	"text_sha256" text NOT NULL,
	"tickers" text[] NOT NULL,
	"published_at" timestamp with time zone NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"cluster_id" integer,
	"hint" text,
	"event_type" text,
	"direction" text,
	"materiality" double precision,
	"novelty" double precision,
	"triage_reason" text,
	"triage_model" text,
	"price_snap" jsonb,
	"link_status" integer,
	"link_ok" boolean,
	"link_checked_at" timestamp with time zone,
	"status" text DEFAULT 'new' NOT NULL,
	"status_note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pending_confirmations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"email_id" integer NOT NULL,
	"patch" jsonb NOT NULL,
	"reasons" text[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" integer NOT NULL,
	"ticker" text NOT NULL,
	"action" text NOT NULL,
	"thesis" text NOT NULL,
	"evidence_quote" text NOT NULL,
	"what_would_prove_wrong" text NOT NULL,
	"expected_move_pct" double precision,
	"horizon_days" integer,
	"conviction" double precision NOT NULL,
	"stop_pct" double precision,
	"take_profit_pct" double precision,
	"suggested_weight_pct" double precision,
	"phase" text NOT NULL,
	"status" text NOT NULL,
	"session_date" date NOT NULL,
	"model" text NOT NULL,
	"prompt_hash" text NOT NULL,
	"raw_output_json" jsonb,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rules_versions" (
	"version" serial PRIMARY KEY NOT NULL,
	"effective_at" timestamp with time zone NOT NULL,
	"rules" jsonb NOT NULL,
	"patch" jsonb NOT NULL,
	"diff" jsonb NOT NULL,
	"source" text NOT NULL,
	"email_id" integer,
	"confirmed" boolean NOT NULL,
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shadow_scores" (
	"id" serial PRIMARY KEY NOT NULL,
	"event_id" integer NOT NULL,
	"ticker" text NOT NULL,
	"source" text NOT NULL,
	"direction" text NOT NULL,
	"ref_price" double precision NOT NULL,
	"ref_at" timestamp with time zone NOT NULL,
	"next_close_price" double precision,
	"return_pct" double precision,
	"hit" boolean,
	"scored_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"date" date NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"equity" double precision NOT NULL,
	"cash" double precision NOT NULL,
	"positions" jsonb NOT NULL,
	"spy_close" double precision,
	"anand_equity" double precision,
	"nav_per_unit" double precision NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "source_event_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"event_type" text NOT NULL,
	"alpha" double precision DEFAULT 0 NOT NULL,
	"beta" double precision DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"key" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"kind" text NOT NULL,
	"prior_alpha" double precision NOT NULL,
	"prior_beta" double precision NOT NULL,
	"trade_alpha" double precision DEFAULT 0 NOT NULL,
	"trade_beta" double precision DEFAULT 0 NOT NULL,
	"shadow_alpha" double precision DEFAULT 0 NOT NULL,
	"shadow_beta" double precision DEFAULT 0 NOT NULL,
	"trust" double precision NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"seeded_from" integer DEFAULT 0 NOT NULL,
	"last_ok_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	"last_item_count" integer,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trades" (
	"id" text PRIMARY KEY NOT NULL,
	"proposal_id" integer NOT NULL,
	"gate_result_id" integer NOT NULL,
	"event_id" integer NOT NULL,
	"ticker" text NOT NULL,
	"sector" text,
	"source" text NOT NULL,
	"entry_order_id" text,
	"entry_submitted_at" timestamp with time zone,
	"entry_price" double precision,
	"entry_at" timestamp with time zone,
	"qty" integer NOT NULL,
	"filled_qty" integer DEFAULT 0 NOT NULL,
	"open_qty" integer DEFAULT 0 NOT NULL,
	"stop_price" double precision,
	"take_profit_price" double precision,
	"tp_order_id" text,
	"sl_order_id" text,
	"exit_order_id" text,
	"exit_price" double precision,
	"exit_at" timestamp with time zone,
	"exit_reason" text,
	"exit_note" text,
	"trims" jsonb NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"last_price" double precision,
	"pnl_usd" double precision,
	"return_pct" double precision,
	"status" text NOT NULL,
	"alpaca_verified_at" timestamp with time zone,
	"verification_status" text DEFAULT 'unchecked' NOT NULL,
	"verification_note" text,
	"postmortem" text,
	"lesson" text,
	"learned_at" timestamp with time zone,
	"rule_version_at_entry" integer NOT NULL,
	"trust_at_entry" double precision,
	"conviction_at_entry" double precision,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trust_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"trust" double precision NOT NULL,
	"reason" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"is_demo" boolean NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gate_results" ADD CONSTRAINT "gate_results_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "news_events" ADD CONSTRAINT "news_events_cluster_id_event_clusters_id_fk" FOREIGN KEY ("cluster_id") REFERENCES "public"."event_clusters"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_event_id_news_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."news_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shadow_scores" ADD CONSTRAINT "shadow_scores_event_id_news_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."news_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_gate_result_id_gate_results_id_fk" FOREIGN KEY ("gate_result_id") REFERENCES "public"."gate_results"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_event_id_news_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."news_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "emails_message" ON "emails" USING btree ("direction","message_id");--> statement-breakpoint
CREATE INDEX "emails_received" ON "emails" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "clusters_ticker_seen" ON "event_clusters" USING btree ("ticker","first_seen_at");--> statement-breakpoint
CREATE INDEX "gate_proposal" ON "gate_results" USING btree ("proposal_id");--> statement-breakpoint
CREATE UNIQUE INDEX "job_run_key" ON "job_runs" USING btree ("job_name","run_key");--> statement-breakpoint
CREATE INDEX "job_started" ON "job_runs" USING btree ("job_name","started_at");--> statement-breakpoint
CREATE INDEX "llm_date" ON "llm_calls" USING btree ("et_date");--> statement-breakpoint
CREATE UNIQUE INDEX "news_source_item" ON "news_events" USING btree ("source","source_item_id");--> statement-breakpoint
CREATE INDEX "news_status" ON "news_events" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "news_cluster" ON "news_events" USING btree ("cluster_id");--> statement-breakpoint
CREATE INDEX "proposals_session" ON "proposals" USING btree ("session_date","status");--> statement-breakpoint
CREATE INDEX "proposals_event" ON "proposals" USING btree ("event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shadow_event_ticker" ON "shadow_scores" USING btree ("event_id","ticker");--> statement-breakpoint
CREATE UNIQUE INDEX "snapshots_kind_at" ON "snapshots" USING btree ("kind","at");--> statement-breakpoint
CREATE INDEX "snapshots_date" ON "snapshots" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "source_event" ON "source_event_stats" USING btree ("source","event_type");--> statement-breakpoint
CREATE UNIQUE INDEX "trades_proposal" ON "trades" USING btree ("proposal_id");--> statement-breakpoint
CREATE INDEX "trades_status" ON "trades" USING btree ("status");--> statement-breakpoint
CREATE INDEX "trades_ticker" ON "trades" USING btree ("ticker");--> statement-breakpoint
CREATE INDEX "trust_source_at" ON "trust_history" USING btree ("source","at");
--> statement-breakpoint
ALTER TABLE "anand_mode" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "daily_costs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "emails" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "event_clusters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "families" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "fx_rates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "gate_results" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "job_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "kv" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "llm_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "news_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pending_confirmations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rules_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "shadow_scores" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "source_event_stats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sources" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trades" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "trust_history" ENABLE ROW LEVEL SECURITY;
