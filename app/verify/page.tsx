import { Shell } from "@/components/Shell";
import { Card, Empty, Ext, KV, s, Tag, To } from "@/components/ui";
import { env } from "@/lib/config/env";
import { fmtBoth } from "@/lib/time/et";
import { getAuditView, getInbox, getRulesPage, getTrades } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "How to verify" };
export default async function Page() {
  const [tr, a, r, m] = await Promise.all([getTrades(), getAuditView(), getRulesPage(), getInbox()]);
  const rows = (tr ?? []).filter((t) => t.status !== "cancelled"), pick = rows.filter((t) => t.status === "closed").slice(0, 5), show = pick.length ? pick : rows.slice(0, 5), one = show[0];
  const sha = process.env.VERCEL_GIT_COMMIT_SHA, repo = env().GITHUB_REPO_URL?.replace(/\/$/, "");
  const change = r?.versions.find((v) => v.mail);
  return (
    <Shell active="/verify" title="Check it yourself in five steps" lead="You don't need to take this system's word for anything. Each step compares a page here with a record held somewhere else.">
      <ol className={s.steps}>
        <li><Card title="Find a trade at the broker" lead="Open the Alpaca paper account and go to its orders. The client order ID on each buy is the trade ID shown here.">{show.length ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Client order ID</th><th>Alpaca order ID</th><th>Bought</th><th>Record</th></tr></thead><tbody>{show.map((t) => <tr key={t.id}><td className={s.full}><To href={`/trades/${t.id}`}>{t.id}</To></td><td className={`${s.full} mono`}>{t.order}</td><td data-l="Bought">{t.qty} {t.ticker} at ${t.price?.toFixed(2)}</td><td>{t.verified === "alpaca_verified" ? <Tag tone="good">✓ Alpaca-verified</Tag> : <Tag>Waiting</Tag>}</td></tr>)}</tbody></table></div> : <Empty>The first trades appear after the next market open.</Empty>}</Card></li>
        <li><Card title="Follow it back to the news" lead="Every trade card links to the original story and keeps a copy of the text as it was then. The button on the card recomputes the text's fingerprint in your browser.">{one ? <KV rows={[["Trade", <To key="t" href={`/trades/${one.id}`}>{one.id}</To>], ["Story", <Ext key="u" href={one.url}>{one.news}</Ext>], ["Published", fmtBoth(new Date(one.publishedAt))], ["Bought", one.bought]]} /> : <Empty />}</Card></li>
        <li><Card title="Test the rules against the broker" lead="These figures come from Alpaca's account, orders and positions. Compare them with what Alpaca shows you.">{a ? <><KV rows={a.checks.map((c) => [c.label, <span key={c.key}>{c.value} <Tag tone={c.pending ? "warn" : c.ok ? "good" : "bad"}>{c.pending ? "Being corrected" : c.ok ? "✓ Held" : "✕ Broken"}</Tag></span>])} /><p className="muted" style={{ marginTop: 12 }}>Checked {fmtBoth(new Date(a.at))}. Breaches ever recorded: {a.breaches.length}.</p></> : <Empty />}</Card></li>
        <li><Card title="See a rule change take effect" lead="Find the email in the inbox, the new version in the rule history, and the version number printed on every trade made after it.">{change ? <KV rows={[["Email", <To key="i" href="/inbox">{change.mail!.subject}</To>], ["Became", <To key="r" href="/rules">version {change.version}</To>], ["Changed", change.diff.map((d) => `${d.label}: ${d.before} → ${d.after}`).join("; ")], ["Trades made under it", String(change.trades)]]} /> : <Empty>No rule has been changed by email yet. {m ? `${m.received.length} ${m.received.length === 1 ? "email has" : "emails have"} arrived.` : ""}</Empty>}</Card></li>
        <li><Card title="Match this site to its code" lead="This page names the exact version of the code it runs on. The tests behind each rule are in the same place.">{sha ? <KV rows={[["Running version", repo ? <Ext key="c" href={`${repo}/commit/${sha}`}>{sha.slice(0, 12)}</Ext> : <span key="c" className="mono">{sha}</span>], ...(repo ? [["Test results", <Ext key="a" href={`${repo}/actions`}>GitHub Actions</Ext>] as [string, React.ReactNode]] : [])]} /> : <Empty>The version is shown once the site is deployed.{repo && <> <Ext href={repo}>Open the code</Ext></>}</Empty>}</Card></li>
      </ol>
    </Shell>
  );
}
