import { and, desc, eq } from "drizzle-orm";
import { getBroker } from "../broker";
import { ApprovedEntry } from "../broker/types";
import { getDb, kvGet, kvSet } from "../db";
import { gateResults, newsEvents, proposals, trades, type Proposal } from "../db/schema";
import { evaluateGate } from "../gate/gate";
import { hash } from "../mock/world";
import { sectorOf } from "../news/apis";
import { now } from "../time/clock";
import { etDate } from "../time/et";
import { buildGateState, loadPortfolio } from "./portfolio";
import { getTrade, syncTrade } from "./trades";

/** Same proposal, same ID, every time: a repeated tick can never place a second order. */
export function tradeId(p: Pick<Proposal, "id" | "ticker" | "sessionDate" | "promptHash">): string {
  return `AL-${p.sessionDate.replaceAll("-", "")}-${p.ticker.replace(".", "")}-${Math.floor(hash(`${p.id}|${p.promptHash}`) * 65536).toString(16).padStart(4, "0")}`;
}
/**
 * The only function that places an entry order (hard invariant 4). It re-runs the gate on fresh prices and cash,
 * stores the result, and the broker accepts nothing but a ticket made from that stored, approved row.
 */
export async function executeApprovedProposal(proposalId: number): Promise<{ placed: boolean; tradeId?: string; why?: string }> {
  const db = await getDb();
  const [p] = await db.select().from(proposals).where(eq(proposals.id, proposalId));
  if (!p || p.action !== "BUY" || p.status !== "approved") return { placed: false, why: "not an approved proposal" };
  // Hard invariant 2: no buying on a day when shorting and margin have not been confirmed off at the broker.
  const today = etDate(now());
  if ((await kvGet<string>("long_only_confirmed")) !== today) { await getBroker().enforceLongOnly(); await kvSet("long_only_confirmed", today); }
  const id = tradeId(p);
  if (await getTrade(id)) return { placed: false, tradeId: id, why: "already placed" };
  const [e] = await db.select().from(newsEvents).where(eq(newsEvents.id, p.eventId));
  const pf = await loadPortfolio();
  const st = await buildGateState(pf, e!, "execute");
  const g = evaluateGate({ ticker: p.ticker, action: p.action, conviction: p.conviction, suggestedWeightPct: p.suggestedWeightPct, stopPct: p.stopPct, takeProfitPct: p.takeProfitPct, decidedAt: p.createdAt, intraday: p.phase === "intraday" }, e ?? null, st, pf.rules.rules);
  const [row] = await db.insert(gateResults).values({ proposalId: p.id, phase: "execute", approved: g.approved, ruleVersion: pf.rules.version, checks: g.checks, finalWeightPct: g.weightPct, qty: g.qty, limitPrice: g.limitPrice }).returning();
  if (!g.approved) { await db.update(proposals).set({ status: "rejected" }).where(eq(proposals.id, p.id)); return { placed: false, why: g.failed.join("; ") }; }

  const ticket = ApprovedEntry.issue(id, row!, p, st.cash, (st.equity * pf.rules.rules.min_cash_pct) / 100);
  const ins = await db.insert(trades).values({
    id, proposalId: p.id, gateResultId: row!.id, eventId: e!.id, ticker: p.ticker, sector: await sectorOf(p.ticker), source: e!.source, entrySubmittedAt: now(), qty: g.qty, stopPrice: ticket.stopPrice, takeProfitPrice: ticket.takeProfitPrice,
    deadlineAt: g.deadline!, status: "pending", ruleVersionAtEntry: pf.rules.version, trustAtEntry: st.trust, convictionAtEntry: p.conviction,
  }).onConflictDoNothing().returning();
  if (!ins[0]) return { placed: false, tradeId: id, why: "already placed" };
  try {
    const o = await getBroker().submitEntry(ticket);
    await db.update(trades).set({ entryOrderId: o.id }).where(eq(trades.id, id));
  } catch (err) {
    // The order may have landed even though the reply was lost; the client order ID settles it.
    const landed = await getBroker().getOrderByClientId(id).catch(() => null);
    if (!landed) { const why = err instanceof Error ? err.message : String(err); await db.update(trades).set({ status: "cancelled", exitNote: why.slice(0, 300) }).where(eq(trades.id, id)); await db.update(proposals).set({ status: "failed" }).where(eq(proposals.id, p.id)); return { placed: false, why }; }
    await db.update(trades).set({ entryOrderId: landed.id }).where(eq(trades.id, id));
  }
  await db.update(proposals).set({ status: "executed" }).where(eq(proposals.id, p.id));
  await db.update(newsEvents).set({ status: "used" }).where(eq(newsEvents.id, e!.id));
  await syncTrade((await getTrade(id))!);
  return { placed: true, tradeId: id };
}
export async function executePlanned(deadlineMs: number): Promise<{ detail: string; again: boolean }> {
  const db = await getDb();
  const rows = await db.select().from(proposals).where(and(eq(proposals.sessionDate, etDate(now())), eq(proposals.status, "approved"))).orderBy(desc(proposals.conviction));
  const out: string[] = [];
  for (const p of rows) {
    if (Date.now() > deadlineMs) return { detail: out.join("; "), again: true };
    const r = await executeApprovedProposal(p.id);
    out.push(`${p.ticker}: ${r.placed ? `ordered (${r.tradeId})` : r.why}`);
  }
  return { detail: out.join("; ") || "nothing was approved for the open", again: false };
}
