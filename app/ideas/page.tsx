import { Shell } from "@/components/Shell";
import { Card, Empty, Ext, pct, s, Tag, Tile, tone } from "@/components/ui";
import { getIdeas } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Ideas it passed on" };
export default async function Page() {
  const d = await getIdeas();
  return (
    <Shell active="/ideas" title="Ideas it passed on" lead="A trade without a good reason is worse than no trade. These are the ones it turned down, and why.">
      {d && d.seen > 0 && <div className={s.tiles}><Tile label="Stories stored" value={d.seen.toLocaleString("en-US")} /><Tile label="Set aside before any decision" value={d.dropped.toLocaleString("en-US")} /><Tile label="Considered, then passed on" value={d.ideas.length} /></div>}
      <div className={s.wide}>
        <Card title="Considered, then passed on">{d?.ideas.length ? <ul className={s.list}>{d.ideas.map((i) => <li key={i.id}><div className={s.row}><strong>{i.ticker}</strong>{i.by === "gate" ? <Tag tone="warn">Stopped by the risk gate</Tag> : <Tag>Claude chose to skip</Tag>}<span className="muted">confidence {(i.conviction * 100).toFixed(0)}%</span></div><p><Ext href={i.url}>{i.title}</Ext></p>{i.reasons.map((r) => <p key={r} className="muted">{r}</p>)}<p className="muted">{i.source}, {i.at}{i.after !== null && <>. By the next close the stock had moved <span className={tone(i.after)}>{pct(i.after)}</span></>}</p></li>)}</ul> : <Empty>Nothing has been turned down yet.</Empty>}</Card>
        <Card title="Why stories are set aside" lead="Simple filters drop these before Claude is asked to choose.">{d?.why.length ? <ul className={s.list}>{d.why.map((w) => <li key={w.why}><div className={`${s.row} ${s.between}`}><span>{w.why.charAt(0).toUpperCase() + w.why.slice(1)}</span><strong>{w.n}</strong></div></li>)}</ul> : <Empty />}</Card>
      </div>
    </Shell>
  );
}
