import { fmtDay } from "@/lib/time/et";
import type { Point } from "@/lib/view/data";
import { Chart } from "./Chart";
import c from "./chart.module.css";
import { s } from "./ui";
const starts = (dates: string[]) => dates.flatMap((d, i) => (i === 0 || d !== dates[i - 1] ? [{ i, label: fmtDay(d).split(" ").slice(0, 2).join(" ") }] : []));
/** Before the first session there is one real figure, the starting balance, so that is all this draws. */
const StartLine = ({ from, days, height = 240 }: { from: number; days: string[]; height?: number }) => <figure className={c.fig}>
  <figcaption className={c.top}><span className={c.title}>Portfolio value</span></figcaption>
  <div className={c.start} style={{ height }}><span>${(from / 1000).toFixed(0)}k</span><div><svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden>{[10, 30, 70, 90].map((y) => <line key={y} x1="0" x2="1000" y1={y} y2={y} className={c.grid} />)}<line x1="0" x2="1000" y1="50" y2="50" className={c.ahead} /></svg><b className={`${c.dot} ${c.now}`} aria-hidden /><i className={c.tipa} aria-hidden /><p>Starting line: ${from.toLocaleString("en-US", { maximumFractionDigits: 0 })}. The real line is drawn from the first trading session.</p></div></div>
  <div className={c.xs} aria-hidden>{days.map((d, i) => <span key={d} style={i === days.length - 1 && i > 0 ? { right: 0 } : { left: `${(i / days.length) * 100}%` }}>{fmtDay(d).split(" ").slice(0, 2).join(" ")}</span>)}</div>
</figure>;
export function PortfolioChart({ points, height, table = false, days = [] }: { points: Point[]; height?: number; table?: boolean; days?: string[] }) {
  if (points.length < 2 && points[0]) return <StartLine from={points[0].portfolio} days={days} height={height} />;
  const last = [...new Map(points.map((p) => [p.date, p])).values()];
  return <>
    <Chart title="Portfolio against the S&P 500 and Anand mode" height={height} labels={points.map((p) => p.label)} days={starts(points.map((p) => p.date))} series={[{ key: "p", name: "Portfolio", color: "var(--c1)", area: true, values: points.map((p) => p.portfolio) }, { key: "s", name: "S&P 500", color: "var(--c2)", values: points.map((p) => p.spy) }, { key: "a", name: "Anand mode (simulated)", color: "var(--c3)", values: points.map((p) => p.anand) }]} />
    {table && last.length > 0 && <details className={s.details}><summary>Show as a table</summary><div className={s.scroll}><table className={s.table}><thead><tr><th>Day</th><th className={s.num}>Portfolio</th><th className={s.num}>S&amp;P 500</th><th className={s.num}>Anand mode</th></tr></thead><tbody>{last.map((p) => <tr key={p.at}><td>{fmtDay(p.date)}</td>{[p.portfolio, p.spy, p.anand].map((v, i) => <td key={i} className={s.num}>{v === null ? "no data" : `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}</td>)}</tr>)}</tbody></table></div></details>}
  </>;
}
