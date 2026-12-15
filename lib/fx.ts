import { desc } from "drizzle-orm";
import { z } from "zod";
import { isMock } from "./config/env";
import { getDb } from "./db";
import { fxRates } from "./db/schema";
import { getJson } from "./news/http";
import { now } from "./time/clock";
import { etDate } from "./time/et";

export const FX_URL = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR";
export async function refreshFx(): Promise<string> {
  const db = await getDb();
  if (isMock()) { await db.insert(fxRates).values({ date: etDate(now()), usdInr: 90, source: "Mock rate" }).onConflictDoNothing(); return "mock rate"; }
  const r = z.object({ date: z.string(), rates: z.object({ INR: z.number().positive() }) }).parse(await getJson(FX_URL));
  await db.insert(fxRates).values({ date: r.date, usdInr: r.rates.INR, source: "Frankfurter (European Central Bank reference rate)" }).onConflictDoUpdate({ target: fxRates.date, set: { usdInr: r.rates.INR } });
  return `1 USD = ${r.rates.INR} INR on ${r.date}`;
}
export async function latestFx() { return (await (await getDb()).select().from(fxRates).orderBy(desc(fxRates.date)).limit(1))[0] ?? null; }
