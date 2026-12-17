import { NewsStrip, OUTCOME } from "@/components/News";
import { NewsBoard } from "@/components/NewsBoard";
import { Flow, NextUp } from "@/components/Pulse";
import { Shell } from "@/components/Shell";
import { Card } from "@/components/ui";
import { getNews } from "@/lib/view/news";
import { getPulse } from "@/lib/view/pulse";
export const revalidate = 30;
export const metadata = { title: "News" };
export default async function Page() {
  const [n, p] = await Promise.all([getNews(120), getPulse()]);
  return <Shell active="/news" title="News">
    <NextUp p={p} />
    {n?.cards.length ? <Card><NewsBoard cards={n.cards} now={n.now} words={OUTCOME} /></Card> : <NewsStrip starts={p?.begun ? undefined : p?.steps[0]?.time} />}
    <Flow p={p} />
  </Shell>;
}
