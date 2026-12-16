"use client";
import { useRef, useState } from "react";
import s from "./chart.module.css";
export interface Series { key: string; name: string; color: string; area?: boolean; values: (number | null)[] }
const SHORT = (v: number, span: number) => `$${(v / 1000).toLocaleString("en-US", { minimumFractionDigits: span < 4000 ? 1 : 0, maximumFractionDigits: span < 4000 ? 1 : 0 })}k`;
const FULL = (v: number | null) => (v === null ? "no data" : `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`);
/** Points are evenly spaced, so nights and weekends take no room. The text is HTML, so it keeps its size at any width. */
export function Chart({ labels, days, series, title, height = 240, caption, exact = false }: { labels: string[]; days: { i: number; label: string }[]; series: Series[]; title: string; height?: number; caption?: string; exact?: boolean }) {
  const [at, setAt] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const n = labels.length;
  const all = series.flatMap((x) => x.values.filter((v): v is number => v !== null));
  if (n < 2 || !all.length) return <p className={s.empty}>No data yet. The line starts with the first trading session.</p>;
  let lo = Math.min(...all), hi = Math.max(...all);
  const step = [2, 5, 10, 20, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((x) => (hi - lo) / x <= 4) ?? 50000;
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  if (lo === hi) { lo -= step; hi += step; }
  const x = (i: number) => (i / (n - 1)) * 1000, y = (v: number) => (1 - (v - lo) / (hi - lo)) * 100;
  const path = (v: (number | null)[]) => v.reduce((d, p, i) => (p === null ? d : `${d}${d && v[i - 1] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(p).toFixed(2)}`), "");
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, k) => lo + k * step);
  const move = (px: number) => { const r = box.current!.getBoundingClientRect(); setAt(Math.max(0, Math.min(n - 1, Math.round(((px - r.left) / r.width) * (n - 1))))); };
  const key = (e: React.KeyboardEvent) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); setAt((a) => Math.max(0, Math.min(n - 1, (a ?? n - 1) + d))); } if (e.key === "Escape") setAt(null); };
  return (
    <figure className={s.fig}>
      <figcaption className={s.top}><span className={s.title}>{title}</span><span className={s.legend}>{series.map((q) => <span key={q.key}><i style={{ background: q.color, height: q.area ? 8 : 2 }} />{q.name}</span>)}</span></figcaption>
      <div className={s.plot} style={{ height }}>
        <div className={s.ys} aria-hidden>{ticks.map((t) => <span key={t} style={{ top: `${y(t)}%` }}>{exact ? `$${t}` : SHORT(t, hi - lo)}</span>)}</div>
        <div ref={box} className={s.area} tabIndex={0} role="img" aria-label={`${title}. Latest: ${series.map((q) => `${q.name} ${FULL(q.values.at(-1) ?? null)}`).join(", ")}. Use the arrow keys to step through.`} onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden className={s.reveal}>
            <defs><linearGradient id={`fill-${series[0]!.key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={series[0]!.color} stopOpacity=".42" /><stop offset="1" stopColor={series[0]!.color} stopOpacity="0" /></linearGradient></defs>
            {ticks.map((t) => <line key={t} x1="0" x2="1000" y1={y(t)} y2={y(t)} className={s.grid} />)}
            {series.filter((q) => q.area).map((q) => <path key={q.key} d={`${path(q.values)}L${x(q.values.findLastIndex((v) => v !== null))} 100L0 100Z`} fill={`url(#fill-${series[0]!.key})`} />)}
            {[...series].reverse().map((q) => <path key={q.key} d={path(q.values)} stroke={q.color} className={q.area ? s.main : s.thin} strokeDasharray={q.key === "a" ? "5 4" : undefined} />)}
            {at !== null && <line x1={x(at)} x2={x(at)} y1="0" y2="100" className={s.cross} />}
          </svg>
          {at === null && series.filter((q) => q.area && q.values.at(-1) != null).map((q) => <b key={q.key} className={`${s.dot} ${s.now}`} style={{ left: "100%", top: `${y(q.values.at(-1)!)}%`, background: q.color }} />)}
          {at !== null && <>{series.map((q) => q.values[at] != null && <b key={q.key} className={s.dot} style={{ left: `${x(at) / 10}%`, top: `${y(q.values[at]!)}%`, background: q.color }} />)}
            <div className={s.tip} style={at > n / 2 ? { right: `calc(${100 - x(at) / 10}% + 12px)` } : { left: `calc(${x(at) / 10}% + 12px)` }}><em>{labels[at]}</em>{series.map((q) => <span key={q.key}><i style={{ background: q.color }} /><strong>{FULL(q.values[at] ?? null)}</strong>{q.name}</span>)}</div></>}
        </div>
      </div>
      <div className={s.xs} aria-hidden>{days.map((d) => <span key={d.i} style={x(d.i) > 880 ? { right: 0 } : { left: `${x(d.i) / 10}%` }}>{d.label}</span>)}</div>
      {caption && <p className={s.cap}>{caption}</p>}
    </figure>
  );
}
