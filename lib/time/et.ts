const TZ = "America/New_York";
const IST = "Asia/Kolkata";
const fmt = new Map<string, Intl.DateTimeFormat>();
function f(tz: string, o: Intl.DateTimeFormatOptions, key: string) {
  const k = tz + key;
  let x = fmt.get(k);
  if (!x) { x = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", ...o }); fmt.set(k, x); }
  return x;
}
function parts(d: Date, tz: string) {
  const p = Object.fromEntries(f(tz, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }, "parts").formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) };
}
export const etParts = (d: Date) => { const p = parts(d, TZ); return { ...p, minutes: p.hour * 60 + p.minute, hhmm: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}` }; };
export const etDate = (d: Date) => parts(d, TZ).date;
export const hm = (s: string) => { const [h, m] = s.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };

/** ET wall-clock to UTC, correct on either side of a DST change. */
export function etToUtc(dateStr: string, time: string): Date {
  const want = Date.parse(`${dateStr}T${time}:00Z`);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = parts(new Date(guess), TZ);
    const seen = Date.parse(`${p.date}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:00Z`);
    if (seen === want) break;
    guess += want - seen;
  }
  return new Date(guess);
}
export const addMin = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);
export const addDays = (dateStr: string, n: number) => new Date(Date.parse(dateStr + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);

const clock = (d: Date, tz: string) => f(tz, { hour: "2-digit", minute: "2-digit" }, "hm").format(d);
const day = (d: Date, tz: string) => f(tz, { weekday: "short", day: "numeric", month: "short" }, "day").format(d).replace(",", "");
export const fmtEt = (d: Date) => `${day(d, TZ)}, ${clock(d, TZ)} ET`;
export const fmtIst = (d: Date) => `${day(d, IST)}, ${clock(d, IST)} IST`;
export const fmtBoth = (d: Date) => `${fmtIst(d)} (${clock(d, TZ)} ET)`;
/** Indian time as people say it: 2:30 PM. */
export const istClock = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: IST, hour: "numeric", minute: "2-digit" }).format(d).replace(/\s/, " ");
export const fmtDay = (dateStr: string) => day(new Date(dateStr + "T12:00:00Z"), "UTC");
