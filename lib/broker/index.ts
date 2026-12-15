import { isMock } from "../config/env";
import { now } from "../time/clock";
import { addDays, etDate } from "../time/et";
import type { Session } from "../time/sessions";
import { env } from "../config/env";
import { AlpacaBroker } from "./alpaca";
import { MockBroker } from "./mock";
import type { Broker } from "./types";

// On globalThis so that route handlers and pages, which are bundled apart, share one instance.
const g = globalThis as unknown as { __anchorlineBroker?: Broker };
let cal: { key: string; at: number; sessions: Session[] } | null = null;
export function getBroker(): Broker { return (g.__anchorlineBroker ??= isMock() ? new MockBroker() : new AlpacaBroker()); }
export function resetBroker(): void { g.__anchorlineBroker = undefined; cal = null; }

/** Trading sessions from two weeks before the pilot to a month after it, cached for an hour. */
export async function getSessions(): Promise<Session[]> {
  const e = env();
  const start = addDays(e.PILOT_START < etDate(now()) ? e.PILOT_START : etDate(now()), -14);
  const end = addDays(e.PILOT_END > etDate(now()) ? e.PILOT_END : etDate(now()), 30);
  const key = start + end;
  if (cal && cal.key === key && Date.now() - cal.at < 3_600_000) return cal.sessions;
  cal = { key, at: Date.now(), sessions: await getBroker().getSessions(start, end) };
  return cal.sessions;
}
