import { Shell } from "@/components/Shell";
import { Card, To } from "@/components/ui";
export default function NotFound() { return <Shell active="" title="No page here" lead="The address may be mistyped, or the trade ID may not exist."><Card><p><To href="/trades">See every trade</To> or <To href="/">go to the overview</To>.</p></Card></Shell>; }
