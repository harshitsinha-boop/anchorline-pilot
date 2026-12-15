import { notFound } from "next/navigation";
import { HashCheck } from "@/components/HashCheck";
import { Shell } from "@/components/Shell";
import { Card, Empty, Ext, KV, pct, s, Tag, Tile, To, tone, usd, Verified } from "@/components/ui";
import { eventName } from "@/lib/config/rules";
import { sourceDef } from "@/lib/config/sources";
import { fmtBoth } from "@/lib/time/et";
import { exitTag, getTradeCard } from "@/lib/view/data";
export const revalidate = 30;
export const generateStaticParams = () => [];
type P = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: P) { return { title: `Trade ${decodeURIComponent((await params).id).slice(0, 40)}` }; }
const M = ({ children }: { children: React.ReactNode }) => <span className="mono">{children}</span>;
export default async function Page({ params }: P) {
  const id = decodeURIComponent((await params).id);
  if (!/^[A-Za-z0-9-]{4,60}$/.test(id)) notFound();
  const x = await getTradeCard(id);
  if (!x) notFound();
  const { t, e, p, gate } = x;
  const open = t.status === "open", weight = t.entryPrice && gate?.finalWeightPct;
  return (
    <Shell active="/trades" title={`${t.ticker}: ${e.title}`} lead={<>Trade <M>{t.id}</M></>}>
      <div className={s.row}><Verified v={t.verificationStatus} /><Tag tone="violet">Rules version {t.ruleVersionAtEntry}</Tag><Tag>{eventName(e.eventType)}</Tag><Tag>{open ? "Still held" : t.status === "closed" ? `Sold: ${exitTag(t.exitReason)}` : t.status === "pending" ? "Order waiting" : "Never filled"}</Tag></div>
      <div className={s.tiles}>
        <Tile label={open ? "Result so far" : "Result"} value={pct(x.ret)} tone={tone(x.ret)} note={x.pnl === null ? undefined : usd(x.pnl, 2)} />
        <Tile label="Bought" value={t.entryPrice ? `$${t.entryPrice.toFixed(2)}` : "Not filled"} note={t.entryAt ? `${t.filledQty} shares, ${fmtBoth(t.entryAt)}` : undefined} />
        <Tile label={open ? "Latest price" : "Sold"} value={(open ? t.lastPrice : t.exitPrice) ? `$${(open ? t.lastPrice : t.exitPrice)!.toFixed(2)}` : "No data"} note={open ? `Sell by ${fmtBoth(t.deadlineAt)}` : t.exitAt ? fmtBoth(t.exitAt) : undefined} />
        <Tile label="Trading days held" value={x.day ?? "0"} note="The limit is three" />
        <Tile label="Planned size" value={weight ? `${gate.finalWeightPct!.toFixed(1)}%` : "No data"} note="Of the whole portfolio" />
      </div>
      <div className={s.cols}>
        <Card title="1. The news">
          <div className={s.stack}>
            <p><Ext href={e.url}>{e.title}</Ext></p>
            <KV rows={[["Source", sourceDef(e.source).name], ["Published", fmtBoth(e.publishedAt)], ["Read by the system", fmtBoth(e.fetchedAt)], ["Link", e.linkOk ? <Tag key="l" tone="good">Opened when checked</Tag> : e.linkOk === false ? <Tag key="l" tone="bad">Not opening now</Tag> : <Tag key="l">Publisher blocks automatic checks</Tag>], ...(x.others.length ? [["Also reported by", x.others.map((o) => sourceDef(o.source).name).filter((n, i, a) => a.indexOf(n) === i).join(", ")] as [string, string]] : [])]} />
            <div><p className="muted">Text saved at the time</p><blockquote className={s.quote}>{e.excerpt}</blockquote></div>
            <p className="muted">SHA-256 fingerprint <M>{e.textSha256}</M></p>
            <HashCheck text={e.excerpt} expected={e.textSha256} />
          </div>
        </Card>
        <Card title="2. The reason, written before buying">
          <div className={s.stack}>
            <p>{p.thesis}</p>
            <blockquote className={s.quote}>{p.evidenceQuote}</blockquote>
            <div><p className="muted">What would prove it wrong</p><p>{p.whatWouldProveWrong}</p></div>
            <KV rows={[["Conviction", `${(p.conviction * 100).toFixed(0)}%`], ["Trust in this source then", t.trustAtEntry === null ? "no data" : t.trustAtEntry.toFixed(2)], ["Expected move", p.expectedMovePct === null ? "not stated" : pct(p.expectedMovePct, 1)], ["Sell for a gain at", t.takeProfitPrice ? `$${t.takeProfitPrice.toFixed(2)}` : "no data"], ["Sell to stop a loss at", t.stopPrice ? `$${t.stopPrice.toFixed(2)}` : "no data"], ["Decided", `${fmtBoth(p.createdAt)}, by ${p.model}`]]} />
          </div>
        </Card>
      </div>
      <Card title="3. The risk gate" lead={<>Code, not the AI, makes these twelve checks. All of them must pass before an order can exist. They used <To href="/rules">rule version {gate?.ruleVersion ?? t.ruleVersionAtEntry}</To>.</>}>
        {gate ? <div className={s.scroll}><table className={`${s.table} ${s.cards}`}><thead><tr><th>Check</th><th>Found</th><th>Needed</th><th>Outcome</th></tr></thead><tbody>{gate.checks.map((c) => <tr key={c.id}><td className={s.full}>{c.id}. {c.name}</td><td data-l="Found">{c.value}</td><td data-l="Needed">{c.limit}</td><td>{c.passed ? <Tag tone="good">✓ Passed</Tag> : <Tag tone="bad">✕ Stopped</Tag>}</td></tr>)}</tbody></table></div> : <Empty />}
      </Card>
      <div className={s.cols}>
        <Card title="4. The broker's record" lead="Look these up in the Alpaca paper account. The client order ID is the trade ID on this page.">
          <KV rows={[["Client order ID", <M key="a">{t.id}</M>], ["Buy order", <M key="b">{t.entryOrderId ?? "none"}</M>], ["Bought", t.entryPrice ? `${t.filledQty} of ${t.qty} at $${t.entryPrice.toFixed(4)}` : "nothing"], ["Profit target order", <M key="c">{t.tpOrderId ?? "none"}</M>], ["Stop order", <M key="d">{t.slOrderId ?? "none"}</M>], ...(t.exitOrderId ? [["Sell order", <M key="e">{t.exitOrderId}</M>] as [string, React.ReactNode]] : []), ...t.trims.map((y, i) => [`Reduced by ${y.qty}`, <span key={i}>at ${y.price.toFixed(2)}, {fmtBoth(new Date(y.at))}<br /><M>{y.orderId}</M></span>] as [string, React.ReactNode]), ["Match", t.verificationNote ?? "not checked yet"], ["Last matched", t.alpacaVerifiedAt ? fmtBoth(t.alpacaVerifiedAt) : "not yet"]]} />
        </Card>
        <Card title="5. How it ended, and the lesson">
          {t.status === "closed" ? <div className={s.stack}><p>Sold because {x.exitWords ?? "it was closed"}.{t.exitNote ? ` ${t.exitNote}` : ""}</p>{t.postmortem ? <><p>{t.postmortem}</p><div><p className="muted">Lesson carried into later decisions</p><p>{t.lesson}</p></div></> : <p className="muted">The lesson is written after the market closes.</p>}</div> : <Empty>{open ? `Still held. It must be sold by ${fmtBoth(t.deadlineAt)}.` : "Nothing was bought, so there is nothing to learn from."}</Empty>}
        </Card>
      </div>
    </Shell>
  );
}
