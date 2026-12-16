import { randomInt } from "node:crypto";
import { and, asc, desc, eq, gte, isNull, lt } from "drizzle-orm";
import { env } from "../config/env";
import { LIMITS, type RulePatch, type Rules } from "../config/rules";
import { getBroker } from "../broker";
import { getDb, kvGet, kvSet } from "../db";
import { emails, pendingConfirmations, type EmailRow } from "../db/schema";
import { runAudit } from "../jobs/audit";
import { enforceCompliance, type Action } from "../jobs/compliance";
import { finishFlatten, type Flatten } from "../jobs/monitor";
import { exactCommand, parseEmail, type ParsedEmail } from "../llm/email-parse";
import { addRuleVersion, diffRules, getRules } from "../rules";
import { now } from "../time/clock";
import { addMin, fmtBoth } from "../time/et";
import { answer } from "./answer";
import { checkSender, controlAddresses, stripQuoted } from "./auth";
import type { Block, Inline } from "./html";
import { getMailer, type InMessage } from "./mailer";
import { ruleSummary } from "./report-data";
import { sendReport } from "./report";
import { describeDiff, planChanges } from "./rule-engine";
import { base, replyAllowed, sendEmail } from "./send";

const inbox = (): Inline => ({ text: "the inbox log", href: `${base()}/inbox` });
const rulesLink = (): Inline => ({ text: "rule history", href: `${base()}/rules` });

/** Stores the message first. The unique message ID makes a webhook and a poll of the same email count once. */
export async function receive(m: InMessage): Promise<EmailRow | null> {
  const s = checkSender(m);
  const [row] = await (await getDb()).insert(emails).values({ direction: "in", messageId: m.messageId, threadId: m.threadId, fromAddr: s.address, fromRaw: m.from.slice(0, 500), toAddr: getMailer().address(), subject: m.subject.slice(0, 500), text: m.text.slice(0, 20_000), authResults: s.auth, kind: m.autoReply ? "auto" : null, notes: s.control ? null : s.why, receivedAt: new Date(m.receivedAt) }).onConflictDoNothing().returning();
  return row ?? null;
}
const finish = async (id: number, v: Partial<typeof emails.$inferInsert>) => { await (await getDb()).update(emails).set({ ...v, handledAt: now() }).where(eq(emails.id, id)); };

