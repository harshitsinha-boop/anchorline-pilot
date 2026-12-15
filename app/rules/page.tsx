import { Shell } from "@/components/Shell";
import { Card, Empty, KV, s, Tag } from "@/components/ui";
import { RULE_LABELS, type Rules } from "@/lib/config/rules";
import { fmtRule } from "@/lib/email/rule-engine";
import { getRulesPage } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Rules" };
const FIXED = ["Only Alpaca's paper address can be used. The system refuses to start with any other.", "It can only buy shares it has cash for, and only sell shares it holds. No short selling, borrowing, options or crypto.", "Every purchase needs a stored news item with a link, and a passed risk gate.", "Only one email address can change rules, and replies go nowhere else.", "Keys and passwords are never sent to anyone."];
export default async function Page() {
  const r = await getRulesPage();
  return (
    <Shell active="/rules" title="Rules" lead="What limits every trade today, and each change since the start. A change by email applies from the moment it is accepted.">
      <div className={s.cols}>
        <Card title={r ? `In force now: version ${r.current.version}` : "In force now"}>{r ? <KV rows={(Object.keys(r.current.rules) as (keyof Rules)[]).map((k) => [RULE_LABELS[k] ?? k, fmtRule(k, r.current.rules[k])])} /> : <Empty />}</Card>
        <div className={s.stack}>
          <Card title="History">{r ? <ul className={s.list}>{r.versions.map((v) => <li key={v.version}><div className={s.row}><Tag tone="violet">Version {v.version}</Tag><span className="muted">{v.at}</span><span className="muted">{v.trades} {v.trades === 1 ? "trade" : "trades"} used it</span></div>{v.diff.length ? <table className={s.table}><thead><tr><th>Rule</th><th>Before</th><th>After</th></tr></thead><tbody>{v.diff.map((d) => <tr key={d.label}><td>{d.label}</td><td className="muted">{d.before}</td><td><strong>{d.after}</strong></td></tr>)}</tbody></table> : <p>{v.note}</p>}{v.mail && <p className="muted">From the email “{v.mail.subject}”, sent by {v.mail.from}</p>}</li>)}</ul> : <Empty />}</Card>
          <Card title="What no email can change"><ul className={s.list}>{FIXED.map((x) => <li key={x}>{x}</li>)}</ul></Card>
          <Card title="Changes that need a code" lead="A single stock above 20%, cash below 5%, a daily loss limit above 10% or a stop wider than 10%. The system replies with a four-digit code, and the change applies only when that code comes back from the same address." />
        </div>
      </div>
    </Shell>
  );
}
