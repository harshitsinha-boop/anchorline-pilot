import { inArray, ne } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import { getDb, kvGet, kvSet } from "../db";
import { newsEvents, trades } from "../db/schema";
import { getRules } from "../rules";
import { now } from "../time/clock";
import { addMin, etDate, fmtEt } from "../time/et";
import { holdingDay } from "../time/sessions";
import { getBaseline } from "./snapshots";

export interface AuditCheck { key: string; label: string; ok: boolean; value: string; limit: string; pending?: boolean; detail?: string[] }
export interface AuditPosition { symbol: string; qty: number; avg: number; price: number; value: number; weightPct: number; unrealized: number; tradeId: string | null; day: number | null; deadline: string | null }
export interface Breach { at: string; key: string; detail: string }
export interface Audit { at: string; account: string; equity: number; cash: number; cashPct: number; largestPct: number; largest: string | null; marketOpen: boolean; ruleVersion: number; checks: AuditCheck[]; positions: AuditPosition[]; breaches: Breach[] }
export const maskAccount = (n: string) => (n.length > 5 ? `${n.slice(0, 2)}…${n.slice(-3)}` : n);

/**
 * Checks the pilot's rules against what the broker reports, not against what this system believes.
 * Anything found is kept for good, so "0 breaches" means none was ever seen, not just none right now.
 */
export async function runAudit(): Promise<Audit> {
  const b = getBroker();
  const db = await getDb();
  const base = await getBaseline();
  const since = base ? addMin(new Date(base.at), -60) : new Date(+now() - 30 * 86_400_000);
  const [acct, cfg, pos, orders, open, sessions, { rules: r, version, effectiveAt }, all] = await Promise.all([b.getAccount(), b.getConfig(), b.getPositions(), b.getOrders({ status: "all", after: since }), b.isOpen(), getSessions(), getRules(), db.select().from(trades).where(ne(trades.status, "cancelled"))]);
  const t = now();
  const live = new Map(all.filter((x) => x.status === "open" || x.status === "pending").map((x) => [x.ticker, x]));
  const byId = new Map(all.map((x) => [x.id, x]));
  const events = new Map(all.length ? (await db.select({ id: newsEvents.id, url: newsEvents.url }).from(newsEvents).where(inArray(newsEvents.id, all.map((x) => x.eventId)))).map((e) => [e.id, e.url]) : []);
  const positions: AuditPosition[] = pos.map((p) => {
    const tr = live.get(p.symbol);
    return { symbol: p.symbol, qty: p.qty, avg: p.avgEntryPrice, price: p.currentPrice, value: p.marketValue, weightPct: (p.marketValue / acct.equity) * 100, unrealized: p.unrealizedPl, tradeId: tr?.id ?? null, day: tr ? holdingDay(etDate(tr.entryAt ?? tr.createdAt), etDate(t), sessions) : null, deadline: tr?.deadlineAt.toISOString() ?? null };
  }).sort((x, y) => y.weightPct - x.weightPct);
  // A new rule needs an open market before holdings can be brought into line; until then a gap is "being corrected".
  const settling = !open || +t - +effectiveAt < 15 * 60_000;

  const checks: AuditCheck[] = [];
  const add = (key: string, label: string, bad: string[], value: string, limit: string, canSettle = false) => checks.push({ key, label, ok: !bad.length || (canSettle && settling), pending: bad.length > 0 && canSettle && settling, value, limit, ...(bad.length ? { detail: bad } : {}) });
  const big = positions[0];
  const over = positions.filter((p) => p.weightPct > r.max_position_pct).map((p) => `${p.symbol} is ${p.weightPct.toFixed(2)}%`);
  add("position_cap", "Largest position", over, big ? `${big.weightPct.toFixed(2)}% (${big.symbol})` : "no positions", `${r.max_position_pct}% of the portfolio`, r.max_position_pct < 10 && !positions.some((p) => p.weightPct > 10));
  add("cash", "Cash never runs out", acct.cash <= 0 ? [`cash is ${acct.cash.toFixed(2)}`] : [], `$${acct.cash.toLocaleString("en-US", { maximumFractionDigits: 0 })} (${((acct.cash / acct.equity) * 100).toFixed(1)}%)`, "always above zero");
  const naked = positions.filter((p) => { const tr = p.tradeId ? byId.get(p.tradeId) : null; return !tr || !events.get(tr.eventId); }).map((p) => `${p.symbol} has no trade with a news source`);
  add("news_link", "Every position comes from a news event", naked, `${positions.length - naked.length} of ${positions.length} linked`, "all of them");
  const buys = orders.filter((o) => o.side === "buy" && o.filledQty > 0);
  const stray = buys.filter((o) => !byId.has(o.clientOrderId)).map((o) => `order ${o.id} (${o.symbol}) has no trade card`);
  add("order_trace", "Every buy at the broker has a trade card", stray, `${buys.length - stray.length} of ${buys.length} matched`, "all of them");
  const late = positions.filter((p) => p.day !== null && p.deadline && t > addMin(new Date(p.deadline), 10)).map((p) => `${p.symbol} is past ${fmtEt(new Date(p.deadline!))}`);
  const oldest = Math.max(0, ...positions.map((p) => p.day ?? 0));
  add("hold_open", "Holding time of open positions", late, positions.length ? `longest is on trading day ${oldest}` : "no positions", `sold by the end of trading day ${r.max_hold_days}`);
  const closedLate = all.filter((x) => x.status === "closed" && x.entryAt && x.exitAt && holdingDay(etDate(x.entryAt), etDate(x.exitAt), sessions) > Math.max(3, r.max_hold_days)).map((x) => `${x.id} was held too long`);
  add("hold_closed", "Holding time of closed trades", closedLate, `${all.filter((x) => x.status === "closed").length} closed`, "each within three trading days");
  const short = pos.filter((p) => p.qty < 0).map((p) => `${p.symbol} is short`);
  if (!cfg.noShorting || Number(cfg.maxMarginMultiplier) !== 1) short.push("the account allows shorting or margin");
  add("long_only", "No short selling, no borrowing", short, short.length ? "not enforced" : "switched off at the broker", "long only, 1x");

  const breaches = (await kvGet<Breach[]>("breaches")) ?? [];
  const before = breaches.length;
  for (const c of checks) if (!c.ok) for (const d of c.detail ?? []) { const k = `${c.key}|${d.split(" ")[0]}|${etDate(t)}`; if (!breaches.some((x) => `${x.key}|${x.detail.split(" ")[0]}|${etDate(new Date(x.at))}` === k)) breaches.push({ at: t.toISOString(), key: c.key, detail: d }); }
  if (breaches.length !== before) await kvSet("breaches", breaches);
  const out: Audit = { at: t.toISOString(), account: maskAccount(acct.number), equity: acct.equity, cash: acct.cash, cashPct: (acct.cash / acct.equity) * 100, largestPct: big?.weightPct ?? 0, largest: big?.symbol ?? null, marketOpen: open, ruleVersion: version, checks, positions, breaches };
  await kvSet("audit", out);
  return out;
}
export const getAudit = () => kvGet<Audit>("audit");