export async function handleEmail(row: EmailRow): Promise<string> {
  const db = await getDb();
  if (row.handledAt) return "already handled";
  // Claim it, so two ticks or a tick and a webhook cannot both act on it.
  const claim = await db.update(emails).set({ handledAt: now() }).where(and(eq(emails.id, row.id), isNull(emails.handledAt))).returning({ id: emails.id });
  if (!claim.length) return "already handled";
  try { return await act(row); }
  catch (e) {
    const tries = Number(/attempt (\d)/.exec(row.notes ?? "")?.[1] ?? 0) + 1;
    console.error("[inbound]", e);
    await db.update(emails).set({ handledAt: tries >= 3 ? now() : null, notes: `attempt ${tries}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 400), ...(tries >= 3 ? { actionTaken: "Could not be handled after three tries; nothing was changed" } : {}) }).where(eq(emails.id, row.id));
    throw e;
  }
}
async function act(row: EmailRow): Promise<string> {
  if (row.notes && !row.notes.startsWith("attempt")) {
    // Not from the control address: recorded, never obeyed, never answered.
    const bad = /display name|failed authentication|Reply-To|exactly one/.test(row.notes) || /api key|password|credential|secret/i.test(`${row.subject} ${row.text}`);
    await finish(row.id, { classification: bad ? "SUSPICIOUS" : "OTHER_SENDER", confidence: 1, actionTaken: `Ignored: ${row.notes}` });
    return "ignored";
  }
  const body = stripQuoted(row.text) || row.subject;
  const verified = row.authResults?.verdict === "pass";
  // The answer goes to whoever asked, and only while that address may still give orders.
  const to = controlAddresses().includes(row.fromAddr) ? row.fromAddr : env().CONTROL_SENDER;
  const reply = async (blocks: Block[]) => {
    if (!(await replyAllowed(to))) { await (await getDb()).update(emails).set({ notes: "No reply: today's reply limit was reached" }).where(eq(emails.id, row.id)); return; }
    const r = await sendEmail({ to, subject: /^re:/i.test(row.subject) ? row.subject : `Re: ${row.subject}`, title: "Reply from the Anchorline pilot", blocks, kind: "reply", inReplyTo: row.messageId });
    await (await getDb()).update(emails).set({ replyMessageId: r.messageId }).where(eq(emails.id, row.id));
  };
  if (row.kind === "auto") { await finish(row.id, { classification: "NOISE", confidence: 1, actionTaken: "Automatic message: no action, no reply" }); return "auto"; }

  // The code or command has to open the message, so an ordinary sentence with these words in it never triggers one.
  const code = /^\s*CONFIRM[\s:#-]*(\d{4})\b/i.exec(body);
  if (code) return confirm(row, code[1]!, reply);
  const watch = /^\s*(UN|Un|un)?(?:WATCH|Watch|watch)\s+\$?([A-Z]{1,5})[.!]?\s*(?:\n|$)/.exec(body);
  if (watch) return setWatch(row, watch[2]!, !watch[1], reply);

  const cur = await getRules();
  const exact = exactCommand(row.subject, body);
  let p: ParsedEmail;
  if (exact) p = { classification: exact, confidence: 1, summary: "", changes: [], policy_note: null, effective: "now", ambiguous: false, clarifying_question: null, asks_forbidden: null, tickers: [] };
  else {
    const r = await parseEmail(row.subject, body, cur.rules);
    if (!r) throw new Error("the email could not be read by the model");
    p = r.data;
  }
  const cls = { classification: p.classification, confidence: p.confidence };
  switch (p.classification) {
    case "PAUSE": {
      // Stopping is always safe, so it needs no further proof of who is asking.
      const v = cur.rules.trading_paused ? cur : await addRuleVersion({ trading_paused: true }, { source: "email", emailId: row.id, note: "Karthik paused trading" });
      await finish(row.id, { ...cls, actionTaken: `Paused: no new positions (rule version ${v.version})` });
      await reply([{ p: [{ text: "Trading is paused. ", bold: true }, "No new positions will be opened. Positions already held keep their stop-losses and will still be sold on time."] }, { p: ["Reply RESUME to start again, or PAUSE AND CLOSE to sell everything."] }]);
      return "paused";
    }
    case "RESUME": case "PAUSE_AND_CLOSE": {
      const patch: RulePatch = { trading_paused: p.classification !== "RESUME" };
      if (!verified) return askCode(row, cls, patch, ["the email arrived without proof that it came from your address"], reply, p.classification === "PAUSE_AND_CLOSE");
      if (p.classification === "RESUME") {
        const v = await addRuleVersion(patch, { source: "email", emailId: row.id, note: "Karthik resumed trading" });
        await finish(row.id, { ...cls, actionTaken: `Resumed (rule version ${v.version})` });
        await reply([{ p: [{ text: "Trading is on again. ", bold: true }, `Rules in force: ${ruleSummary(v.rules)}`] }]);
        return "resumed";
      }
      return pauseAndClose(row, cls, reply);
    }
    case "RULE_CHANGE": return ruleChange(row, cls, p, cur.rules, verified, reply);
    case "TRADE_INSTRUCTION": {
      const tk = p.tickers.filter((x) => /^[A-Z]{1,5}$/.test(x)).slice(0, 3);
      await finish(row.id, { ...cls, actionTaken: `No order placed${tk.length ? ` for ${tk.join(", ")}` : ""}: every trade must come from a news event and pass the risk gate` });
      await reply([
        { p: [{ text: `No order was placed${tk.length ? ` for ${tk.join(", ")}` : ""}. `, bold: true }, "Under the pilot's conditions every position must start from a specific news event, stay inside the size limit and pass the risk gate. An instruction to buy or sell a named stock does none of those, so the system does not act on it, whoever sends it."] },
        ...(tk.length ? [{ p: [`If you would like its news read first, reply WATCH ${tk[0]}. It would still be bought only on its merits.`] } as Block] : []),
        { p: [`To change what the system may do, send a rule instead, for example "reduce the maximum position to 5%". To stop trading, reply PAUSE.`] },
      ]);
      return "explained";
    }
    case "RECIPIENT_CHANGE":
      await finish(row.id, { ...cls, actionTaken: "Refused: reports go only to the configured address" });
      await reply([{ p: [{ text: "The report address was not changed. ", bold: true }, "The system can send to one configured address only, so that an email can never redirect the pilot's records. You can forward any report, and the dashboard is open to everyone: ", { text: base(), href: base() }, "."] }]);
      return "refused";
    case "REPORT_REQUEST":
      await finish(row.id, { ...cls, actionTaken: "Sent the current report" });
      await sendReport("report_on_request", row.messageId, to);
      return "report sent";
    case "QUESTION": {
      const a = await answer(body, p.tickers);
      await finish(row.id, { ...cls, actionTaken: "Answered from the trade records" });
      await reply(a);
      return "answered";
    }
    case "SUSPICIOUS":
      await finish(row.id, { ...cls, actionTaken: "Ignored as suspicious: keys, passwords and settings are never sent to anyone" });
      return "suspicious";
    default:
      await finish(row.id, { ...cls, actionTaken: "No action needed" });
      return "noise";
  }
}
type Reply = (b: Block[]) => Promise<void>;
type Cls = { classification: string; confidence: number };

export function actionLines(a: Action[], open: boolean): Block[] {
  const did = a.filter((x) => x.kind !== "deadline");
  if (!a.length) return [{ p: ["No open position breaks the new rules, so nothing had to be sold."] }];
  return [{ p: [did.length ? (open ? "Open positions were brought into line at once:" : "The market is closed. These happen when it opens:") : "Exit times were updated:"] }, { list: a.map((x) => [{ text: x.ticker, bold: true }, x.kind === "deadline" ? ` ${x.note}` : x.kind === "trim" ? `: ${x.done ? "sold" : "to sell"} ${x.note}` : `: ${x.done ? "sold" : "to be sold"}, because ${x.note}`]) }];
}
async function applyPatch(patch: RulePatch, emailId: number, note: string, effectiveAt: Date | null) {
  const v = await addRuleVersion(patch, { source: "email", emailId, note, effectiveAt: effectiveAt ?? undefined });
  const open = await getBroker().isOpen();
  const acts = effectiveAt ? [] : await enforceCompliance(!open);
  if (!effectiveAt) await runAudit().catch(() => null);
  return { v, acts, open };
}
const diffBlocks = (d: { field: string; before: unknown; after: unknown }[]): Block => ({ changes: describeDiff(d).map((x) => ({ label: x.label, before: String(x.before), after: String(x.after) })) });

async function ruleChange(row: EmailRow, cls: Cls, p: ParsedEmail, cur: Rules, verified: boolean, reply: Reply): Promise<string> {
  const plan = planChanges(p, cur);
  const never: Block[] = p.asks_forbidden ? [{ note: [{ text: "Not possible by email: ", bold: true }, `${p.asks_forbidden}. The account is paper only, long only and unborrowed, and every trade starts from news. Those limits are fixed in code and at the broker, and no message can change them.`] }] : [];
  const problems: Block[] = plan.problems.length ? [{ p: ["Not applied:"] }, { list: plan.problems.map((x) => [x]) }] : [];
  if (!Object.keys(plan.patch).length) {
    await finish(row.id, { ...cls, actionTaken: never.length ? `Refused: ${p.asks_forbidden}` : plan.problems.length ? `Nothing changed: ${plan.problems.join("; ")}` : "Already in force, nothing to change" });
    await reply([{ p: [{ text: "No rule was changed.", bold: true }] }, ...never, ...problems, ...(!never.length && !plan.problems.length ? [{ p: [`That is already how the pilot runs: ${ruleSummary(cur)}`] } as Block] : []), ...(p.clarifying_question ? [{ p: [p.clarifying_question] } as Block] : [])]);
    return "nothing to change";
  }
  const why = [...plan.needsCode, ...(verified ? [] : ["the email arrived without proof that it came from your address"])];
  if (why.length) return askCode(row, cls, plan.patch, why, reply, false, [...never, ...problems], plan.effectiveAt);
  const { v, acts, open } = await applyPatch(plan.patch, row.id, p.summary, plan.effectiveAt);
  const when = plan.effectiveAt ? `from ${fmtBoth(plan.effectiveAt)}` : `now, ${fmtBoth(v.effectiveAt)}`;
  await finish(row.id, { ...cls, actionTaken: `Rule version ${v.version} applied ${plan.effectiveAt ? `from ${fmtBoth(plan.effectiveAt)}` : "at once"}: ${describeDiff(v.diff).map((d) => `${d.label} ${d.before} → ${d.after}`).join("; ")}`.slice(0, 900) });
  await reply([
    { p: [{ text: `Done. Rule version ${v.version} is in force ${when}. `, bold: true }, "Every decision from then on follows it."] }, diffBlocks(v.diff), ...plan.knockOn.map((k) => ({ p: [k] }) as Block),
    ...(p.ambiguous ? [{ note: [{ text: "I took the more cautious reading. ", bold: true }, p.clarifying_question ?? "Please confirm it is what you meant."] } as Block] : []),
    ...(plan.patch.policy_notes ? [{ p: ["The part that no setting covers was stored as a written condition. The decision model must follow it, but code cannot check it the way it checks a number."] } as Block] : []),
    ...never, ...problems, ...(plan.effectiveAt ? [{ p: ["Open positions will be checked against it at that moment."] } as Block] : actionLines(acts, open)), { p: ["See ", rulesLink(), " and ", inbox(), "."] },
  ]);
  return `rule version ${v.version}`;
}
async function askCode(row: EmailRow, cls: Cls, patch: RulePatch, reasons: string[], reply: Reply, flatten = false, extra: Block[] = [], effectiveAt: Date | null = null): Promise<string> {
  const db = await getDb();
  const code = String(randomInt(1000, 10_000));
  // Only the newest code works, so an old email can never be confirmed by accident.
  await db.update(pendingConfirmations).set({ usedAt: now() }).where(isNull(pendingConfirmations.usedAt));
  await db.insert(pendingConfirmations).values({ code, emailId: row.id, patch, reasons: [...reasons, ...(flatten ? ["FLATTEN"] : []), ...(effectiveAt ? [`AT:${effectiveAt.toISOString()}`] : [])], expiresAt: addMin(now(), LIMITS.confirmTtlHours * 60) });
  const cur = (await getRules()).rules;
  await finish(row.id, { ...cls, actionTaken: `Waiting for a confirmation code before applying: ${reasons.join("; ")}` });
  await reply([{ p: [{ text: "This change is not in force yet. ", bold: true }, `It needs one more step because ${reasons.join(", and ")}.`] }, diffBlocks(diffRules(cur, { ...cur, ...patch })), { note: ["To apply it, reply with: ", { text: `CONFIRM ${code}`, bold: true }] }, { p: [`The code works once and expires in ${LIMITS.confirmTtlHours} hours. Until then the current rules stay in force: ${ruleSummary(cur)}`] }, ...extra]);
  return "waiting for a code";
}
async function confirm(row: EmailRow, code: string, reply: Reply): Promise<string> {
  const db = await getDb();
  const cls = { classification: "CONFIRMATION", confidence: 1 };
  const [p] = await db.select().from(pendingConfirmations).where(and(isNull(pendingConfirmations.usedAt), gte(pendingConfirmations.expiresAt, now()))).orderBy(desc(pendingConfirmations.id)).limit(1);
  if (!p || p.code !== code || p.attempts >= 5) {
    if (p) await db.update(pendingConfirmations).set({ attempts: p.attempts + 1 }).where(eq(pendingConfirmations.id, p.id));
    await finish(row.id, { ...cls, actionTaken: "Code not accepted: nothing was changed" });
    await reply([{ p: [{ text: "That code was not accepted, and nothing was changed. ", bold: true }, "It may be old, already used or mistyped. Send the change again to get a new code."] }]);
    return "bad code";
  }
  const used = await db.update(pendingConfirmations).set({ usedAt: now() }).where(and(eq(pendingConfirmations.id, p.id), isNull(pendingConfirmations.usedAt))).returning({ id: pendingConfirmations.id });
  if (!used.length) return "already used";
  if (p.reasons.includes("FLATTEN")) return pauseAndClose(row, cls, reply);
  const at = p.reasons.find((r) => r.startsWith("AT:"));
  const when = at && new Date(at.slice(3)) > now() ? new Date(at.slice(3)) : null;
  const { v, acts, open } = await applyPatch(p.patch, p.emailId, "Confirmed with a one-time code", when);
  await finish(row.id, { ...cls, actionTaken: `Confirmed: rule version ${v.version} applied` });
  await reply([{ p: [{ text: `Confirmed. Rule version ${v.version} is in force ${when ? `from ${fmtBoth(when)}` : `now, ${fmtBoth(v.effectiveAt)}`}.`, bold: true }] }, diffBlocks(v.diff), ...(when ? [] : actionLines(acts, open)), { p: ["See ", rulesLink(), "."] }]);
  return `rule version ${v.version}`;
}
async function pauseAndClose(row: EmailRow, cls: Cls, reply: Reply): Promise<string> {
  const v = await addRuleVersion({ trading_paused: true }, { source: "email", emailId: row.id, note: "Karthik paused trading and asked for everything to be sold" });
  await kvSet("flatten", { reason: "pause_close", note: "Karthik asked for everything to be closed" } satisfies Flatten);
  const r = await finishFlatten();
  await finish(row.id, { ...cls, actionTaken: `Paused and closing every position (rule version ${v.version}): ${r}` });
  await reply([{ p: [{ text: "Trading is paused and every position is being sold. ", bold: true }, `Status: ${r}.`] }, { p: ["Reply RESUME when you want it to start again."] }]);
  return "pause and close";
}
async function setWatch(row: EmailRow, ticker: string, on: boolean, reply: Reply): Promise<string> {
  const cur = (await kvGet<string[]>("watchlist")) ?? [];
  await kvSet("watchlist", on ? [...new Set([...cur, ticker])].slice(-30) : cur.filter((x) => x !== ticker));
  await finish(row.id, { classification: "WATCHLIST", confidence: 1, actionTaken: `${ticker} ${on ? "added to" : "removed from"} the watchlist. No order was placed` });
  await reply([{ p: [{ text: `${ticker} is ${on ? "on" : "off"} the watchlist. `, bold: true }, on ? "Its news will be read first. It will be bought only if a news event passes every check." : "Its news is treated like any other."] }]);
  return "watchlist";
}
/** The safety net behind the webhook: fetches anything new, then handles whatever is still waiting. */
export async function pollInbox(deadlineMs: number): Promise<string> {
  const db = await getDb();
  const cur = await kvGet<string>("inbox_cursor");
  const after = cur ? addMin(new Date(cur), -15) : addMin(now(), -24 * 60);
  const t = now();
  for (const m of await getMailer().list(after)) await receive(m);
  await kvSet("inbox_cursor", t.toISOString());
  const waiting = await db.select().from(emails).where(and(eq(emails.direction, "in"), isNull(emails.handledAt))).orderBy(asc(emails.receivedAt)).limit(20);
  const out: string[] = [];
  for (const w of waiting) { if (Date.now() > deadlineMs) break; try { out.push(await handleEmail(w)); } catch { out.push("failed, will retry"); } }
  return out.join(", ") || "nothing new";
}
/** A crash between claiming an email and acting on it would lose it, so claimed but unfinished ones are released. */
export async function releaseStuckEmails(): Promise<void> {
  await (await getDb()).update(emails).set({ handledAt: null }).where(and(eq(emails.direction, "in"), isNull(emails.actionTaken), lt(emails.handledAt, addMin(now(), -10))));
}
