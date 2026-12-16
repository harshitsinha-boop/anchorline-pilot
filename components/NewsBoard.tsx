"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { NewsCard, Outcome } from "@/lib/view/news";
import { Ago } from "./Live";
import s from "./news.module.css";
import u from "./ui.module.css";
const TABS = [["all", "All"], ["bullish", "Good news"], ["bearish", "Bad news"], ["bought", "Bought"], ["considered", "Considered"]] as const;
const SAFE = (x: string) => /^https?:\/\//.test(x);
export function NewsBoard({ cards, now, words }: { cards: NewsCard[]; now: string; words: Record<Outcome, [string, string]> }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("all"), [src, setSrc] = useState("all"), [q, setQ] = useState("");
  const has = (x: NewsCard, k: string) => k === "all" || x.direction === k || x.outcome === k || (k === "considered" && ["bought", "skipped", "blocked"].includes(x.outcome));
  const names = useMemo(() => [...new Map(cards.map((x) => [x.sourceKey, x.source]))], [cards]);
  const n = q.trim().toLowerCase();
  const list = cards.filter((x) => has(x, tab) && (src === "all" || x.sourceKey === src) && (!n || `${x.ticker} ${x.title}`.toLowerCase().includes(n)));
  return <>
    <div className={s.tabs} role="group" aria-label="Show">{TABS.map(([k, l]) => <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>{l} <span>{cards.filter((x) => has(x, k)).length}</span></button>)}</div>
    <div className={u.filters}><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ticker or headline" aria-label="Search the news" /><select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Source"><option value="all">All sources</option>{names.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    <ul className={s.board}>{list.map((x) => <li key={x.id} className={`${s.card} ${s[x.direction] ?? ""}`}>
      <div className={s.row}><strong>{x.ticker}</strong><span className={x.direction === "bullish" ? "up" : x.direction === "bearish" ? "down" : "muted"}>{x.direction === "bullish" ? "↑ Good news" : x.direction === "bearish" ? "↓ Bad news" : "→ Neutral"}</span><span title={x.when}><Ago at={x.at} now={now} frozen={false} /></span></div>
      <h2>{SAFE(x.url) ? <a href={x.url} target="_blank" rel="noopener noreferrer nofollow">{x.title}<span className="sr"> (opens in a new tab)</span></a> : x.title}</h2>
      <p className={s.text}>{x.text}{x.text.length >= 170 ? "…" : ""}</p>
      <div className={s.meter}><span>{x.kind}, importance</span><div className={u.bar}><i style={{ width: `${x.weight * 100}%` }} /></div><span>{x.weight.toFixed(1)}</span></div>
      <div className={s.why}><span className={`${u.tag} ${u[words[x.outcome][1]] ?? ""}`}>{words[x.outcome][0]}</span>{x.why && <p>{x.why}</p>}{x.trade && <Link className="link" href={`/trades/${x.trade}`}>Open the trade</Link>}</div>
      <p className={s.src}>{x.source}</p>
    </li>)}</ul>
    {!list.length && <p className={u.empty}>No stories match.</p>}
  </>;
}
