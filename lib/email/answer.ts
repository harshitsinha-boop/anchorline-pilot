import { desc, eq, inArray, ne, or } from "drizzle-orm";
import { getDb } from "../db";
import { dailyCosts, newsEvents, proposals, sources, trades } from "../db/schema";
import { getAudit } from "../jobs/audit";
import { getPace } from "../jobs/portfolio";
import { answerQuestion } from "../llm/writing";
import { getRules } from "../rules";
import { fmtEt } from "../time/et";
import type { Block, Inline } from "./html";
import { collectReport, EXIT_WORDS, ruleSummary } from "./report-data";
import { limitMeters, pct, usd } from "./report";
import { base } from "./send";

/** Answers come from stored records only. Settings, keys and addresses are never part of the facts the model sees. */
export async function answer(question: string, tickers: string[]): Promise<Block[]> {
  const db = await getDb();
  const ids = [...question.matchAll(/\bAL-\d{8}-[A-Z]+-[0-9a-f]{4}\b/g)].map((m) => m[0]);
  const words = [...new Set([...tickers, ...[...question.matchAll(/\b[A-Z]{1,5}\b/g)].map((m) => m[0])])];
  const named = words.length || ids.length ? await db.select({ t: trades, p: proposals, e: newsEvents }).from(trades).innerJoin(proposals, eq(proposals.id, trades.proposalId)).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).where(or(...(words.length ? [inArray(trades.ticker, words)] : []), ...(ids.length ? [inArray(trades.id, ids)] : []))).orderBy(desc(trades.createdAt)).limit(6) : [];
  const recent = await db.select({ t: trades, p: proposals, e: newsEvents }).from(trades).innerJoin(proposals, eq(proposals.id, trades.proposalId)).innerJoin(newsEvents, eq(newsEvents.id, trades.eventId)).where(ne(trades.status, "cancelled")).orderBy(desc(trades.createdAt)).limit(30);
  const skipped = words.length ? await db.select({ p: proposals, e: newsEvents }).from(proposals).innerJoin(newsEvents, eq(newsEvents.id, proposals.eventId)).where(inArray(proposals.ticker, words)).orderBy(desc(proposals.createdAt)).limit(5) : [];
  const [cur, pace, audit, d, costs, src] = await Promise.all([getRules(), getPace(), getAudit(), collectReport(), db.select().from(dailyCosts).orderBy(desc(dailyCosts.date)).limit(7), db.select().from(sources).orderBy(desc(sources.trust))]);
  const full = (x: (typeof recent)[number]) => ({ id: x.t.id, ticker: x.t.ticker, status: x.t.status, bought: x.t.entryAt && fmtEt(x.t.entryAt), shares: x.t.filledQty, entry: x.t.entryPrice, exit: x.t.exitPrice, sold: x.t.exitAt && fmtEt(x.t.exitAt), exit_reason: x.t.exitReason && (EXIT_WORDS[x.t.exitReason] ?? x.t.exitReason), profit_usd: x.t.pnlUsd, return_pct: x.t.returnPct, must_be_sold_by: fmtEt(x.t.deadlineAt), news: x.e.title, source: x.e.source, thesis: x.p.thesis, evidence: x.p.evidenceQuote, conviction: x.p.conviction, warning_sign: x.p.whatWouldProveWrong, lesson: x.t.lesson });
  const facts = {
    portfolio: { equity: d.equity, cash: d.cash, since_start_pct: d.sincePct, sp500_pct: d.spyPct, anand_mode_simulated_pct: d.anandPct }, rules: { version: cur.version, summary: ruleSummary(cur.rules), all: cur.rules }, pace, rule_breaches: audit?.breaches.length ?? null,
    trades_asked_about: named.map(full), other_recent_trades: recent.map((x) => ({ id: x.t.id, ticker: x.t.ticker, status: x.t.status, return_pct: x.t.returnPct, news: x.e.title })), ideas_not_traded: skipped.filter((s) => s.p.status !== "executed").map((s) => ({ ticker: s.p.ticker, status: s.p.status, why: s.p.thesis, news: s.e.title })),
    costs: costs.map((c) => ({ date: c.date, total_usd: c.totalUsd, completed_trades: c.tradesClosed })), source_trust: src.map((s) => ({ name: s.displayName, trust: s.trust })),
  };
  const first = named[0];
  const fallback = first ? `${first.t.ticker} was bought on ${first.t.entryAt ? fmtEt(first.t.entryAt) : "an order that has not filled yet"} because of this news: "${first.e.title}". The reasoning was: ${first.p.thesis} ${first.t.status === "closed" ? `It was sold because ${EXIT_WORDS[first.t.exitReason ?? ""] ?? "it was closed"}, with a result of ${pct(first.t.returnPct)} (${usd(first.t.pnlUsd ?? 0)}).` : `It must be sold by ${fmtEt(first.t.deadlineAt)}.`}` : `The portfolio stands at ${usd(d.equity)}, ${pct(d.sincePct)} since the start against ${pct(d.spyPct)} for the S&P 500. ${pace.completed} of ${pace.target} trades are complete. Rules in force: ${ruleSummary(cur.rules)}`;
  const a = await answerQuestion(question.slice(0, 4000), facts, fallback);
  const known = new Map(recent.map((r) => [r.t.id, r]));
  for (const n of named) known.set(n.t.id, n);
  const cited = [...new Set([...named.map((n) => n.t.id), ...a.tradeIds])].flatMap((i) => known.get(i) ?? []).slice(0, 6);
  return [
    ...a.answer.split(/\n{2,}/).map((x) => ({ p: [x.trim()] }) as Block),
    ...(cited.length ? [{ h: "The records behind this" } as Block, { cards: cited.map((c) => ({ tag: c.t.ticker, right: c.t.status === "closed" ? { text: `${pct(c.t.returnPct)} (${usd(c.t.pnlUsd ?? 0)})`, bold: true, tone: (c.t.pnlUsd ?? 0) < 0 ? "bad" : "good" } : c.t.status, lines: [[`${c.e.title}. `, { text: "Trade card", href: `${base()}/trades/${c.t.id}` }, " · ", { text: "News source", href: c.e.url }] as Inline[]] })) } as Block] : []),
    ...(named.length ? [] : [{ h: "Where the account stands" } as Block, { stats: [{ label: "Portfolio", value: usd(d.equity) }, { label: "Since the start", value: pct(d.sincePct) }, { label: "Completed trades", value: `${pace.completed} of ${pace.target}` }] } as Block, limitMeters(d)]),
    { buttons: [{ text: "Open the dashboard", href: `${base()}/karthik` }, { text: "Rules and history", href: `${base()}/rules` }] },
  ];
}
