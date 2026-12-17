import { fmtBoth } from "@/lib/time/et";
import type { Audit } from "@/lib/jobs/audit";
import { pct, s, To, tone, usd } from "./ui";

const money = (x: number) => `${x > 0.005 ? "+" : ""}${usd(x, 2)}`;

/** Like a brokerage account: the totals, then one row per stock held. Every figure is from Alpaca's own account and positions. */
export function Holdings({ a, start }: { a: Audit | null | undefined; start: number | null }) {
  if (!a) return <section className={s.card}><h2>Holdings</h2><p className={s.empty}>No data yet.</p></section>;
  const open = a.positions.reduce((x, p) => x + p.unrealized, 0), invested = a.positions.reduce((x, p) => x + p.value, 0);
  const total = start ? a.equity - start : null, cost = a.positions.reduce((x, p) => x + p.avg * p.qty, 0);
  const tiles: [string, React.ReactNode, string, string?][] = [
    ["Total profit or loss", total === null ? "no data" : money(total), tone(total), total === null || !start ? undefined : `${pct((total / start) * 100)} on ${usd(start)}`],
    ["On stocks held now", money(open), tone(open), cost ? `${pct((open / cost) * 100)} on ${usd(cost)}` : "nothing held"],
    ["From stocks sold", total === null ? "no data" : money(total - open), tone(total === null ? null : total - open)],
    ["Invested", usd(invested), "", `${((invested / a.equity) * 100).toFixed(1)}% of the portfolio`],
    ["Cash", usd(a.cash), "", `${a.cashPct.toFixed(1)}% of the portfolio`],
  ];
  return (
    <section className={s.card} aria-label="Holdings">
      <h2>Holdings</h2>
      <p className={s.lead}>From Alpaca at {fmtBoth(new Date(a.at))}</p>
      <div className={s.tiles}>{tiles.map(([k, v, t, n]) => <div key={k} className={s.tile}><span>{k}</span><strong className={t}>{v}</strong>{n && <small>{n}</small>}</div>)}</div>
      {a.positions.length ? <div className={s.scroll} style={{ marginTop: 16 }}><table className={`${s.table} ${s.cards}`}>
        <thead><tr><th>Stock</th><th className={s.num}>Shares</th><th className={s.num}>Average cost</th><th className={s.num}>Latest price</th><th className={s.num}>Value</th><th className={s.num}>Of portfolio</th><th className={s.num}>Profit or loss</th><th>Sell by</th></tr></thead>
        <tbody>{a.positions.map((p) => { const r = p.avg ? ((p.price - p.avg) / p.avg) * 100 : null; return <tr key={p.symbol}>
          <td className={s.full}><strong>{p.tradeId ? <To href={`/trades/${p.tradeId}`}>{p.symbol}</To> : p.symbol}</strong></td>
          <td data-l="Shares" className={s.num}>{p.qty}</td>
          <td data-l="Average cost" className={s.num}>${p.avg.toFixed(2)}</td>
          <td data-l="Latest price" className={s.num}>${p.price.toFixed(2)}</td>
          <td data-l="Value" className={s.num}>{usd(p.value, 2)}</td>
          <td data-l="Of portfolio" className={s.num}>{p.weightPct.toFixed(1)}%</td>
          <td data-l="Profit or loss" className={s.num}><span className={tone(p.unrealized)}>{money(p.unrealized)}</span><br /><span className={`${tone(r)} muted`}>{pct(r)}</span></td>
          <td data-l="Sell by" className={s.nowrap}>{p.deadline ? fmtBoth(new Date(p.deadline)) : "no data"}</td>
        </tr>; })}</tbody>
      </table></div> : <p className={s.empty}>Nothing is held right now. Everything is in cash.</p>}
    </section>
  );
}
