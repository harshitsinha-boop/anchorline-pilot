import Link from "next/link";
import { Ago } from "@/components/Live";
import { Anchor, Nav } from "@/components/Nav";
import { PortfolioChart } from "@/components/charts";
import { Rim } from "@/components/Rim";
import { DemoBlock, Foot } from "@/components/Shell";
import { pct, tone, usd } from "@/components/ui";
import { env } from "@/lib/config/env";
import { addDays, fmtDay } from "@/lib/time/et";
import { getChrome, getOverview } from "@/lib/view/data";
import { getPulse } from "@/lib/view/pulse";
import { NewsStrip } from "@/components/News";
import { Doors, Flow, HeroGraph, Market, NextUp, Pips, Split, Stories, Timeline, Trend, Trust } from "@/components/Pulse";
import { s as u } from "@/components/ui";
import s from "./landing.module.css";
export const revalidate = 30;

const range = (a: string, b: string) => { const f = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...o }); return a.slice(0, 7) === b.slice(0, 7) ? `${Number(a.slice(8))}–${f(b, { day: "numeric", month: "long", year: "numeric" })}` : `${f(a, { day: "numeric", month: "long" })} – ${f(b, { day: "numeric", month: "long", year: "numeric" })}`; };
function Calendar({ today, days }: { today: string | null; days: string[] }) {
  const { PILOT_START: a, PILOT_END: b } = env();
  const first = `${a.slice(0, 7)}-01`, dow = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: 42 }, (_, i) => addDays(first, i - dow));
  const rows = cells.slice(0, cells.findLastIndex((d) => d.startsWith(a.slice(0, 7)) || d <= b) + 7 - (cells.findLastIndex((d) => d.startsWith(a.slice(0, 7)) || d <= b) % 7));
  const on = (d: string) => (days.length ? days.includes(d) : d >= a && d <= b && new Date(`${d}T12:00:00Z`).getUTCDay() % 6 !== 0);
  return <div className={s.cal} role="img" aria-label={`Pilot days: ${fmtDay(a)} to ${fmtDay(b)}${today ? `. Today is ${fmtDay(today)}` : ""}`}>{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <b key={i}>{d}</b>)}{rows.map((d) => <span key={d} className={`${on(d) ? s.pilot : ""} ${d === today ? s.today : ""} ${d.startsWith(a.slice(0, 7)) ? "" : s.other}`}>{Number(d.slice(8))}</span>)}</div>;
}
const I = { news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7.500 9h6M7.500 12.500h6M7.500 16h4", home: "M3 10.500 12 3l9 7.500V21h-6v-6H9v6H3z", trades: "M4 17l5-6 4 4 7-9M15 6h5v5", skip: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M5.800 5.800l12.400 12.400", rules: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h3", inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1.500 3h5l1.500-3h5", sources: "M12 19a1 1 0 1 0 0 .010M5 12a10 10 0 0 1 14 0M8.500 15.500a5 5 0 0 1 7 0", status: "M3 12h4l3-8 4 16 3-8h4", gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" };
const Ico = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const SIDE = [["/", "Overview", I.home], ["/trades", "Trades", I.trades], ["/news", "News", I.news], ["/ideas", "Ideas skipped", I.skip], ["/rules", "Rules", I.rules], ["/inbox", "Inbox", I.inbox], ["/sources", "Sources", I.sources], ["/status", "Status", I.status]] as const;

export default async function Landing() {
  const [c, o, p] = await Promise.all([getChrome(), getOverview(), getPulse()]);
  const live = o?.live ? o : null, e = env(), a = live?.audit;
  const rows: [string, React.ReactNode, string?][] = [
    ["Open positions", a ? a.positions.length : "no data yet"], ["Win rate", live?.winRate != null ? `${live.winRate.toFixed(0)}%` : "no data yet"], ["Average hold", live?.avgHoldDays != null ? `${live.avgHoldDays.toFixed(1)} days` : "no data yet"],
    ["Cash", a ? `${a.cashPct.toFixed(1)}%` : "no data yet"], ["Largest position", a ? <>{a.largestPct.toFixed(1)}% <i>of 10%</i></> : "no data yet"], ["Rule breaches", a ? a.breaches.length : "no data yet", a ? (a.breaches.length ? "down" : "up") : undefined],
  ];
  return (
    <div className={s.stage}>
      <Rim />
      <Nav active="/" className={s.nav} />
      <main>
        <section className={s.hero}>
          <HeroGraph className={s.graph} />
          <h1><span><em>Anchorline</em> Reads the News,</span> <span>Trades by the Rules.</span></h1>
          <p>An autonomous pilot trading a $100,000 paper portfolio in US stocks, <span>{range(e.PILOT_START, e.PILOT_END)}</span>. Every position starts from a dated news event, carries a written reason, and clears a code-enforced risk gate before it reaches the broker.</p>
          <div className={s.actions}><Link href="/trades" className={s.primary}>See every trade</Link><Link href="/verify" className={s.second}>How to verify</Link></div>
        </section>
        <div className={s.strip} aria-hidden />
        <section className={s.panel} aria-label="The pilot right now">
          <aside className={s.side}>
            <div className={s.brand}><Anchor size={20} /><span>Anchorline</span><Link href="/rules" aria-label="Rules in force"><Ico d={I.gear} /></Link></div>
            <form action="/trades" className={s.search}><label><span className="sr">Search trades</span><input name="q" type="search" placeholder="Trade ID or ticker" /></label></form>
            <nav aria-label="Dashboard">{SIDE.map(([h, l, d]) => <Link key={h} href={h} aria-current={h === "/" ? "page" : undefined}><Ico d={d} />{l}</Link>)}</nav>
            <div className={s.promo}><p>{!c ? "Waiting for the first check" : c.pilot.state === "before" ? `Starts ${fmtDay(e.PILOT_START)}` : c.pilot.state === "over" ? "Pilot finished" : `Pilot day ${c.pilot.day} of ${c.pilot.total}`}</p><p><strong>{c?.completed ?? 0}</strong> / {c?.target ?? 20} trades</p><Link href="/verify">Verify</Link></div>
          </aside>
          <div className={s.main}>
            <div className={s.top}>
              <span className={`${s.badge} ${c?.marketOpen ? s.open : ""}`}>{c ? (c.marketOpen ? "Market open" : "Market closed") : "No data yet"}</span>
              {c?.paused && <span className="down">Trading is paused</span>}
              {c?.account && <span>Paper · {c.account}</span>}
              {c?.reconciledAt && <span>Reconciled with Alpaca <Ago at={c.reconciledAt} now={c.now} frozen={c.frozen} /></span>}
              {c && <Link href="/rules">Rules v{c.ruleVersion}</Link>}
            </div>
            <DemoBlock />
            <NextUp p={p} />
            <div className={s.grid}>
              <div className={s.stat}><span>Portfolio value</span><strong>{live ? usd(live.equity) : "No data yet"}</strong>{live && <b className={tone(live.returnPct)}><Trend x={live.returnPct} /> {pct(live.returnPct)}</b>}{a && <div className={s.mini}><Split cash={a.cashPct} floor={c?.cashFloor ?? 15} /></div>}</div>
              <div className={s.stat}><span>Completed trades</span><strong>{live ? <>{live.completed}<i> / {live.target}</i></> : "No data yet"}</strong>{live && <b className={s.small}>{live.completed >= live.target ? "target met" : `${live.pace.open} open now`}</b>}{live && <div className={s.mini}><Pips done={live.completed} open={live.pace.open} total={live.target} /></div>}</div>
              <div className={s.chart}><PortfolioChart points={live?.points ?? []} days={c?.pilot.days ?? []} height={190} /></div>
              <div className={s.cards}><h2>{new Date(`${e.PILOT_START}T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</h2><Calendar today={c?.today ?? null} days={c?.pilot.days ?? []} /><dl>{rows.map(([k, v, t]) => <div key={k}><dt>{k}</dt><dd className={t}>{v}</dd></div>)}</dl></div>
            </div>
            <NewsStrip starts={p?.begun ? undefined : p?.steps[0]?.time} />
            <Flow p={p} />
            <div className={u.cols}><div className={u.stack}><Timeline p={p} /><Trust p={p} /></div><div className={u.stack}><Stories p={p} /><Market p={p} /></div></div>
            <Doors />
          </div>
        </section>
      </main>
      <div className={s.foot}><Foot /></div>
    </div>
  );
}
