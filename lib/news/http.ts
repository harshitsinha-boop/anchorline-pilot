import { env } from "../config/env";
const GENERIC_UA = "AnchorlinePilot/1.0 (paper-trading research)";
export const uaFor = (url: string) => (/(^|\.)sec\.gov$/.test(new URL(url).hostname) ? env().SEC_USER_AGENT ?? GENERIC_UA : GENERIC_UA);
export async function getText(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<string> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(init?.timeoutMs ?? 12_000), headers: { "user-agent": uaFor(url), accept: "*/*", ...init?.headers } });
  if (!res.ok) throw new Error(`${new URL(url).hostname} answered ${res.status}`);
  return res.text();
}
export const getJson = async (url: string, init?: RequestInit & { timeoutMs?: number }): Promise<unknown> => JSON.parse(await getText(url, init));
