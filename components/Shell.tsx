import Link from "next/link";
import { env, isMock } from "@/lib/config/env";
import { demoRowsInProduction } from "@/lib/view/load";
import { getChrome } from "@/lib/view/data";
import { Ago } from "./Live";
import { Nav } from "./Nav";
import { Card, s } from "./ui";
const SUB = [["/trades", "Trades"], ["/news", "News"], ["/ideas", "Ideas skipped"], ["/rules", "Rules"], ["/inbox", "Inbox"], ["/sources", "Sources"], ["/status", "Status"], ["/karthik", "Karthik"], ["/family/family-01", "Family"], ["/owner", "Owner"], ["/verify", "Verify"]] as const;
export const Foot = () => <footer className={s.foot}><p>Paper trading with no real money. A learning exercise; nothing here is investment advice.</p><p>Prices and fills: Alpaca{isMock() ? " (simulated here)" : ""}. News belongs to its publishers and is quoted in short excerpts.{env().GITHUB_REPO_URL && <> <a className="link" href={env().GITHUB_REPO_URL}>Source code</a></>}</p></footer>;
/** Shown instead of any figures if demo rows are found while the system is live. */
export async function DemoBlock() { const blocked = await demoRowsInProduction().catch(() => 0); return blocked ? <Card className={s.alert} title="Figures are hidden"><p>The database still holds {blocked} demonstration rows, so nothing is shown. The owner needs to run npm run reset-demo.</p></Card> : null; }
export async function Shell({ active, title, lead, pick, children }: { active: string; title: string; lead?: React.ReactNode; pick?: React.ReactNode; children: React.ReactNode }) {
  const c = await getChrome();
  return (
    <div className={s.page}>
      <div className={s.glow} aria-hidden />
      <Nav active={active} />
      <nav className={s.sub} aria-label="Sections">{SUB.map(([h, l]) => <Link key={h} href={h} aria-current={h === active || (h.startsWith("/family") && active.startsWith("/family")) ? "page" : undefined}>{l}</Link>)}</nav>
      <main>
        <div className={s.head}>
          <h1>{title}</h1>{lead && <p>{lead}</p>}{pick}
          {c && <div className={s.facts}><span className={c.marketOpen ? s.dotg : s.dotr}>US market {c.marketOpen ? "open" : "closed"}</span>{c.account && <span>Paper account <b>{c.account}</b></span>}{c.reconciledAt && <span>Checked with Alpaca <b><Ago at={c.reconciledAt} now={c.now} frozen={c.frozen} /></b></span>}<span>Rules <b>version {c.ruleVersion}</b></span><span><b>{c.hold}</b></span>{c.paused && <b className="down">Trading is paused</b>}</div>}
        </div>
        <div className={s.stack}><DemoBlock />{children}</div>
      </main>
      <Foot />
    </div>
  );
}
