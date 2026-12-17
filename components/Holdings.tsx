import { fmtBoth } from "@/lib/time/et";
import type { Audit } from "@/lib/jobs/audit";
import { pct, s, To, tone, usd } from "./ui";
import h from "./holdings.module.css";

const SHADES = ["#1fc46b", "#9be8bd", "#118a4b", "#d2f5e1", "#5ad690", "#0d5e34", "#b6ecca", "#2aa863"];
const CASH = "#3b4540";

function Ring({ a }: { a: Audit }) {
  const r = 70, C = 2 * Math.PI * r, gap = a.positions.length ? 2 : 0;
  const parts = [...a.positions.map((p, i) => ({ k: p.symbol, v: p.value, c: SHADES[i % SHADES.length]! })), { k: "Cash", v: a.cash, c: CASH }].filter((x) => x.v > 0);
  const sum = parts.reduce((x, p) => x + p.v, 0) || 1;
  let at = 0;
  return (
    <div className={h.alloc}>
      <svg className={h.ring} viewBox="0 0 180 180" role="img" aria-label={parts.map((p) => `${p.k} ${((p.v / sum) * 100).toFixed(1)}%`).join(", ")}>
        <circle cx="90" cy="90" r={r} stroke="rgba(255,255,255,.05)" />
        <g className={h.turn}><g transform="rotate(-90 90 90)">{parts.map((p) => { const len = Math.max(0.5, (p.v / sum) * C - gap); const el = <circle key={p.k} cx="90" cy="90" r={r} stroke={p.c} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-at}><title>{`${p.k}: ${usd(p.v, 2)}, ${((p.v / sum) * 100).toFixed(1)}%`}</title></circle>; at += (p.v / sum) * C; return el; })}</g></g>
        <text x="90" y="86" className={h.big}>{usd(a.equity)}</text><text x="90" y="106" className={h.sm}>{((1 - a.cash / a.equity) * 100).toFixed(0)}% in stocks</text>
      </svg>
      <ul className={h.legend}>{parts.map((p) => <li key={p.k}><i style={{ background: p.c }} /><b>{p.k}</b><span>{((p.v / sum) * 100).toFixed(1)}% · {usd(p.v)}</span></li>)}</ul>
    </div>
  );
}
function Bars({ a }: { a: Audit }) {
  if (!a.positions.length) return <p className={h.none}>Nothing is held right now.</p>;
  const top = Math.max(...a.positions.map((p) => Math.abs(p.unrealized)), 1);
  return (
    <div className={h.bars}>
      {[...a.positions].sort((x, y) => y.unrealized - x.unrealized).map((p) => { const w = (Math.abs(p.unrealized) / top) * 50, r = p.avg ? ((p.price - p.avg) / p.avg) * 100 : null; return <div key={p.symbol} className={h.bar}>
        <strong>{p.tradeId ? <To href={`/trades/${p.tradeId}`}>{p.symbol}</To> : p.symbol}</strong>
        <div className={h.track} title={`${p.symbol}: ${money(p.unrealized)} (${pct(r)})`}><span className={`${h.fill} ${p.unrealized >= 0 ? h.pos : h.neg}`} style={{ width: `${Math.max(w, 0.6)}%` }} /></div>
        <span className={`${h.amt} ${tone(p.unrealized)}`}>{money(p.unrealized)}<small>{pct(r)}</small></span>
      </div>; })}
      <div className={h.scale}><span /><div><span>loss</span><span>0</span><span>gain</span></div><span /></div>
    </div>
  );
}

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
      <div className={h.top}>
        <div className={h.box}><h3>Where the money is</h3><Ring a={a} /></div>
        <div className={h.box}><h3>Profit or loss on each stock held</h3><Bars a={a} /></div>
      </div>
      <div className={s.tiles} style={{ marginTop: 16 }}>{tiles.map(([k, v, t, n]) => <div key={k} className={s.tile}><span>{k}</span><strong className={t}>{v}</strong>{n && <small>{n}</small>}</div>)}</div>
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
