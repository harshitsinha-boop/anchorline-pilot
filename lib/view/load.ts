import { cache } from "react";
import { env, isMock, redactSecrets } from "../config/env";
import { countDemoRows } from "../db";
import { syncDemoClock } from "../ops/clock";

const building = () => process.env.NEXT_PHASE === "phase-production-build";
const g = globalThis as unknown as { __demoCheck?: { at: number; n: number } };
/** Production never shows demo rows. Counting twenty tables is slow, so the answer is kept for a minute. */
export async function demoRowsInProduction(): Promise<number> {
  if (isMock()) return 0;
  if (!g.__demoCheck || Date.now() - g.__demoCheck.at > 60_000) g.__demoCheck = { at: Date.now(), n: await countDemoRows() };
  return g.__demoCheck.n;
}
/**
 * Every page reads through here. A build must succeed before the database exists, so it renders "no data yet" instead.
 * At run time a failure is thrown on purpose: Next then keeps serving the last good copy of the page.
 */
export async function load<T>(fn: () => Promise<T>): Promise<T | null> {
  if (building() && !env().DATABASE_URL) return null;
  try {
    await syncDemoClock();
    if (await demoRowsInProduction()) return null;
    return await fn();
  } catch (e) {
    if (!building()) throw new Error(redactSecrets(e instanceof Error ? e.message : String(e)));
    console.warn("[build] page built without data:", redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200));
    return null;
  }
}
export const loader = <A extends unknown[], T>(fn: (...a: A) => Promise<T>) => cache((...a: A) => load(() => fn(...a)));
