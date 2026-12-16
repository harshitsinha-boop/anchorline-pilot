import { notFound } from "next/navigation";
import { Chart } from "@/components/Chart";
import { getPulse } from "@/lib/view/pulse";
import { NextUp, Timeline } from "@/components/Pulse";
import { Shell } from "@/components/Shell";
import { Card, Empty, KV, pct, s, Tag, To, tone, usd } from "@/components/ui";
import { FAMILIES, FAMILIES_LABEL } from "@/lib/config/families";
import { fmtBoth, fmtDay } from "@/lib/time/et";
import { getFamily } from "@/lib/view/data";
export const revalidate = 30;
export const generateStaticParams = () => [];
type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P) { const { slug } = await params; return { title: FAMILIES.find((f) => f.slug === slug)?.name ?? "Family" }; }
const inr = (x: number) => `₹${x.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
export default async function Page({ params }: P) {
  const { slug } = await params;
  const def = FAMILIES.find((f) => f.slug === slug);
  if (!def) notFound();
  const [f, p] = await Promise.all([getFamily(slug), getPulse()]);
  const ch = f?.value != null ? ((f.value - f.put) / f.put) * 100 : null;
  return (
    <Shell active={`/family/${slug}`} title={`${def.name}: your share`} lead="What your money is worth, and what happened to it, in plain words.">
      <Card>{f?.value != null && f.since ? <div className={s.stack}>
        <div><p className={s.hero}>{usd(f.value)}</p>{f.fx && <p style={{ fontSize: 22, marginTop: 12 }}>{inr(f.value * f.fx.rate)}</p>}<p style={{ marginTop: 8 }}><span className={tone(ch)}>{pct(ch)}</span> <span className="muted">since the start ({usd(f.value - f.put)} on {usd(f.put)})</span></p></div>
        <p className="muted">{f.fx ? `1 US dollar = ₹${f.fx.rate.toFixed(2)} on ${fmtDay(f.fx.date)}. ${f.fx.source}.` : "No exchange rate yet."}{f.at ? ` Value as of ${fmtBoth(new Date(f.at))}.` : ""}</p>
      </div> : <Empty>The figures start with the first trading day.</Empty>}</Card>
      <p><Tag tone="warn">Illustrative</Tag> <span className="muted">{FAMILIES_LABEL}</span></p>
      <div className={s.cols}>
        <Card title="What happened this week">{f?.since ? <div className={s.stack}>
          <p>{f.bought ? `The system made ${f.bought} ${f.bought === 1 ? "purchase" : "purchases"}, each after a news story about that company.` : "The system has not bought anything yet. It waits for a news story that is good enough."} {f.sold ? `It has since sold ${f.sold} of them, and ${f.won} of those made money.` : ""}</p>
          {f.best && (f.best.returnPct ?? 0) > 0 && <p>The best was {f.best.ticker}, which gained {f.best.returnPct!.toFixed(1)}%.{f.worst && (f.worst.returnPct ?? 0) < 0 ? ` The weakest was ${f.worst.ticker}, which lost ${Math.abs(f.worst.returnPct!).toFixed(1)}%.` : ""}</p>}
          {f.cashPct !== null && <p>{f.cashPct.toFixed(0)}% of the money is being kept as cash right now.</p>}
        </div> : <Empty />}</Card>
        <Card title="How your money is protected">{f ? <ul className={s.list}><li>No single company gets more than {f.rules.max_position_pct}% of the money, so one bad choice cannot do great harm.</li><li>At least {f.rules.min_cash_pct}% was set aside as cash before each purchase.</li><li>Nothing is held for more than {f.rules.max_hold_days} trading days.</li><li>Every purchase has a limit on how far it may fall before it is sold.</li><li>Nothing is bought with borrowed money.</li><li>{f.breaches === null ? "These rules have not been checked yet." : f.breaches === 0 ? "These rules have not been broken once." : `These rules were broken ${f.breaches} times. Karthik can see each case.`}</li></ul> : <Empty />}</Card>
      </div>
      <Card>{f && f.path.length > 1 ? <Chart title="Your share, day by day" labels={f.path.map((p, i) => (i === 0 ? `${fmtDay(p.date)}, start` : `${fmtDay(p.date)}, close`))} days={f.path.flatMap((p, i) => (i === 0 || p.date !== f.path[i - 1]!.date ? [{ i, label: fmtDay(p.date) }] : []))} series={[{ key: "v", name: "Your share", color: "var(--c1)", area: true, values: f.path.map((p) => p.value) }]} height={200} /> : <Empty>The chart starts after the first close.</Empty>}</Card>
      <NextUp p={p} />
      <Timeline p={p} />
      <Card title="How your share is worked out"><KV rows={[["You put in", usd(def.contributionUsd)], ["Your units", def.units.toLocaleString("en-US")], ["Your part of the whole", f ? `${f.share.toFixed(1)}%` : "no data"], ["One unit is worth", f?.unit != null ? `$${f.unit.toFixed(2)}` : "no data"]]} /></Card>
      <Card title="Other families"><p className={s.row}>{FAMILIES.map((x) => (x.slug === slug ? <strong key={x.slug}>{x.name}</strong> : <To key={x.slug} href={`/family/${x.slug}`}>{x.name}</To>))}</p></Card>
    </Shell>
  );
}
