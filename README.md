# Anchorline: a news-driven trading pilot

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

Anchorline runs a $100,000 **paper** portfolio of US stocks on its own.
It reads filings and news, and Gemini proposes trades with a written reason.
Twelve checks in code decide whether a trade is allowed.
Everything is sold within two trading days, and never held over a weekend (the brief allows three trading days), and each result changes how far the source is trusted.
Karthik gets a report every evening and can change the rules by email.

A learning exercise with no real money. Nothing here is investment advice.

![Landing page with demonstration data](docs/images/landing.jpg)

*Screenshots use demonstration data, as the banner says.*

## Live links

| | |
|---|---|
| Dashboard | https://anchorline-pilot-opal.vercel.app |
| Email address of the system | `harshit-boop@agentmail.to` |

Pages, with no login: `/` overview, `/karthik`, `/family/family-01`, `/owner`, `/trades`, `/ideas`, `/rules`, `/inbox`, `/sources`, `/status`, `/verify`.

## How to verify

The `/verify` page walks through this with live examples.

1. Find a buy order in the Alpaca paper account. Its client order ID is the trade ID on the site.
2. Open that trade's card and follow the link to the news. The text as it was read is saved beside it.
3. Compare the rule checks on `/karthik` with Alpaca's own positions and cash.
4. Find a rule change in `/inbox`, the version it made in `/rules`, and that version on later trades.
5. Match the commit shown on `/verify` to this repository.

![A trade card with demonstration data: the news, the reason and the risk gate](docs/images/trade-card.jpg)

## How it works

![Component map: how one trade happens, from trigger to output](docs/component-map.png)

| Read more | |
|---|---|
| [Component map](docs/component-map.md) | Each step, part by part, and what Gemini is shown |
| [Architecture](docs/architecture.md) | The trading day, security, and what happens when a service fails |
| [Rules](docs/rules.md) | Every rule, where it is enforced, and how an email changes it |
| [Sources](docs/sources.md) | Why each source was chosen and how trust moves |
| [Runbook](docs/runbook.md) | Daily checks, stopping, and fixing problems |
| [Requirements](docs/requirements-traceability.md) | Each line of the brief and the code that delivers it |
| [Demo script](docs/demo-script.md), [Changelog](CHANGELOG.md) | |

## The main rules

| Rule | Enforced by |
|---|---|
| Paper trading only | The app will not start with any other trading address |
| Every trade starts from a specific story | Gate check 3 and a required database link |
| No stock above 10% | Gate check 5 (8% at purchase) and a trim at 9.5% |
| Never out of cash | Gate check 6: sized from cash, with a 15% floor |
| Sold within three trading days | A sell-by time set at purchase, plus a safety check for anything overdue |
| No short selling or borrowing | Alpaca account settings, checked daily |

## Email

The system has its own inbox. It sends a report at 7:15 PM India time on every trading day, including days with no trades.

Only the control address can change anything. Plain English works, for example "keep every position under 5%". `PAUSE`, `RESUME` and `PAUSE AND CLOSE` are exact commands. Questions are answered from the records. Requests for keys, for a named trade or for a new report address are refused. Mail from anyone else is logged, ignored and not answered.

## Learning

When a trade closes, the source behind it gains or loses trust. Stories that were not traded are scored too, at a quarter of the weight. Trust sets the size of the next trade, and below 0.35 the source cannot cause one. A lesson is written for each closed trade and shown to Gemini in later decisions.

## Costs

`/karthik` shows each day's cost: Gemini by model, other services, and cost per completed trade. Gemini's cost comes from the tokens each call reports. `MAX_LLM_USD_PER_DAY` (10 by default) is a hard stop for new Gemini calls. No live day has been run yet, so no real figure is given here. The demo's costs are estimates and say so.

## Try it without any keys

Needs Node 24.

```bash
npm ci
```

```bash
npm run seed-demo
```

```bash
npm run dev
```

Then open http://localhost:3000. The market, news and emails are fictional, and every page says so.

```bash
npm run simulate-week
```

This plays a full pilot week in about 20 seconds, including rule changes and trick emails, and checks the outcome.

## Go live

Keys go into Vercel and `.env.local` only. Never commit them.

1. **Alpaca.** Create a new paper account with a $100,000 balance, then create its API keys. Alpaca no longer resets an old paper account, so use a fresh one. The starting balance is recorded on the first check.
2. **Vercel.** Import this repository and add every variable in [`.env.example`](.env.example). Set `MOCK_MODE=false`, the real `APP_BASE_URL`, and a `SEC_USER_AGENT` with a real contact, such as `Anchorline Pilot name@example.com`, without angle brackets. Deploy, then make sure Deployment Protection is off for production so pages open without a login.
3. **Database.** Put the same values in `.env.local` and run `npm run db:migrate`. Then run steps 2 and 3 of [`supabase/cron.sql`](supabase/cron.sql) in the Supabase SQL editor. The calls fail harmlessly until step 7.
4. **Demo data.** Run `npm run reset-demo`. The live site shows no figures while demo rows exist.
5. **Email.** In AgentMail, add a webhook for `message.received` that points to `/api/email/inbound`, and put its secret in `AGENTMAIL_WEBHOOK_SECRET`.
6. **Doctor.** Run `npm run doctor` until nothing is red.
7. **Timer.** Run `npm run start-timer`. It puts the address and `CRON_SECRET` in Supabase Vault, and the calls begin within five minutes. Check on `/status` that the last check is recent. Add `APP_BASE_URL` and `CRON_SECRET` as GitHub repository secrets to switch on the backup. On a Vercel Pro plan, Vercel Cron can call `/api/tick` as well.
8. **Self-test.** Call `POST /api/admin/selftest` with the admin token. It runs from news to risk gate and cannot place an order.
9. **Real email test.** Send a question from the control address and check that the answer arrives in the inbox and not in spam.
10. **Look at it.** Open every page on a phone and a laptop in a private window.

Optional, before the first trade: `npm run seed-priors` sets starting trust from 60 days of Alpaca's news.

### Submission checklist

- [ ] The live link opens in a private window, with no login and no demonstration banner
- [ ] This repository is public and CI is green
- [ ] The Alpaca **paper** key pair is submitted, and never a live one
- [ ] The system's email address is submitted
- [ ] A report has reached `REPORT_TO`
- [ ] No live account or real money is connected anywhere
- [ ] Both blanks under "Live links" are filled in
- [ ] The Alpaca keys are **not** regenerated after submitting, or the graders lose access

## Tests

`npm test` covers the risk gate, holiday and early-close calendars, the hard rules, email handling, the news readers, the routes and the trade pipeline. CI also runs the simulated week twice, once on the built-in database and once on a Postgres 17 server with the driver production uses, plus a production build and two secret scans.

## Known limits

- **A few days prove little.** Twenty trades cannot show that the method works. The comparison with the S&P 500 is a fact about one week, not a forecast.
- **Free prices.** Alpaca's free feed covers one exchange (IEX), so quotes can differ slightly from the whole market.
- **Little live history.** News reading, Gemini, the risk gate, the Alpaca account and email replies were tested with real services on 16 December 2026, before the first session. Order placement had only been tested with the built-in mock by then.
- **Some sources may refuse a server.** See [what was seen](docs/sources.md#what-was-seen-when-the-feeds-were-tested).
- **Gaps.** A stop-loss limits a loss but cannot guarantee a price if a stock gaps down.
- **Policy notes** are followed by judgement and not by code.
- **Family shares are illustrative.** Put the real contributions in [`lib/config/families.ts`](lib/config/families.ts).
