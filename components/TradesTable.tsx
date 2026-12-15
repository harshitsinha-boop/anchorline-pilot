"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { TradeRow } from "@/lib/view/data";
import s from "./ui.module.css";
const pct = (x: number | null) => (x === null ? "no data" : `${x >= 0 ? "+" : "-"}${Math.abs(x).toFixed(2)}%`);
const usd = (x: number | null) => (x === null ? "" : `${x < 0 ? "-" : "+"}$${Math.abs(x).toFixed(0)}`);
type Key = "boughtAt" | "ticker" | "source" | "ret" | "soldAt";
export function TradesTable({ rows }: { rows: TradeRow[] }) {
  const [q, setQ] = useState(""), [st, setSt] = useState("all"), [src, setSrc] = useState("all"), [sort, setSort] = useState<{ k: Key; up: boolean }>({ k: "boughtAt", up: false });
  // Read after load, so the whole table is already in the page that the server sends.
  useEffect(() => { const v = new URLSearchParams(location.search).get("q"); if (v) setQ(v); }, []);
  const names = useMemo(() => [...new Map(rows.map((r) => [r.source, r.sourceName]))], [rows]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return rows.filter((r) => (!n || `${r.id} ${r.ticker} ${r.news}`.toLowerCase().includes(n)) && (src === "all" || r.source === src) && (st === "all" || (st === "won" ? r.status === "closed" && (r.ret ?? 0) > 0 : st === "lost" ? r.status === "closed" && (r.ret ?? 0) <= 0 : r.status === st)))
      .sort((a, b) => { const x = a[sort.k] ?? "", y = b[sort.k] ?? ""; const d = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)); return sort.up ? d : -d; });
  }, [rows, q, st, src, sort]);
  const H = ({ k, children, num }: { k: Key; children: string; num?: boolean }) => <th className={num ? s.num : ""} aria-sort={sort.k === k ? (sort.up ? "ascending" : "descending") : "none"}><button type="button" className={s.sort} onClick={() => setSort({ k, up: sort.k === k ? !sort.up : k === "ticker" })}>{children}{sort.k === k ? (sort.up ? " ↑" : " ↓") : ""}</button></th>;
  return <>
    <div className={s.filters}>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Trade ID, ticker or headline" aria-label="Search trades" />
      <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Filter by result"><option value="all">All results</option><option value="open">Open</option><option value="closed">Completed</option><option value="won">Made money</option><option value="lost">Lost money</option><option value="cancelled">Never filled</option></select>
      <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Filter by news source"><option value="all">All sources</option>{names.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
    </div>
    {list.length ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}>
      <thead><tr><H k="ticker">Stock</H><th>News it was bought on</th><H k="source">Source</H><H k="boughtAt">Bought</H><H k="soldAt">Sold</H><H k="ret" num>Result</H><th>Record</th></tr></thead>
      <tbody>{list.map((r) => <tr key={r.id}>
        <td><Link className="link" href={`/trades/${r.id}`}>{r.ticker}</Link><br /><span className="mono muted">{r.id}</span></td>
        <td className={s.full}>{r.news}</td><td data-l="Source">{r.sourceName}</td>
        <td data-l="Bought">{r.price ? <>{r.qty} at ${r.price.toFixed(2)}<br /><span className="muted">{r.bought}</span></> : "Not filled"}</td>
        <td data-l="Sold">{r.status === "closed" ? <>${r.soldPrice?.toFixed(2)}<br /><span className="muted">{r.exit}</span></> : r.status === "open" ? <>Still held<br /><span className="muted">sell by {r.deadline}</span></> : "Never filled"}</td>
        <td data-l={r.status === "open" ? "Result so far" : "Result"} className={s.num}>{r.status === "cancelled" ? "none" : <><span className={(r.ret ?? 0) >= 0 ? "up" : "down"}>{pct(r.ret)}</span><br /><span className="muted">{usd(r.pnl)}</span></>}</td>
        <td data-l="Record">{r.verified === "alpaca_verified" ? <span className={`${s.tag} ${s.good}`}>✓ Verified</span> : r.verified === "mismatch" ? <span className={`${s.tag} ${s.bad}`}>✕ Mismatch</span> : <span className={s.tag}>Waiting</span>}</td>
      </tr>)}</tbody></table></div> : <p className={s.empty}>{rows.length ? "No trade matches these filters." : "No trades yet. The first ones come after the next market open."}</p>}
    <p className="muted" role="status">{list.length} of {rows.length} trades</p>
  </>;
}
