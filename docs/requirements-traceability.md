# Requirements traceability

Source of truth: the original brief, *"The News-Driven Pilot at Anchorline Capital"* (PDF, 2 pages).
Every requirement in it is listed here with the phase and the code that delivers it.

## Requirements

| # | What the brief asks for | Phase | Where it is delivered |
|---|---|---|---|
| R1 | Trade US stocks in an Alpaca **paper** account with $100,000; never a live account or real money | P0, P1 | `lib/config/invariants.ts` (refuses any URL but `paper-api.alpaca.markets`), `lib/broker/alpaca.ts`, `npm run doctor` |
| R2 | Read company announcements, regulator filings **and economic news** | P2 | `lib/news/*`: SEC EDGAR, press-release wires, Alpaca News, Finnhub, `lib/news/macro.ts` |
| R3 | Work on its own, with no analyst and no button, for the whole pilot | P4 | `/api/tick` + `lib/jobs/scheduler.ts`, `supabase/cron.sql`, `.github/workflows/tick.yml` backup |
| R4 | Not "everything into whatever looks hottest" | P4, P6 | Risk gate; *Anand mode* simulates that idea for comparison and never trades it |
| R5 | The committee can see **why** each trade was made | P4, P7 | `/trades/[id]` trade card |
| R6 | No single bad decision can wipe out the portfolio | P4 | Position cap, cash floor, stop-loss on every entry, daily loss halt (`lib/gate/gate.ts`) |
| R7 | Goal: grow the $100,000 as much as possible | P3, P4 | Decision prompt, conviction × trust sizing (`lib/gate/sizing.ts`) |
| R8 | Runs on every US trading day in the window: 14–18 December 2026 in the brief, 16–23 December as run (see Test window below) | P1, P4 | `PILOT_START` / `PILOT_END` in config, Alpaca trading calendar |
| R9 | Every position is opened because of a specific news event | P4 | Gate check 3; `trades.event_id` is `NOT NULL` |
| R10 | Every position is sold within three trading days | P1, P4 | `computeDeadline()`; `exits` job; overdue safety net in `monitor` |
| R11 | No single stock above 10% of the portfolio | P4 | Gate check 5; drift trim in `lib/jobs/compliance.ts` |
| R12 | The account never runs out of cash | P4 | Gate check 6: sized from `cash`, with a floor and a 1% buffer |
| R13 | At least 20 completed trades by the end | P4, P7 | Pace tracker (`getPace` in `lib/jobs/portfolio.ts`); widens the funnel, never lowers the bar |
| R14 | A trade without a good reason is worse than no trade; a quiet day is fine | P3, P4 | Conviction and trust floors; SKIPs stored on `/ideas` |
| R15 | Every trade has a written reason someone can check later, including the news it came from | P2–P4, P7 | Saved excerpt + SHA-256 + URL + link check; thesis and verbatim evidence quote |
| R16 | The system chooses which public news and filings to follow | P2, P9 | `lib/config/sources.ts`, `docs/sources.md` |
| R17 | ...and how far to trust each source | P6 | `lib/learning/trust.ts` |
| R18 | After a trade closes the system learns; a source that keeps leading it wrong counts for less | P6 | `learn` job → Beta scores → blended trust → sizing **and** gate |
| R19 | Karthik emails a change to the conditions; the system follows it from then on | P5 | `lib/email/inbound.ts`, `lib/email/rule-engine.ts`, `rules_versions` |
| R20 | Other emails may also arrive | P5 | Sender check, authentication check, classifier, `/inbox` log |
| R21 | Each evening before the US open, a short email: what was bought or sold, why, what happened to earlier trades | P5 | `report` job, 08:45 ET = 7:15 PM IST |
| R22 | On a quiet day the email still says nothing was done, and why | P5 | `quietReason()` in `lib/email/report-data.ts` |
| R23 | A live dashboard with the trades and the portfolio's progress | P7 | `/` |
| R24 | Karthik: every trade, its reason, and the **cost of running the system each day** | P7 | `/karthik`, `daily_costs` |
| R25 | A family point-of-contact view of their own share (one representative view is enough) | P7 | `/family/family-01` (all 14 exist) |
| R26 | Mr Anand: a summary of how the portfolio is doing overall | P7 | `/owner` |
| R27 | Reports go to `squad_1@pg27.mesaschool.co`; rule changes come from the same address | P5 | `REPORT_TO`, `CONTROL_SENDER`; outbound allowlist in `lib/email/send.ts` |
| R28 | Submit the live link, the GitHub repo, the paper key pair and the system's email address | P9 | README submission checklist |
| R29 | The graders read orders, positions and fills in the paper account | P4, P8 | `client_order_id` = trade ID; `/verify`; reconciliation |
| R30 | The graders follow the news links behind the trades | P2 | Link check at ingestion and nightly; paywalled or broken links are skipped |
| R31 | The graders read the emails the system sends, and write to it as Karthik | P5 | Outbound log, inbound handling, replies |
| R32 | A link that does not open scores zero | P7 | Public pages, no login, cached last-good render if the database is down |
| R33 | A learning exercise; nothing is investment advice | P7 | Footer on every page and email |

## Conflicts and differences between the brief and the build prompt

| Topic | Brief | Build prompt | What we do |
|---|---|---|---|
| Submission deadline | 13 Dec 2026, end of day | Extended to 16 Dec 2026, 11:59 PM IST | Follow the extension. No date is hard-coded |
| Test window | 14–18 Dec 2026 | May shift; unconfirmed | Run from 16 to 23 Dec 2026. The submission deadline moved three days, so the window moves with it: five trading days from 17 Dec end on 23 Dec, because markets close on 19 and 20 Dec. 16 Dec is added as the first live day. This is the team's choice, not a confirmed instruction. `PILOT_START` / `PILOT_END` set it; the code's default is still the brief's dates |
| Following Karthik's changes | "Follow it from then on", with no exceptions | Changes that weaken a core safety rule need a one-time code | Ordinary changes apply at once. Only the few listed weakening changes wait for a confirmation reply, and the reply says so. **Tension:** if nobody answers the code request, that change is not applied |
| Position limit | 10% of the portfolio | 8% at entry, 10% cap, trim at 9.5% | Stricter than the brief, so it always satisfies it |
| News ingestion hours | Not stated | 04:00–16:00 ET | Extended to 20:00 ET (config), because most earnings are released after the close |

No requirement in the brief was missing from the build prompt. Two needs that it only implies were added:

1. **Conditions we did not foresee.** Karthik can ask for something no typed setting covers. Those become *policy notes*: they are stored with a rule version, given to the decision model, and labelled as enforced by judgement and not by code.
2. **Late start.** If the system goes live part-way through the window, the calendar, deadlines, pace and first report all work from the go-live moment.
