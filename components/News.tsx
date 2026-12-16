import { READS, getNews, getTape, type NewsCard, type Outcome } from "@/lib/view/news";
import { istClock } from "@/lib/time/et";
import { getChrome } from "@/lib/view/data";
import { Ago } from "./Live";
import { Marquee } from "./Marquee";
import { Trend } from "./Pulse";
import { Ext, pct, Tag, To } from "./ui";
import s from "./news.module.css";
export const OUTCOME: Record<Outcome, [string, "good" | "bad" | "warn" | "violet" | ""]> = { bought: ["Bought", "violet"], skipped: ["Looked at, not bought", ""], blocked: ["Stopped by the rules", "warn"], watching: ["Being considered", "good"], passed: ["Read, no action", ""] };
const Flash = ({ x, now }: { x: NewsCard; now: string }) => <article className={`${s.flash} ${s[x.direction] ?? ""}`}><div className={s.row}><strong>{x.ticker}</strong><Trend x={x.direction === "bullish" ? 1 : x.direction === "bearish" ? -1 : 0} /><span>{x.kind}</span><Ago at={x.at} now={now} frozen={false} /></div><h3><Ext href={x.url}>{x.title}</Ext></h3><div className={s.row}><span className={s.src}>{x.source}</span><Tag tone={OUTCOME[x.outcome][1]}>{OUTCOME[x.outcome][0]}</Tag></div></article>;
/** Moving news cards. Before the first story of the pilot they introduce the sources instead. */
export async function NewsStrip({ starts }: { starts?: string }) {
  const n = await getNews(14), cards = n?.cards ?? [];
  return <section className={s.strip}><div className={s.head}><h2>{cards.length ? "News it is reading" : "What it will read"}</h2><p>{cards.length ? <To href="/news">All the news and what it did with each story</To> : starts ? `Reading starts at ${starts} IST. These are its sources.` : "These are its sources."}</p></div>
    <Marquee label="news cards" speed={38}>{cards.length ? cards.map((x) => <Flash key={x.id} x={x} now={n!.now} />) : READS.map((r) => <article key={r.key} className={s.flash}><div className={s.row}><span>{r.kind}</span></div><h3>{r.name}</h3><p>{r.why}</p></article>)}</Marquee></section>;
}
/** The strip along the foot of every page, as on a news channel. */
export async function MarketTape() {
  const [t, c] = await Promise.all([getTape(), getChrome()]);
  if (!t?.items.length) return null;
  return <aside className={s.tape}><p className={s.live}><i className={c?.marketOpen ? s.on : ""} />{c?.marketOpen ? "Market open" : "Market closed"}<time dateTime={t.at}>{istClock(new Date(t.at))} IST</time></p><Marquee label="market prices" speed={48}>{t.items.map((x) => <span key={x.symbol} className={`${s.quote} ${x.held ? s.held : ""}`} title={`Change since the last close. ${x.held ? "The system holds this stock." : `Price of the ${x.symbol} fund.`}`}><b>{x.held ? x.symbol : x.name}</b><em>{x.held ? "held" : x.symbol}</em>${x.last.toFixed(2)}<span className={x.pct >= 0.005 ? "up" : x.pct <= -0.005 ? "down" : "muted"}><Trend x={x.pct} /> {pct(x.pct)}</span></span>)}</Marquee></aside>;
}
