import { getPulse } from "@/lib/view/pulse";
import { Flow, NextUp, Results, Stories } from "@/components/Pulse";
import { Shell } from "@/components/Shell";
import { TradesTable } from "@/components/TradesTable";
import { Card } from "@/components/ui";
import { getTrades } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Every trade" };
export default async function Page() {
  const [rows, p] = await Promise.all([getTrades(), getPulse()]);
  return <Shell active="/trades" title="Every trade"><Results rows={rows ?? []} /><Card><TradesTable rows={rows ?? []} /></Card>{!rows?.length && <><NextUp p={p} /><Flow p={p} /><Stories p={p} /></>}</Shell>;
}
