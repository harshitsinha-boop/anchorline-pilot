import Link from "next/link";
import type { Pulse } from "@/lib/view/pulse";
import type { TradeRow } from "@/lib/view/data";
import { fmtDay } from "@/lib/time/et";
import { Chart } from "./Chart";
import { Ago, Countdown } from "./Live";
import { Card, Ext, pct, s as u, Tag, To } from "./ui";
import s from "./pulse.module.css";

/** An arrow that keeps flowing in its own direction. It turns downwards on a narrow screen. */
const Flowing = ({ i }: { i: number }) => <svg className={s.arrow} viewBox="0 0 44 24" aria-hidden style={{ "--i": i } as React.CSSProperties}><path className={s.rail} d="M2 12H36" /><path className={s.dash} d="M2 12H36" /><path className={s.head} d="M31 5l8 7-8 7" /><circle className={s.packet} r="3" cx="4" cy="12" /></svg>;
/** Points up for a gain, down for a loss, and sideways when flat. */
export const Trend = ({ x }: { x: number | null | undefined }) => { const k = x == null || Math.abs(x) < 0.005 ? "flat" : x > 0 ? "rise" : "fall"; return <svg className={`${s.trend} ${s[k]}`} viewBox="0 0 16 16" width="14" height="14" aria-hidden><path d="M8 13V3M3.5 7.500 8 3l4.500 4.500" /></svg>; };
export const Pips = ({ done, open, total }: { done: number; open: number; total: number }) => <div className={s.pips} role="img" aria-label={`${done} completed and ${open} open, of ${total} wanted`}>{Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? s.full : i < done + open ? s.half : ""} style={{ "--i": i } as React.CSSProperties} />)}</div>;
export const Split = ({ cash, floor }: { cash: number; floor: number }) => <div><div className={u.bar} role="img" aria-label={`${(100 - cash).toFixed(0)} percent in stocks, ${cash.toFixed(0)} percent in cash`}><i className={s.grow} style={{ width: `${Math.max(0, 100 - cash)}%` }} /><b style={{ left: `${100 - floor}%` }} /></div><p className={s.tiny}>{(100 - cash).toFixed(0)}% in stocks, {cash.toFixed(0)}% cash. The mark is the limit.</p></div>;

