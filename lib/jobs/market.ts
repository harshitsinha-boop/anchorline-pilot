import { getBroker } from "../broker";
import { kvSet } from "../db";
import { now } from "../time/clock";
import { addDays, etDate } from "../time/et";
import { liveTrades } from "./portfolio";

export interface MarketChart { at: string; symbol: "SPY"; bars: { date: string; close: number }[] }
/** Pages are saved copies and may not call the broker, so the market graph is fetched here and read from the database. */
export async function saveMarketChart(): Promise<string> {
  const today = etDate(now());
  const bars = ((await getBroker().getDailyBars(["SPY"], addDays(today, -60), today)).get("SPY") ?? []).slice(-30).map((b) => ({ date: b.date, close: b.close }));
  if (bars.length < 2) return "no prices for the market graph yet";
  await kvSet("market_chart", { at: now().toISOString(), symbol: "SPY", bars } satisfies MarketChart);
  return `${bars.length} days of SPY saved`;
}

/** Index funds stand in for the indexes, because Alpaca prices funds and shares, not indexes. */
export const TAPE: [string, string][] = [["SPY", "S&P 500"], ["QQQ", "Nasdaq 100"], ["DIA", "Dow 30"], ["IWM", "Small companies"], ["XLK", "Technology"], ["XLF", "Banks"], ["XLV", "Health care"], ["XLE", "Energy"], ["GLD", "Gold"], ["TLT", "US bonds"]];
export interface Tape { at: string; items: { symbol: string; name: string; last: number; pct: number; held: boolean }[] }
export async function saveTape(): Promise<string> {
  const held = (await liveTrades()).map((t) => t.ticker);
  const all: [string, string, boolean][] = [...TAPE.map(([s, n]): [string, string, boolean] => [s, n, false]), ...held.map((s): [string, string, boolean] => [s, "Held now", true])];
  const snaps = await getBroker().getSnaps(all.map((x) => x[0]));
  const items = all.flatMap(([symbol, name, h]) => { const s = snaps.get(symbol); return s?.last && s.prevClose ? [{ symbol, name, last: s.last, pct: (s.last / s.prevClose - 1) * 100, held: h }] : []; });
  // An old price must never look like a new one, so a failed read keeps the last strip with its own time.
  if (!items.length) return "no prices for the market strip";
  await kvSet("market_tape", { at: now().toISOString(), items } satisfies Tape);
  return `${items.length} prices saved`;
}
