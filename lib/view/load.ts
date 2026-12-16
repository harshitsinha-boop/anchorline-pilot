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
const LIMIT_MS = 20_000;
/**
 * Every page reads through here. A build must succeed before the database exists, so it renders "no data yet" instead.
 * At run time a failure is thrown on purpose: Next then keeps serving the last good copy of the page.
 */
export async function load<T>(fn: () => Promise<T>): Promise<T | null> {
  if (building() && !env().DATABASE_URL) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // A lost reply must not hold a page for ever. Next keeps the last good copy when this throws.
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("the database took too long to answer")), LIMIT_MS); });
    return await Promise.race([late, (async () => { await syncDemoClock(); return (await demoRowsInProduction()) ? null : await fn(); })()]);
  } catch (e) {
    if (!building()) throw new Error(redactSecrets(e instanceof Error ? e.message : String(e)));
    console.warn("[build] page built without data:", redactSecrets(e instanceof Error ? e.message : String(e)).slice(0, 200));
    return null;
  } finally { clearTimeout(timer); }
}
export const loader = <A extends unknown[], T>(fn: (...a: A) => Promise<T>) => cache((...a: A) => load(() => fn(...a)));
