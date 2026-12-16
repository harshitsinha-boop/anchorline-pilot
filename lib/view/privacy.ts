import { env } from "../config/env";

const ADDRESS = /([A-Z0-9])[A-Z0-9._%+'-]*(@[A-Z0-9.-]+\.[A-Z]{2,})/gi;
/** The pages are public. Only the report's recipient and the system's own inbox are shown in full; every other address is shortened. */
export function hideAddresses(text: string): string {
  const open = [env().REPORT_TO, env().AGENTMAIL_INBOX_ID, "pilot@mock.invalid"].map((x) => x?.trim().toLowerCase());
  return text.replace(ADDRESS, (all, first: string, domain: string) => (open.includes(all.toLowerCase()) ? all : `${first}…${domain}`));
}
/** A confirmation code proves that its sender can read the control mailbox, so the public page must never show one. */
export const hideCodes = (text: string): string => text.replace(/\b(CONFIRM[\s:#-]*)\d{4}\b/gi, "$1••••");
