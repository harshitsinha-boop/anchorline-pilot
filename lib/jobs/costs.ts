import { and, eq, gte, lt, sql } from "drizzle-orm";
import { env } from "../config/env";
import { getDb } from "../db";
import { dailyCosts, llmCalls, trades } from "../db/schema";
import { now } from "../time/clock";
import { addDays, etDate, etToUtc } from "../time/et";

/** What the system cost on one ET day: model calls at list price, plus each monthly plan spread over 30 days. */
export async function rollCosts(date = etDate(now())): Promise<void> {
  const db = await getDb();
  const e = env();
  const by = await db.select({ model: llmCalls.model, calls: sql<number>`count(*)::int`, input: sql<number>`sum(${llmCalls.inputTokens} + ${llmCalls.cacheReadTokens} + ${llmCalls.cacheWriteTokens})::int`, output: sql<number>`sum(${llmCalls.outputTokens})::int`, usd: sql<number>`sum(${llmCalls.costUsd})::float8`, est: sql<boolean>`bool_or(${llmCalls.estimated})` }).from(llmCalls).where(eq(llmCalls.etDate, date)).groupBy(llmCalls.model);
  const [c] = await db.select({ n: sql<number>`count(*)::int` }).from(trades).where(and(eq(trades.status, "closed"), gte(trades.exitAt, etToUtc(date, "00:00")), lt(trades.exitAt, etToUtc(addDays(date, 1), "00:00"))));
  const plans = [{ name: "Vercel", usd: e.PLAN_USD_VERCEL / 30 }, { name: "Supabase", usd: e.PLAN_USD_SUPABASE / 30 }, { name: "AgentMail", usd: e.PLAN_USD_AGENTMAIL / 30 }, { name: "Finnhub", usd: e.PLAN_USD_FINNHUB / 30 }, { name: "Alpaca (paper)", usd: 0 }];
  const llm = by.reduce((a, x) => a + x.usd, 0), hosting = plans[0]!.usd + plans[1]!.usd, other = plans[2]!.usd + plans[3]!.usd, total = llm + hosting + other, n = c?.n ?? 0;
  const v = { llmUsd: llm, otherApiUsd: other, hostingUsd: hosting, totalUsd: total, tradesClosed: n, costPerTrade: n ? total / n : null, byModel: by.map(({ est: _e, ...x }) => x), plans, estimated: by.some((x) => x.est) };
  await db.insert(dailyCosts).values({ date, ...v }).onConflictDoUpdate({ target: dailyCosts.date, set: v });
}
