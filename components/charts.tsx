import { fmtDay } from "@/lib/time/et";
import type { Point } from "@/lib/view/data";
import { Chart } from "./Chart";
import { s } from "./ui";
const starts = (dates: string[]) => dates.flatMap((d, i) => (i === 0 || d !== dates[i - 1] ? [{ i, label: fmtDay(d).split(" ").slice(0, 2).join(" ") }] : []));
export function PortfolioChart({ points, height, table = false }: { points: Point[]; height?: number; table?: boolean }) {
  const last = [...new Map(points.map((p) => [p.date, p])).values()];
  return <>
    <Chart title="Portfolio against the S&P 500 and Anand mode" height={height} labels={points.map((p) => p.label)} days={starts(points.map((p) => p.date))} series={[{ key: "p", name: "Portfolio", color: "var(--c1)", area: true, values: points.map((p) => p.portfolio) }, { key: "s", name: "S&P 500", color: "var(--c2)", values: points.map((p) => p.spy) }, { key: "a", name: "Anand mode (simulated)", color: "var(--c3)", values: points.map((p) => p.anand) }]} />
    {table && last.length > 0 && <details className={s.details}><summary>Show as a table</summary><div className={s.scroll}><table className={s.table}><thead><tr><th>Day</th><th className={s.num}>Portfolio</th><th className={s.num}>S&amp;P 500</th><th className={s.num}>Anand mode</th></tr></thead><tbody>{last.map((p) => <tr key={p.at}><td>{fmtDay(p.date)}</td>{[p.portfolio, p.spy, p.anand].map((v, i) => <td key={i} className={s.num}>{v === null ? "no data" : `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`}</td>)}</tr>)}</tbody></table></div></details>}
  </>;
}
