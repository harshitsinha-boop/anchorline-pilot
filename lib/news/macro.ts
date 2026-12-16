import { z } from "zod";
import { env, isMock } from "../config/env";
import { LIMITS } from "../config/rules";
import { kvGet, kvSet } from "../db";
import { addMin, etToUtc } from "../time/et";
import { getJson } from "./http";

export interface MacroRelease { date: string; time: string; name: string; major: boolean; url: string }
const BLS = "https://www.bls.gov/schedule/2026/12_sched_list.htm", CENSUS = "https://www.census.gov/economic-indicators/calendar-listview-2026.html", BEA = "https://www.bea.gov/news/schedule", FED = "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";
/** Copied from the official release calendars on 2026-12-15 and 16. Major releases pause new entries for 10 minutes on either side. */
export const MACRO: MacroRelease[] = [
  { date: "2026-12-15", time: "08:30", name: "Producer Price Index (November)", major: true, url: "https://www.bls.gov/schedule/news_release/ppi.htm" },
  { date: "2026-12-16", time: "08:30", name: "Advance retail sales (November)", major: true, url: CENSUS },
  { date: "2026-12-16", time: "10:00", name: "Business inventories and sales (October)", major: false, url: CENSUS },
  { date: "2026-12-16", time: "10:00", name: "Employer Costs for Employee Compensation (September)", major: false, url: BLS },
  { date: "2026-12-17", time: "08:30", name: "Housing starts and building permits (November)", major: false, url: CENSUS },
  { date: "2026-12-17", time: "08:30", name: "Import and export price indexes (November)", major: false, url: BLS },
  { date: "2026-12-18", time: "08:30", name: "International transactions (Q3)", major: false, url: BEA },
  { date: "2026-12-18", time: "10:00", name: "State employment and unemployment (November)", major: false, url: BLS },
  { date: "2026-12-23", time: "08:30", name: "GDP, third estimate (Q3)", major: true, url: BEA },
  { date: "2026-12-23", time: "08:30", name: "Personal income and outlays, PCE prices (November)", major: true, url: BEA },
  { date: "2026-12-23", time: "08:30", name: "Durable goods orders, advance (November)", major: false, url: CENSUS },
  { date: "2026-12-23", time: "10:00", name: "New residential sales (November)", major: false, url: CENSUS },
  { date: "2027-01-08", time: "08:30", name: "Employment Situation (December)", major: true, url: "https://www.bls.gov/schedule/2027/01_sched_list.htm" },
  { date: "2027-01-13", time: "08:30", name: "Consumer Price Index (December)", major: true, url: "https://www.bls.gov/schedule/2027/01_sched_list.htm" },
  { date: "2027-01-27", time: "14:00", name: "FOMC rate decision", major: true, url: FED },
];
const FRED_MAJOR: Record<number, string> = { 10: "Consumer Price Index", 46: "Producer Price Index", 50: "Employment Situation", 9: "Advance retail sales", 53: "Gross Domestic Product", 54: "Personal income and outlays" };

/** The saved calendar, plus FRED's release dates when a free key is set (covers windows outside the saved one). */
export async function macroFor(date: string): Promise<MacroRelease[]> {
  const saved = MACRO.filter((m) => m.date === date);
  const key = env().FRED_API_KEY;
  if (isMock() || !key) return saved;
  const cacheKey = `fred:${date}`;
  let extra = await kvGet<MacroRelease[]>(cacheKey);
  if (!extra) {
    try {
      const r = z.object({ release_dates: z.array(z.object({ release_id: z.number(), date: z.string() })) }).parse(await getJson(`https://api.stlouisfed.org/fred/releases/dates?${new URLSearchParams({ api_key: key, file_type: "json", realtime_start: date, realtime_end: date, include_release_dates_with_no_data: "true", limit: "500" })}`));
      extra = r.release_dates.filter((x) => x.date === date && FRED_MAJOR[x.release_id]).map((x) => ({ date, time: "08:30", name: FRED_MAJOR[x.release_id]!, major: true, url: `https://fred.stlouisfed.org/release?rid=${x.release_id}` }));
      await kvSet(cacheKey, extra);
    } catch { extra = []; }
  }
  return [...saved, ...extra.filter((x) => !saved.some((s) => s.name.slice(0, 12).toLowerCase() === x.name.slice(0, 12).toLowerCase()))];
}
export function inBlackout(rel: MacroRelease[], at: Date): MacroRelease | null {
  return rel.find((r) => { const t = etToUtc(r.date, r.time); return r.major && at >= addMin(t, -LIMITS.macroBlackoutMin) && at <= addMin(t, LIMITS.macroBlackoutMin); }) ?? null;
}
