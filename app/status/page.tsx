import { Ago } from "@/components/Live";
import { Shell } from "@/components/Shell";
import { Card, Empty, Ext, s, Tag, Tile, To } from "@/components/ui";
import { getStatus } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Status" };
export default async function Page() {
  const d = await getStatus();
  const c = d?.chrome;
  const ago = (at: string | null) => (at && c ? <Ago at={at} now={c.now} frozen={c.frozen} /> : "not yet");
  const late = c?.lastTick && !c.frozen ? +new Date(c.now) - +new Date(c.lastTick.at) > 15 * 60_000 : false;
  const trouble = d ? [...(late ? ["The scheduler has not checked in for over 15 minutes."] : []), ...(c?.paused ? ["Trading is paused. No new positions will be opened."] : []), ...d.mismatches.map((m) => `Trade ${m.id} does not match the broker: ${m.note}`), ...d.odd.map((o) => `Position to look at: ${o}`)] : [];
  return (
    <Shell active="/status" title="Status" lead="Whether each part of the system is running, and when it runs next.">
      {trouble.length > 0 && <Card className={s.alert} title="Needs attention"><ul className={s.list}>{trouble.map((t) => <li key={t}>{t}</li>)}</ul></Card>}
      <div className={s.tiles}><Tile label="Last check" value={ago(c?.lastTick?.at ?? null)} note={c?.lastTick ? `From ${c.lastTick.source}` : undefined} /><Tile label="Trading" value={c ? (c.paused ? "Paused" : "Allowed") : "No data yet"} tone={c?.paused ? "down" : undefined} /><Tile label="Latest story stored" value={ago(d?.newsAt ?? null)} /><Tile label="Latest portfolio figure" value={ago(d?.snapAt ?? null)} /><Tile label="Checked with Alpaca" value={ago(c?.reconciledAt ?? null)} /></div>
      <Card title="Jobs">{d ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Job</th><th>Last run</th><th>Took</th><th>Result</th><th>Next run</th></tr></thead><tbody>{d.jobs.map((j) => <tr key={j.name}><td className={s.full}>{j.label}<br /><span className="muted">{j.when}</span></td><td data-l="Last run">{j.at ?? "Not yet"}</td><td data-l="Took" className={s.nowrap}>{j.ms === null ? "" : j.ms < 1000 ? "under 1 s" : `${(j.ms / 1000).toFixed(1)} s`}</td><td className={s.full}>{j.status && <Tag tone={j.status === "ok" ? "good" : j.status === "failed" ? "bad" : "warn"}>{j.status === "ok" ? "✓ Done" : j.status === "failed" ? "✕ Failed" : j.status === "continue" ? "Continues next check" : "Running"}</Tag>} <span className="muted">{j.detail?.slice(0, 220)}</span></td><td data-l="Next run">{j.next}</td></tr>)}</tbody></table></div> : <Empty />}</Card>
      <div className={s.cols}>
        <Card title="News sources">{d?.sources.length ? <ul className={s.list}>{d.sources.map((x) => <li key={x.name}><div className={`${s.row} ${s.between}`}><span>{x.name}</span>{x.error ? <Tag tone="bad">✕ Not answering</Tag> : x.okAt ? <Tag tone="good">✓ Read {ago(x.okAt)}</Tag> : <Tag>Not read yet</Tag>}</div>{x.error && <p className="muted">{x.error}</p>}</li>)}</ul> : <Empty />}</Card>
        <Card title="News links behind trades" lead="Each link is opened again every night.">{d?.links.length ? <ul className={s.list}>{d.links.map((l) => <li key={l.tradeId}><To href={`/trades/${l.tradeId}`}>{l.tradeId}</To><p className="muted">{l.note}. <Ext href={l.url}>Try the link</Ext>. The saved text is on the trade card.</p></li>)}</ul> : <Empty>{d ? "Every link opened at the last check." : "No data yet."}</Empty>}</Card>
        <Card title="Failures in the last two days">{d?.fails.length ? <ul className={s.list}>{d.fails.map((f) => <li key={f.id}><p>{f.job}</p><p className="muted">{f.at}: {f.error}</p></li>)}</ul> : <Empty>{d ? "None." : "No data yet."}</Empty>}</Card>
      </div>
    </Shell>
  );
}
