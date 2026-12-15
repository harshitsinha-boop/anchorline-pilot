import { isMock } from "../config/env";
import { kvGet } from "../db";
import { setNow } from "../time/clock";
/** Seeded demo data lives on the pilot's dates, so the demo's clock stands still at the moment the simulation stopped. */
export async function syncDemoClock(): Promise<string | null> {
  if (!isMock()) return null;
  const c = await kvGet<string>("demo_clock");
  if (c) setNow(new Date(c));
  return c;
}