export function NextUp({ p }: { p: Pulse | null }) {
  const n = p?.steps.find((x) => x.state === "next");
  if (!p || !n) return null;
  return <section className={s.next} aria-label="Next step"><span className={s.pulse} aria-hidden /><div><p className={s.tiny}>Next, at {n.time} IST on {p.day}</p><p className={s.big}>{n.label}</p></div><Countdown to={n.at} now={p.now} /></section>;
}
export function Flow({ p }: { p: Pulse | null }) {
  const c = p?.counts;
  const nodes: [string, string, number | undefined, string][] = [["Reads", "stories", c?.read, "/news"], ["Rates", "rated", c?.rated, "/news"], ["Reasons", "ideas judged", c?.judged, "/ideas"], ["Checks", "passed all 12", c?.passed, "/rules"], ["Buys", "bought", c?.bought, "/trades"], ["Sells", "sold", c?.sold, "/trades"]];
  return <Card title="From a news story to a trade" lead={p?.day ? (p.begun ? `How far each story has got on ${p.day}.` : `The counts for ${p.day} start when it begins reading, at ${p.steps[0]?.time} IST.`) : undefined}>
    <div className={s.flow}>
      <ol className={s.nodes}>{nodes.map(([name, unit, n, href], i) => <li key={name}>{i > 0 && <Flowing i={i} />}<Link href={href} className={s.node} style={{ "--i": i } as React.CSSProperties}><span>{name}</span><strong>{n ?? 0}</strong><small>{unit}</small></Link></li>)}</ol>
      <div className={s.loop}><svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden><path d="M940 0V28H60V4" /></svg><i aria-hidden /><p>Every result changes how far each source is trusted</p></div>
    </div>
  </Card>;
}
export function Timeline({ p }: { p: Pulse | null }) {
  if (!p?.steps.length) return null;
  return <Card title={`Timetable for ${p.day}`} lead="Indian time. It runs by itself."><ol className={s.line}>{p.steps.map((x) => <li key={x.label} className={s[x.state]}><time dateTime={x.at}>{x.time}</time><div><strong>{x.label}</strong><p>{x.note}</p></div></li>)}</ol></Card>;
}
export function Stories({ p }: { p: Pulse | null }) {
  return <Card title="Latest news it has read">{p?.stories.length ? <ul className={u.list}>{p.stories.map((x) => <li key={x.id}><div className={u.row}><strong>{x.ticker}</strong><Tag tone={x.direction === "bullish" ? "good" : x.direction === "bearish" ? "bad" : ""}>{x.direction === "bullish" ? "↑ Good news" : x.direction === "bearish" ? "↓ Bad news" : "→ Neutral"}</Tag><span className="muted">{x.source}, <Ago at={x.at} now={p.now} frozen={false} /></span></div><Ext href={x.url}>{x.title}</Ext><div className={s.weigh}><span>{x.kind}. Importance</span><div className={u.bar}><i className={s.grow} style={{ width: `${x.weight * 100}%` }} /></div><span>{x.weight.toFixed(1)}</span></div></li>)}</ul>
    : <div className={s.wait}><svg viewBox="0 0 120 60" aria-hidden><path d="M60 50V30" /><path d="M44 38a22 22 0 0 1 32 0" /><path d="M32 27a38 38 0 0 1 56 0" /><path d="M20 16a54 54 0 0 1 80 0" /></svg><p>{p?.steps.length ? `Reading starts at ${p.steps[0]!.time} IST. Each story appears here with its link and rating.` : "No stories yet."}</p></div>}</Card>;
}
export function Market({ p }: { p: Pulse | null }) {
  const b = p?.market?.bars ?? [];
  if (b.length < 2) return null;
  const ch = (b.at(-1)!.close / b[0]!.close - 1) * 100, every = Math.ceil(b.length / 5);
  return <Card><Chart title="The market it has to beat" labels={b.map((x) => fmtDay(x.date))} days={b.flatMap((x, i) => (i % every === 0 ? [{ i, label: fmtDay(x.date).split(" ").slice(1).join(" ") }] : []))} series={[{ key: "m", name: "S&P 500 fund (SPY)", color: "var(--c2)", area: true, values: b.map((x) => x.close) }]} height={200} exact /><p className={s.tiny}><Trend x={ch} /> {pct(ch)} over {b.length} trading days. Closing prices from Alpaca.</p></Card>;
}
export function Trust({ p }: { p: Pulse | null }) {
  if (!p?.trust.length) return null;
  return <Card title="How far it trusts each source" lead="The white mark is where each one started. Results move the bar."><ul className={s.trust}>{p.trust.map((x, i) => <li key={x.key}><div className={`${u.row} ${u.between}`}><span>{x.name}</span><strong>{Math.abs(x.trust - x.start) > 0.005 && <Trend x={x.trust - x.start} />} {x.trust.toFixed(2)}</strong></div><div className={u.bar}><i className={s.grow} style={{ width: `${x.trust * 100}%`, "--i": i } as React.CSSProperties} /><b style={{ left: `${x.start * 100}%` }} /></div></li>)}</ul><p style={{ marginTop: 16 }}><To href="/sources">How trust is earned</To></p></Card>;
}
/** One bar for each finished trade, oldest first: up for a gain, down for a loss. */
export function Results({ rows }: { rows: TradeRow[] }) {
  const r = rows.filter((x) => x.status === "closed" && x.ret !== null).sort((a, b) => (a.soldAt ?? "").localeCompare(b.soldAt ?? ""));
  if (!r.length) return null;
  const top = Math.max(...r.map((x) => Math.abs(x.ret!)), 1), won = r.filter((x) => x.ret! > 0).length;
  return <Card title="Result of every completed trade" lead={`${won} gained and ${r.length - won} did not. Choose a bar to open its story.`}><div className={s.bars}>{r.map((x, i) => <Link key={x.id} href={`/trades/${x.id}`} title={`${x.ticker} ${pct(x.ret)}`} aria-label={`${x.ticker} ${pct(x.ret)}`}><span className={x.ret! > 0 ? s.up : s.down} style={{ height: `${Math.max(2, (Math.abs(x.ret!) / top) * 50)}%`, "--i": i } as React.CSSProperties} /><em>{x.ticker}</em></Link>)}</div><p className={s.tiny}><Trend x={1} /> gain <Trend x={-1} /> loss. The tallest bar is {top.toFixed(1)}%.</p></Card>;
}
const DOORS = [["/karthik", "Karthik", "Every trade, the reason for it, and what each day costs to run", "M4 19V9M10 19V4M16 19v-7M21 19H2"], ["/family/family-01", "A family", "What our money is worth, in plain words and in rupees", "M4 11l8-7 8 7v9H4zM10 20v-6h4v6"], ["/owner", "Mr Anand", "How it is doing overall, against putting it all in one stock", "M3 17l6-6 4 4 8-9M15 6h6v6"]] as const;
export const Doors = () => <nav className={s.doors} aria-label="Views">{DOORS.map(([h, who, what, d]) => <Link key={h} href={h}><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d={d} /></svg><strong>{who}</strong><p>{what}</p><span>Open the view <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden><path d="M1 6h17M13 1l5 5-5 5" /></svg></span></Link>)}</nav>;

/** Decoration only: no axis, no figures, and it falls as well as rises. */
const LINES = ["M-20 300 60 262 120 286 190 214 250 244 320 168 372 196 430 120", "M30 96 84 168 132 126 204 222 262 176 322 258 384 214 452 296"];
export const HeroGraph = ({ className = "" }: { className?: string }) => <div className={`${s.hero} ${className}`} aria-hidden>{LINES.map((d, i) => <svg key={i} viewBox="0 0 480 340"><path d={d} pathLength={1} className={s.draw} /><path d="M-11 -8 5 0-11 8" className={s.tip} style={{ offsetPath: `path("${d}")` }} /></svg>)}</div>;
