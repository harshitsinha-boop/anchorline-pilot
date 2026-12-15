import { addMin, etToUtc } from "./et";

export interface Session { date: string; open: Date; close: Date }
export const toSession = (c: { date: string; open: string; close: string }): Session => ({ date: c.date, open: etToUtc(c.date, c.open), close: etToUtc(c.date, c.close) });

/** Sessions inside the pilot window. Weekends and holidays are absent because the calendar omits them. */
export const inWindow = (all: Session[], start: string, end: string) => all.filter((s) => s.date >= start && s.date <= end);

/** Entry day is day 1, so a 3-day limit means out by the third session, or the last pilot session if sooner. */
export function computeDeadline(entryDate: string, sessions: Session[], maxHoldDays: number, pilotEnd: string, minutesBeforeClose = 10): Date | null {
  const i = sessions.findIndex((s) => s.date === entryDate);
  if (i < 0 || entryDate > pilotEnd) return null;
  const last = sessions.reduce((a, s, j) => (s.date <= pilotEnd ? j : a), -1);
  const target = sessions[Math.min(i + maxHoldDays - 1, last)];
  return target ? addMin(target.close, -minutesBeforeClose) : null;
}
/** Trading day number of a holding on a date: 1 on the entry day. */
export function holdingDay(entryDate: string, on: string, sessions: Session[]): number {
  return sessions.filter((s) => s.date >= entryDate && s.date <= on).length;
}
export const sessionsLeft = (sessions: Session[], at: Date, end: string) => sessions.filter((s) => s.date <= end && s.close > at).length;
export const prevSession = (sessions: Session[], date: string) => [...sessions].reverse().find((s) => s.date < date) ?? null;
export const nextSession = (sessions: Session[], date: string) => sessions.find((s) => s.date > date) ?? null;
