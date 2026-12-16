import { Shell } from "@/components/Shell";
import { Card, Empty, s, Tag } from "@/components/ui";
import { getInbox } from "@/lib/view/data";
export const revalidate = 30;
export const metadata = { title: "Inbox" };
const KIND: Record<string, string> = { RULE_CHANGE: "Rule change", PAUSE: "Pause", RESUME: "Resume", PAUSE_AND_CLOSE: "Pause and close", QUESTION: "Question", REPORT_REQUEST: "Report request", TRADE_INSTRUCTION: "Trade instruction", RECIPIENT_CHANGE: "Change of recipient", NOISE: "Nothing to act on", SUSPICIOUS: "Suspicious", OTHER_SENDER: "Other sender", CONFIRMATION: "Confirmation code", report: "Pre-open report", final: "Final report", report_on_request: "Report on request" };
export default async function Page() {
  const m = await getInbox();
  return (
    <Shell active="/inbox" title="Inbox" lead={m ? <>Every email that arrived, and what the system did about it. Only {m.control} can change anything{m.test ? `, and until ${m.test.until} the team's own test address, ${m.test.address}` : ""}. Everyone else is recorded, ignored and not answered. Other addresses are shortened for privacy.</> : "Every email that arrived, and what the system did about it."}>
      <Card title="Received">{m?.received.length ? <ul className={s.list}>{m.received.map((x) => <li key={x.id}>
        <div className={s.row}><strong>{x.subject || "No subject"}</strong>{x.control ? <Tag tone="violet">Control address</Tag> : <Tag>Other sender</Tag>}<Tag tone={x.kind === "SUSPICIOUS" ? "bad" : ""}>{KIND[x.kind] ?? (x.kind || "Not sorted yet")}</Tag>{x.auth && <Tag tone={x.auth === "pass" ? "good" : x.auth === "fail" ? "bad" : "warn"}>{x.auth === "pass" ? "Sender confirmed" : x.auth === "fail" ? "Sender check failed" : "Sender not confirmed"}</Tag>}</div>
        <p className="muted">{x.from}, {x.at}</p><p>{x.action ?? "Waiting to be handled"}</p>
        <details className={s.details}><summary>Read the email{x.reply ? " and the reply" : ""}</summary><div className={s.stack}><pre className={s.quote}>{x.text}</pre>{x.reply && <div><p className="muted">Reply sent {x.reply.at}</p><pre className={s.quote}>{x.reply.text}</pre></div>}</div></details>
      </li>)}</ul> : <Empty>No email has arrived yet.</Empty>}</Card>
      <Card title="Reports sent">{m?.sent.length ? <ul className={s.list}>{m.sent.map((x) => <li key={x.id}><div className={s.row}><strong>{x.subject}</strong><Tag>{KIND[x.kind] ?? x.kind}</Tag></div><p className="muted">To {x.to}, {x.at}</p><details className={s.details}><summary>Read the report</summary><pre className={s.quote}>{x.text}</pre></details></li>)}</ul> : <Empty>The first report goes out at 8:45 AM New York time, 7:15 PM in India, on the next trading day.</Empty>}</Card>
    </Shell>
  );
}
