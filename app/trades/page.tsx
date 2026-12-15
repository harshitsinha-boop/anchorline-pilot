import { Shell } from "@/components/Shell";
import { TradesTable } from "@/components/TradesTable";
import { Card } from "@/components/ui";
import { getTrades } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Every trade" };
export default async function Page() {
  const rows = await getTrades();
  return <Shell active="/trades" title="Every trade" lead="Each one opens to its full story: the news item, the reasoning, the twelve checks it passed and the broker's own order numbers."><Card><TradesTable rows={rows ?? []} /></Card></Shell>;
}
