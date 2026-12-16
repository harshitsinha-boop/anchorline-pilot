# Architecture

One Next.js app on Vercel, one Postgres database on Supabase, and a timer that calls one address. See the [component map](component-map.md) for the flow of a trade.

## The parts

| Part | Where | What it does |
|---|---|---|
| Scheduler | [`lib/jobs/scheduler.ts`](../lib/jobs/scheduler.ts), [`app/api/tick`](../app/api/tick/route.ts) | Works out which jobs are due in New York time and runs them |
| News | [`lib/news`](../lib/news) | Reads each source, checks links, removes repeats |
| Gemini | [`lib/llm`](../lib/llm) | Rates stories, decides, writes. Every answer must fit a schema |
| Risk gate | [`lib/gate/gate.ts`](../lib/gate/gate.ts) | Twelve checks with no clock, network or database of its own |
| Orders | [`lib/jobs/execute.ts`](../lib/jobs/execute.ts) | `executeApprovedProposal()` is the only code that can buy |
| Broker | [`lib/broker`](../lib/broker) | Alpaca, and a mock with the same interface |
| Email | [`lib/email`](../lib/email) | Reports, inbox rules, replies |
| Learning | [`lib/jobs/learn.ts`](../lib/jobs/learn.ts), [`lib/learning/trust.ts`](../lib/learning/trust.ts) | Lessons and source trust |
| Pages | [`app`](../app), [`lib/view`](../lib/view) | Read the database on the server |

## A trading day

| New York | India | Job |
|---|---|---|
| 4:00 AM to 8:00 PM | 2:30 PM to 6:30 AM | Read news, rate each story |
| 8:30 AM | 7:00 PM | Choose today's trades and run the gate |
| 8:45 AM | 7:15 PM | Send the report |
| 9:30 AM | 8:00 PM | Market opens. Anand mode picks its simulated stock |
| 9:40 AM | 8:10 PM | Run the gate again on live prices, then place orders |
| 9:45 AM to 3:30 PM | 8:15 PM to 2:00 AM | Watch positions and new stories |
| 3:40 PM | 2:10 AM | Sell whatever has reached its last day |
| 4:15 PM | 2:45 AM | Match every trade to the broker |
| 4:45 PM | 3:15 AM | Learn, score untraded stories, write Mr Anand's summary |
| 5:00 PM, last day | 3:30 AM | Final report |

Times near the close move with Alpaca's calendar, so early closes need no special setting. Email is read all day, every day.

## Choices worth knowing

- **One address, many jobs.** Each job has a key for its day or minute, stored with a unique index. Two timers can call at once and a job still runs once. A lease stops two checks from trading at the same time.
- **Missed calls heal.** Each job has a window, not an instant. If the 9:40 call is lost, the next one does the work until 11:30.
- **The gate runs twice**, when the trade is planned and again just before the order. Prices and cash may have changed.
- **The stop and target live at the broker**, so they work even if this app is down.
- **News is data.** It is passed to Gemini inside marked blocks. Gemini can only answer through a strict tool, and an answer that does not fit the schema means no action.
- **Two clocks, one store.** Times are saved in UTC, worked out in New York time, and shown in both Indian and New York time.
- **Pages stay up.** They are cached and marked for refresh after each check. If the database is down, the last good copy is still served.

## Security

- The trading address must be `https://paper-api.alpaca.markets`. Anything else stops the app from starting.
- Shorting is switched off and margin set to 1x at the broker, and checked each day.
- The database is reachable only from the server. Row level security is on for every table, with no public policies.
- The timer, the admin routes and the email webhook each need their own secret. `CRON_SECRET` is kept in Supabase Vault, not in the SQL.
- Only `CONTROL_SENDER` can change rules (`TEST_SENDER` can too, but only until `TEST_SENDER_UNTIL`, and the inbox page says so while it lasts), and the sender check must not fail. Outgoing mail can go only to that address and `REPORT_TO`.
- Known keys are removed from errors, logs and emails.
- Pages send a content security policy and show all outside text escaped.

## When a service fails

| Failure | What happens |
|---|---|
| Gemini is down, or its daily cap is reached | No new trades. Selling, the report and the rule checks need no AI and carry on |
| A news source is down | It is skipped and shown on `/status` |
| Alpaca is down | Nothing is bought. Stops and targets still work at the broker. Jobs try again on the next call |
| AgentMail is down | The report is tried three times, then every ten minutes until noon in New York. The dashboard is unaffected |
| The timer stops | GitHub Actions calls as a backup. `/status` shows a warning after 15 minutes |
| The database is down | No trading. Pages serve their last good copy |

Gemini is used by default. If only `ANTHROPIC_API_KEY` is set, the same jobs run on Claude. The model that answered is stored with the decision.
