import { Shell } from "@/components/Shell";
import { Card, Empty, KV, s, Tag, usd } from "@/components/ui";
import { getSources } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Sources" };
const KIND: Record<string, string> = { primary: "First-hand", wire: "Press wire", media: "News desk", aggregator: "Collected from others" };
function Line({ v, name }: { v: number[]; name: string }) {
  if (v.length < 2) return null;
  const lo = Math.min(...v) - 0.02, hi = Math.max(...v) + 0.02, p = v.map((x, i) => `${((i / (v.length - 1)) * 200).toFixed(1)},${(38 - ((x - lo) / (hi - lo)) * 36).toFixed(1)}`).join(" ");
  return <svg viewBox="0 0 200 40" preserveAspectRatio="none" style={{ width: "100%", height: 44 }} role="img" aria-label={`Trust in ${name} went from ${v[0]!.toFixed(2)} to ${v.at(-1)!.toFixed(2)}`}><polyline points={p} fill="none" stroke="var(--c1)" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}
export default async function Page() {
  const d = await getSources();
  return (
    <Shell active="/sources" title="Sources and trust" lead="Each source starts with a trust score between 0 and 1. It rises when the source's stories lead to gains and falls when they don't. A lower score means smaller trades, and below 0.35 no trades at all.">
      {d?.list.length ? <div className={s.cols}>{d.list.map((x) => <Card key={x.key} title={x.name}>
        <div className={s.stack}>
          <div className={s.row}><Tag>{KIND[x.kind] ?? x.kind}</Tag>{x.seeded > 0 && <Tag tone="violet">Seeded from {x.seeded} events</Tag>}{x.error ? <Tag tone="bad">Not answering</Tag> : x.okAt ? <Tag tone="good">Answering</Tag> : <Tag>Not read yet</Tag>}</div>
          <div><div className={`${s.row} ${s.between}`}><strong style={{ fontSize: 26 }}>{x.trust.toFixed(2)}</strong><span className="muted">started at {x.start.toFixed(2)}</span></div><div className={s.bar} style={{ marginTop: 8 }}><i style={{ width: `${x.trust * 100}%` }} /><b style={{ left: `${x.start * 100}%` }} /></div></div>
          <Line v={x.path} name={x.name} />
          <KV rows={[["Completed trades", x.trades ? `${x.trades}, ${x.won} made money (${usd(x.pnl)})` : "none yet"], ["Stories scored without a trade", x.scored ? `${x.scored}, ${x.hit} pointed the right way` : "none yet"]]} />
          <p className="muted">{x.why}</p>
          {x.notes.length > 0 && <details className={s.details}><summary>Latest changes</summary><ul className={s.list}>{x.notes.map((n, i) => <li key={i}><p>{n.trust.toFixed(2)}: {n.reason}</p><p className="muted">{n.at}</p></li>)}</ul></details>}
          {x.error && <p className="down">{x.error}</p>}
        </div></Card>)}</div> : <Card><Empty>Sources appear after the first check.</Empty></Card>}
      <Card title="Does confidence mean anything?" lead="If the system's confidence is honest, trades it was surer of should make money more often. With this few trades, treat it as a hint.">
        {d?.buckets.some((b) => b.n) ? <table className={s.table}><thead><tr><th>Confidence before buying</th><th className={s.num}>Trades</th><th className={s.num}>Made money</th><th style={{ width: "38%" }}><span className="sr">Share that made money</span></th></tr></thead><tbody>{d.buckets.map((b) => <tr key={b.label}><td>{b.label}</td><td className={s.num}>{b.n}</td><td className={s.num}>{b.n ? `${((b.won / b.n) * 100).toFixed(0)}%` : "none"}</td><td>{b.n > 0 && <div className={s.bar} style={{ marginTop: 6 }}><i style={{ width: `${(b.won / b.n) * 100}%` }} /><b style={{ left: `${b.mid * 100}%` }} /></div>}</td></tr>)}</tbody></table> : <Empty>This needs completed trades.</Empty>}
        {d?.buckets.some((b) => b.n) && <p className="muted" style={{ marginTop: 12 }}>The white mark is where the bar would end if confidence were exactly right.</p>}
      </Card>
    </Shell>
  );
}
