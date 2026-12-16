import { PortfolioChart } from "@/components/charts";
import { getPulse } from "@/lib/view/pulse";
import { Market, NextUp, Timeline } from "@/components/Pulse";
import { Shell } from "@/components/Shell";
import { Card, Empty, Ext, KV, pct, s, Tile, To, tone, usd } from "@/components/ui";
import { VERDICT_WORDS } from "@/lib/email/final";
import { fmtDay } from "@/lib/time/et";
import { getAnand, getAuditView, getChrome, getOverview, getOwner, getRulesPage } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Mr Anand's view" };
export default async function Page() {
  const [o, a, anand, own, rules, p, c] = await Promise.all([getOverview(), getAuditView(), getAnand(), getOwner(), getRulesPage(), getPulse(), getChrome()]);
  const most = 100 - (rules?.current.rules.min_cash_pct ?? 15);
  const live = o?.live ? o : null, v = own?.final?.verdict;
  const invested = a ? 100 - a.cashPct : null;
  return (
    <Shell active="/owner" title="Mr Anand's view" lead="How the money is doing, and what putting everything into the hottest stock would have done instead.">
      <Card>{live ? <div className={s.stack}><div><p className={s.hero}>{usd(live.equity)}</p><p style={{ fontSize: 22, marginTop: 12 }}><span className={tone(live.returnPct)}>{pct(live.returnPct)}</span> <span className="muted">since the start. The S&amp;P 500 moved {pct(live.spyPct)}.</span></p></div>{own?.summary && <><ul className={s.stack}>{own.summary.lines.map((l) => <li key={l}>{l}</li>)}</ul><p className="muted">Written by Gemini after the close on {fmtDay(own.summary.date)}, from that evening's figures.</p></>}</div> : <Empty>The figures start with the first trading day.</Empty>}</Card>
      {v && <Card title={`Final verdict: ${VERDICT_WORDS[v.verdict]}`} lead={v.recommendation}><div className={s.cols}><div><p className="muted">For</p><ul className={s.list}>{v.case_for.map((x) => <li key={x}>{x}</li>)}</ul></div><div><p className="muted">Against</p><ul className={s.list}>{v.case_against.map((x) => <li key={x}>{x}</li>)}</ul></div></div></Card>}
      {live && <div className={s.tiles}><Tile label="This system" value={pct(live.returnPct)} tone={tone(live.returnPct)} /><Tile label="S&P 500" value={pct(live.spyPct)} tone={tone(live.spyPct)} /><Tile label="All in the hottest stock" value={pct(live.anandPct)} tone={tone(live.anandPct)} note="Simulated, never traded" /></div>}
      <div className={s.cols}>
        <Card title="Best and worst trade">{live?.best ? <ul className={s.list}>{[["Best", live.best], ["Worst", live.worst!]].map(([l, t]) => { const x = t as NonNullable<typeof live.best>; return <li key={l as string}><div className={`${s.row} ${s.between}`}><span><span className="muted">{l as string}</span> <To href={`/trades/${x.id}`}>{x.ticker}</To></span><strong className={tone(x.returnPct)}>{pct(x.returnPct)}</strong></div><p className="muted">{x.reason}</p></li>; })}</ul> : <Empty>No trade has been completed yet.</Empty>}</Card>
        <Card title="How much is at risk">{a && invested !== null ? <div className={s.stack}><div><p><strong style={{ fontSize: 22 }}>{invested.toFixed(0)}%</strong> is in stocks, {a.cashPct.toFixed(0)}% is cash.</p><div className={s.bar} style={{ marginTop: 10 }} role="img" aria-label={`${invested.toFixed(0)} percent invested. At most ${most} percent may be.`}><i style={{ width: `${invested}%` }} /><b style={{ left: `${most}%` }} /></div><p className="muted" style={{ marginTop: 8 }}>The white mark is the most the rules allow.</p></div><KV rows={[["Largest single stock", a.largest ? `${a.largest}, ${a.largestPct.toFixed(1)}%` : "none"], ["Rules broken so far", <span key="b" className={a.breaches.length ? "down" : "up"}>{a.breaches.length}</span>]]} /></div> : <Empty />}</Card>
      </div>
      <Card><PortfolioChart points={live?.points ?? []} days={c?.pilot.days} table /></Card>
      <NextUp p={p} />
      <div className={s.cols}><Market p={p} /><Timeline p={p} /></div>
      <Card title="Anand mode, day by day" lead="Each morning it puts the whole $100,000 into the stock with the loudest news and sells at the close. This is a simulation for comparison. No order is ever placed.">
        {anand?.length ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Day</th><th>Stock</th><th>Why it was the hottest</th><th className={s.num}>That day</th><th className={s.num}>Would now be</th></tr></thead><tbody>{anand.map((x) => <tr key={x.date}><td data-l="Day" className={s.nowrap}>{fmtDay(x.date)}</td><td data-l="Stock">{x.ticker ?? "None"}</td><td className={s.full}>{x.url && x.title ? <Ext href={x.url}>{x.title}</Ext> : null} <span className="muted">{x.why}</span></td><td data-l="That day" className={`${s.num} ${tone(x.returnPct)}`}>{x.ticker && x.returnPct === null ? "still open" : pct(x.returnPct)}</td><td data-l="Would now be" className={s.num}>{usd(x.equity)}</td></tr>)}</tbody></table></div> : <Empty />}
      </Card>
    </Shell>
  );
}
