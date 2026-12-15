import postgres from "postgres";

export const isLocalHost = (url: string): boolean => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
/**
 * Which server to use, or null for the built-in database. Demonstration mode never touches a remote one: fictional rows
 * in the live database would stop trading until they were removed.
 */
export const serverFor = (e: { DATABASE_URL?: string; MOCK_MODE: boolean }): string | null => (e.DATABASE_URL && (!e.MOCK_MODE || isLocalHost(e.DATABASE_URL)) ? e.DATABASE_URL : null);
/** Every connection that leaves this machine is encrypted: the driver's own default is plain text. */
export function connect(url: string, max: number) {
  // prepare:false because Supabase's transaction pooler does not support prepared statements.
  return postgres(url, { prepare: false, max, idle_timeout: 20, connect_timeout: 10, ssl: isLocalHost(url) ? false : "require", onnotice: () => undefined });
}
