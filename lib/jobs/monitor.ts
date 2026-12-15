import { eq } from "drizzle-orm";
import { getBroker, getSessions } from "../broker";
import { env } from "../config/env";
import { SCHEDULE } from "../config/rules";
import { getDb, kvGet, kvSet } from "../db";
import { trades } from "../db/schema";
import { now } from "../time/clock";
import { addMin, etDate, etToUtc } from "../time/et";
import { inWindow } from "../time/sessions";
import { enforceCompliance, flattenAll } from "./compliance";
import { intradayEntries, thesisBreaks } from "./plan";
import { liveTrades } from "./portfolio";
import { lastSnapshotAge, takeSnapshot } from "./snapshots";
import { exitTrade, getTrade, repairProtection, syncAll } from "./trades";

export interface Flatten { reason: "pause_close" | "pilot_end"; note: string }
/** PAUSE AND CLOSE leaves this flag, so the job is finished even if it arrives overnight or a sale fails once. */
export async function finishFlatten(): Promise<string | null> {
  const f = await kvGet<Flatten>("flatten");
  if (!f) return null;
  if (!(await getBroker().isOpen())) return "everything will be sold when the market opens";
  const r = await flattenAll(f.reason, f.note);
  if (!r.left) await kvSet("flatten", null);
  return `${r.closed} sold, ${r.left} left`;
}
export async function monitor(deadlineMs: number): Promise<string> {
  const out: string[] = [];
  const t = now();
  const s = (await getSessions()).find((x) => x.date === etDate(t));
  if (!s || !(await getBroker().isOpen())) return "market closed";
  const live = await syncAll();
  const flat = await finishFlatten();
  if (flat) out.push(flat);
  const fixed = await repairProtection();
  if (fixed) out.push(`stops restored on ${fixed}`);
  for (const b of await thesisBreaks()) {
    const tr = await getTrade(b.tradeId);
    if (tr) { await exitTrade(tr, "thesis_break", `New bad news: ${b.event.title}`); await (await getDb()).update(trades).set({ exitNote: `New bad news: ${b.event.title} (${b.event.url})` }).where(eq(trades.id, tr.id)); out.push(`${tr.ticker} sold: the reason for holding it broke`); }
  }
  for (const a of await enforceCompliance()) if (a.kind !== "deadline") out.push(`${a.ticker}: ${a.note}`);
  const inPilot = s.date >= env().PILOT_START && s.date <= env().PILOT_END;
  if (inPilot && t >= etToUtc(s.date, SCHEDULE.monitorStart) && t < addMin(s.close, -SCHEDULE.monitorStopBeforeClose) && Date.now() < deadlineMs) { const r = await intradayEntries(); if (r) out.push(r); }
  if ((await lastSnapshotAge()) >= 29) await takeSnapshot("intraday");
  return out.join("; ") || `${live.length} positions checked, nothing to do`;
}
/** Last 20 minutes: everything due today goes, and on the last pilot day that is everything. */
export async function exitsDue(): Promise<string> {
  const t = now();
  const today = etDate(t);
  const ss = await getSessions();
  const s = ss.find((x) => x.date === today);
  if (!s) return "no session";
  const last = inWindow(ss, env().PILOT_START, env().PILOT_END).at(-1)?.date;
  if (last && today >= last) { const r = await flattenAll("pilot_end", "Last day of the pilot: every position is closed before the close"); return r.left ? `${r.closed} sold, ${r.left} still open` : `${r.closed} sold, nothing left open`; }
  const out: string[] = [];
  for (const tr of await liveTrades()) if (etDate(tr.deadlineAt) <= today) { const ok = await exitTrade(tr, "time_limit", "Reached its latest exit time"); out.push(`${tr.ticker} ${ok ? "sold" : "not sold yet"}`); }
  return out.join("; ") || "nothing due today";
}
