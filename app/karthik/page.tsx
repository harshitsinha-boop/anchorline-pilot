import { PortfolioChart } from "@/components/charts";
import { getPulse } from "@/lib/view/pulse";
import { Flow, Market, NextUp, Results, Stories, Timeline } from "@/components/Pulse";
import { Shell } from "@/components/Shell";
import { TradesTable } from "@/components/TradesTable";
import { Card, Empty, pct, s, Tag, Tile, To, tone, usd } from "@/components/ui";
import { fmtBoth, fmtDay } from "@/lib/time/et";
import { getAuditView, getChrome, getCosts, getIdeas, getInbox, getOverview, getRulesPage, getSources, getTrades } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Karthik's view" };
export default async function Page() {
  const [o, a, costs, trades, rules, mail, ideas, src, p, c] = await Promise.all([getOverview(), getAuditView(), getCosts(), getTrades(), getRulesPage(), getInbox(), getIdeas(), getSources(), getPulse(), getChrome()]);
  const live = o?.live ? o : null;
  return (
    <Shell active="/karthik" title="Karthik's view" lead="Everything the system holds, has done, has cost and has learned.">
      <NextUp p={p} />
      <div className={s.tiles}>
        <Tile label="Portfolio" value={live ? usd(live.equity) : "No data yet"} note={live ? <span className={tone(live.returnPct)}>{pct(live.returnPct)} since the start</span> : undefined} />
        <Tile label="S&P 500, same days" value={live ? pct(live.spyPct) : "No data yet"} note="SPY, the index fund" />
        <Tile label="Completed trades" value={live ? `${live.completed} of ${live.target}` : "No data yet"} note={live ? (live.completed >= live.target ? "Target met" : live.pace.sessionsLeft ? `${live.pace.requiredPerSession.toFixed(1)} a day needed` : "No trading days left") : undefined} />
        <Tile label="Win rate" value={live?.winRate != null ? `${live.winRate.toFixed(0)}%` : "No data yet"} note={live ? `${live.wins} of ${live.completed}` : undefined} />
        <Tile label="Largest fall from a peak" value={live ? pct(live.maxDrawdownPct) : "No data yet"} />
      </div>
      <Card><PortfolioChart points={live?.points ?? []} days={c?.pilot.days} table /></Card>
      <Flow p={p} />
      <Results rows={trades ?? []} />
      <div className={s.cols}><Timeline p={p} /><div className={s.stack}><Stories p={p} /><Market p={p} /></div></div>
      <Card title="Is it keeping to the rules?" lead={a ? `Worked out from Alpaca's own account, orders and positions at ${fmtBoth(new Date(a.at))}, not from this system's notes.` : undefined}>
        {a ? <div className={s.stack}>
          <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Rule</th><th>Now</th><th>Limit</th><th>State</th></tr></thead><tbody>{a.checks.map((c) => <tr key={c.key}><td className={s.full}>{c.label}</td><td data-l="Now">{c.value}</td><td data-l="Limit">{c.limit}</td><td>{c.pending ? <Tag tone="warn">Being corrected</Tag> : c.ok ? <Tag tone="good">✓ Held</Tag> : <Tag tone="bad">✕ Broken</Tag>}</td></tr>)}</tbody></table></div>
          <p>{a.breaches.length === 0 ? <span className="up">No breach has ever been recorded.</span> : <span className="down">{a.breaches.length} recorded: {a.breaches.map((b) => b.detail).join("; ")}</span>}</p>
        </div> : <Empty />}
      </Card>
      <Card title="Positions at the broker" lead="Each one has a fixed last moment by which it must be sold.">
        {a?.positions.length ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Stock</th><th className={s.num}>Shares</th><th className={s.num}>Share of portfolio</th><th className={s.num}>Gain or loss</th><th>Day held</th><th>Must be sold by</th></tr></thead><tbody>{a.positions.map((p) => <tr key={p.symbol}><td className={s.full}>{p.tradeId ? <To href={`/trades/${p.tradeId}`}>{p.symbol}</To> : p.symbol}</td><td data-l="Shares" className={s.num}>{p.qty}</td><td data-l="Share of portfolio" className={s.num}>{p.weightPct.toFixed(2)}%</td><td data-l="Gain or loss" className={`${s.num} ${tone(p.unrealized)}`}>{usd(p.unrealized)}</td><td data-l="Day held">{p.day === null ? "unknown" : `${p.day} of ${rules?.current.rules.max_hold_days ?? 3}`}</td><td data-l="Must be sold by">{p.deadline ? fmtBoth(new Date(p.deadline)) : "unknown"}</td></tr>)}</tbody></table></div> : <Empty>{a ? "Everything is in cash." : "No data yet."}</Empty>}
      </Card>
      <Card title="Trades"><TradesTable rows={trades ?? []} /></Card>
      <Card title="What it costs to run" lead="Gemini's usage is priced at Google's list price from the tokens each call reports. A free key is not actually charged. Monthly plans are divided by the days in the month.">
        {costs?.length ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Day</th><th>Gemini, by model</th><th className={s.num}>Gemini</th><th className={s.num}>Other services</th><th className={s.num}>Total</th><th className={s.num}>Per completed trade</th></tr></thead><tbody>{costs.map((c) => <tr key={c.date}><td className={s.full}>{fmtDay(c.date)}{c.estimated && <> <Tag>Estimate</Tag></>}</td><td data-l="Gemini, by model">{c.byModel.length ? c.byModel.map((m) => <div key={m.model}>{m.model}: {m.calls} calls, ${m.usd.toFixed(3)}</div>) : "No calls"}</td><td data-l="Gemini" className={s.num}>${c.llmUsd.toFixed(2)}</td><td data-l="Other services" className={s.num}>${(c.otherApiUsd + c.hostingUsd).toFixed(2)}</td><td data-l="Total" className={s.num}>${c.totalUsd.toFixed(2)}</td><td data-l="Per completed trade" className={s.num}>{c.costPerTrade === null ? "none closed" : `$${c.costPerTrade.toFixed(2)}`}</td></tr>)}</tbody></table></div> : <Empty />}
      </Card>
      <div className={s.cols}>
        <Card title="Rule changes">{rules?.versions.length ? <><ul className={s.list}>{rules.versions.slice(0, 4).map((v) => <li key={v.version}><div className={s.row}><Tag tone="violet">Version {v.version}</Tag><span className="muted">{v.at}</span></div>{v.diff.length ? v.diff.map((d) => <p key={d.label}>{d.label}: {d.before} → <strong>{d.after}</strong></p>) : <p>{v.note}</p>}</li>)}</ul><p><To href="/rules">Full rule history</To></p></> : <Empty />}</Card>
        <Card title="Latest emails">{mail?.received.length ? <><ul className={s.list}>{mail.received.slice(0, 5).map((m) => <li key={m.id}><div className={s.row}><strong>{m.subject}</strong>{m.control ? <Tag tone="violet">Karthik</Tag> : <Tag>Other sender</Tag>}</div><p className="muted">{m.action ?? "Waiting to be handled"}</p></li>)}</ul><p><To href="/inbox">Whole inbox</To></p></> : <Empty>No email has arrived yet.</Empty>}</Card>
        <Card title="Ideas it passed on">{ideas?.ideas.length ? <><ul className={s.list}>{ideas.ideas.slice(0, 5).map((i) => <li key={i.id}><strong>{i.ticker}: {i.title}</strong><p className="muted">{i.reasons[0]}</p></li>)}</ul><p><To href="/ideas">Every idea it passed on</To></p></> : <Empty />}</Card>
        <Card title="Source trust">{src?.list.length ? <><ul className={s.list}>{src.list.slice(0, 7).map((x) => <li key={x.key}><div className={`${s.row} ${s.between}`}><span>{x.name}</span><strong>{x.trust.toFixed(2)}</strong></div><div className={s.bar}><i style={{ width: `${x.trust * 100}%` }} /><b style={{ left: `${x.start * 100}%` }} /></div></li>)}</ul><p className="muted">The white mark is where each source started. <To href="/sources">How trust is earned</To></p></> : <Empty />}</Card>
      </div>
    </Shell>
  );
}
