import { describe, expect, it } from "vitest";
import { mockSessions } from "@/lib/mock/world";
import { etDate, etParts, etToUtc, fmtBoth } from "@/lib/time/et";
import { computeDeadline, holdingDay, inWindow, nextSession, prevSession, sessionsLeft, toSession } from "@/lib/time/sessions";
const iso = (d: Date | null) => d?.toISOString() ?? null;
describe("New York time", () => {
  it("is right on both sides of the clock changes", () => {
    expect(iso(etToUtc("2026-12-15", "09:30"))).toBe("2026-12-15T14:30:00.000Z"); expect(iso(etToUtc("2026-07-15", "09:30"))).toBe("2026-07-15T13:30:00.000Z");
    expect(iso(etToUtc("2026-11-01", "09:30"))).toBe("2026-11-01T14:30:00.000Z"); expect(iso(etToUtc("2027-03-14", "09:30"))).toBe("2027-03-14T13:30:00.000Z");
  });
  it("takes the date from New York, not from UTC or India", () => { expect(etDate(new Date("2026-12-16T03:00:00Z"))).toBe("2026-12-15"); expect(etParts(new Date("2026-12-16T03:00:00Z")).hhmm).toBe("22:00"); });
  it("shows India and New York together", () => { expect(fmtBoth(etToUtc("2026-12-15", "08:45"))).toBe("Tue 15 Dec, 19:15 IST (08:45 ET)"); });
});
describe("trading days", () => {
  const ss = mockSessions("2026-12-01", "2027-01-31");
  it("skips weekends and holidays", () => { const d = ss.map((s) => s.date); expect(d).not.toContain("2026-12-19"); expect(d).not.toContain("2026-12-25"); expect(d).not.toContain("2027-01-01"); expect(inWindow(ss, "2026-12-14", "2026-12-18")).toHaveLength(5); });
  it("puts the deadline at 15:50 on the third session", () => { expect(iso(computeDeadline("2026-12-14", ss, 3, "2026-12-18"))).toBe(iso(etToUtc("2026-12-16", "15:50"))); });
  it("counts across a weekend", () => { expect(iso(computeDeadline("2026-12-11", ss, 3, "2026-12-18"))).toBe(iso(etToUtc("2026-12-15", "15:50"))); });
  it("counts across Christmas and uses the early close", () => {
    expect(iso(computeDeadline("2026-12-23", ss, 2, "2027-01-29"))).toBe(iso(etToUtc("2026-12-24", "12:50")));
    expect(iso(computeDeadline("2026-12-23", ss, 3, "2027-01-29"))).toBe(iso(etToUtc("2026-12-28", "15:50")));
  });
  it("sells before a weekend when told to", () => {
    expect(iso(computeDeadline("2026-12-17", ss, 2, "2026-12-31", 10, false))).toBe(iso(etToUtc("2026-12-18", "15:50")));
    expect(iso(computeDeadline("2026-12-18", ss, 2, "2026-12-31", 10, false))).toBe(iso(etToUtc("2026-12-18", "15:50")));
    expect(iso(computeDeadline("2026-12-21", ss, 2, "2026-12-31", 10, false))).toBe(iso(etToUtc("2026-12-22", "15:50")));
  });
  it("never goes past the end of the pilot", () => { expect(iso(computeDeadline("2026-12-17", ss, 3, "2026-12-18"))).toBe(iso(etToUtc("2026-12-18", "15:50"))); expect(computeDeadline("2026-12-19", ss, 3, "2026-12-31")).toBeNull(); });
  it("numbers holding days from one", () => { expect(holdingDay("2026-12-11", "2026-12-11", ss)).toBe(1); expect(holdingDay("2026-12-11", "2026-12-15", ss)).toBe(3); });
  it("finds neighbours and what is left", () => { expect(prevSession(ss, "2026-12-14")?.date).toBe("2026-12-11"); expect(nextSession(ss, "2026-12-24")?.date).toBe("2026-12-28"); expect(sessionsLeft(inWindow(ss, "2026-12-14", "2026-12-18"), etToUtc("2026-12-16", "16:01"), "2026-12-18")).toBe(2); });
  it("reads Alpaca's calendar rows", () => { const s = toSession({ date: "2026-11-27", open: "09:30", close: "13:00" }); expect(iso(s.close)).toBe("2026-11-27T18:00:00.000Z"); });
});
