import { resetBroker } from "@/lib/broker";
import { resetDbHandle } from "@/lib/db";
import { resetMailer } from "@/lib/email/mailer";
import { setNow } from "@/lib/time/clock";
import { etToUtc } from "@/lib/time/et";
/** A clean database and broker for each test file. */
export function fresh(date = "2026-12-14", time = "04:00"): void { resetDbHandle(); resetBroker(); resetMailer(); setNow(etToUtc(date, time)); }
export const go = (date: string, time: string) => setNow(etToUtc(date, time));
