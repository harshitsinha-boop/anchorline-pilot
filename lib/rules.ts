import { asc } from "drizzle-orm";
import { DEFAULT_RULES, rulesSchema, type RulePatch, type Rules } from "./config/rules";
import { getDb } from "./db";
import { rulesVersions, type RulesVersion } from "./db/schema";
import { now } from "./time/clock";

export interface CurrentRules { version: number; effectiveAt: Date; rules: Rules }
export const diffRules = (a: Rules, b: Rules) => (Object.keys(b) as (keyof Rules)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((field) => ({ field, before: a[field], after: b[field] }));

export async function listRuleVersions(): Promise<RulesVersion[]> { return (await getDb()).select().from(rulesVersions).orderBy(asc(rulesVersions.version)); }
/**
 * The rules in force at a moment. Versions are stored as patches and applied in order, so a change dated for
 * later never overwrites one that arrives in between.
 */
export async function getRules(at: Date = now()): Promise<CurrentRules> {
  let rows = await listRuleVersions();
  if (!rows.length) {
    await (await getDb()).insert(rulesVersions).values({ version: 1, effectiveAt: now(), rules: DEFAULT_RULES, patch: {}, diff: [], source: "default", confirmed: true, note: "Starting rules from the brief" }).onConflictDoNothing();
    rows = await listRuleVersions();
  }
  // Version 1 is read as it was saved, so a later change to the defaults never rewrites what was in force. Rules added since keep their old behaviour.
  let rules: Rules = { ...DEFAULT_RULES, hold_over_weekend: true, ...(rows[0]!.rules as Partial<Rules>) }, version = 1, effectiveAt = rows[0]!.effectiveAt;
  for (const r of rows) if (r.confirmed && (r.effectiveAt <= at || r.version === 1)) { rules = { ...rules, ...r.patch }; version = r.version; effectiveAt = r.effectiveAt; }
  return { version, effectiveAt, rules: rulesSchema.parse(rules) };
}
export async function addRuleVersion(patch: RulePatch, o: { source: string; emailId?: number; note?: string; effectiveAt?: Date }): Promise<CurrentRules & { diff: ReturnType<typeof diffRules> }> {
  const rows = await listRuleVersions();
  const base = await getRules(o.effectiveAt && o.effectiveAt > now() ? o.effectiveAt : now());
  const rules = rulesSchema.parse({ ...base.rules, ...patch });
  const diff = diffRules(base.rules, rules);
  const version = Math.max(...rows.map((r) => r.version), 1) + 1;
  const effectiveAt = o.effectiveAt ?? now();
  await (await getDb()).insert(rulesVersions).values({ version, effectiveAt, rules, patch, diff, source: o.source, emailId: o.emailId, confirmed: true, note: o.note });
  return { version, effectiveAt, rules, diff };
}
