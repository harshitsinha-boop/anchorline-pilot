# Changelog

## 16 December 2026: live

- The live site left demonstration mode at about 10:30 AM IST, with a starting balance of $100,000.
- The pilot window is now 16–23 December 2026, six trading days. The brief said 14–18 December, before the submission deadline moved by three days.
- Emails have a new design with charts: results by day, the pilot against the S&P 500, the account against its limits, and rule changes as before and after.
- News links: each story is credited to the site it links to, and the page must be one English story that carries the headline. Alpaca labelled everything Benzinga, and some links led to list pages or translations.
- A story must name the US company behind its ticker. A Tesco story had arrived tagged TSCO, which in New York is Tractor Supply.
- Larger positions (about 5.5 to 7.5% each, at most 8.5% at entry). The 10% cap and the 15% cash floor are unchanged.
- Positions are held for up to two trading days and never over a weekend, which frees cash for new ideas and avoids weekend gaps. Up to 14 positions and 10 new ones a day. The conviction and trust floors are unchanged.
- The search for ideas is paced to reach the trade target within the first three sessions and carries on after it.
- The dashboard shows the next step with a countdown, the path from story to trade, the timetable, the latest stories, source trust, the S&P 500 and the result of each trade, with animated graphs and arrows. Shared links have a preview image.
- A News page with every story read, its rating and what was done about it; moving news cards on the home page; and a floating market strip on every page, with a pause button.
- The site, link preview and emails use market green and red in place of violet.
- The check for demonstration rows asks the database once instead of once for each table, and a page read stops after 20 seconds, so a lost reply cannot hold a page.
- Long headlines stay inside the moving news cards, and the home page is readable from its first moment.
- The home page opens on a drawn candlestick chart in place of the glowing arc.
- GlobeNewswire refuses cloud servers, so its releases are taken from Alpaca and the headline is checked against the link's address.
- Business Wire releases now come through Alpaca, because its own feed was shut down. Slow sources get 60 seconds instead of 25, since SEC filings took 23.
- Fixed: family pages and single-trade pages failed with live data, because they asked Alpaca for the trading calendar in a way saved pages do not allow.
- Fixed: the app accepted AgentMail's instant notifications but ignored their content, so emails waited for the five-minute check.
- The public pages shorten every email address except the report's recipient and the system's own inbox.
- A buy that has not filled about two minutes after the opening orders is cancelled (it was ten). On the first evening three orders filled 6 to 13 minutes late, as the price fell through the limit, and all three then hit their stops. Later in the day the check runs every five minutes, so an order can wait up to five.
- The pages no longer explain their rules under each heading. The rules are on the Rules page and in docs/rules.md.
- Every page shows how long a position may be held (up to two trading days, never over a weekend), and the overview shows it as "Longest hold".

The phases below were built on 15 December 2026, with later fixes added in place.

## P9: documentation and automation

- README with the go-live and submission checklists, component map, architecture, rules, sources, runbook and demo script.
- CI runs lint, types, tests, the simulated week, a build and two secret scans. A GitHub workflow backs up the Supabase timer.
- A failed job now keeps trying every ten minutes while it is due. Before, three quick failures could lose the day's report.
- The trades table is in the page the server sends, so it can be read without scripts.
- Deployed to Vercel and created the Supabase tables and timer. The app needs only one database connection string to run.
- Gemini now rates stories, decides and writes. Claude remains as an alternative if only its key is set.
- Database connections that leave the machine are always encrypted.
- Demonstration mode cannot write to a remote database.
- `npm run start-timer` stores the timer's secret in Supabase Vault without pasting it into SQL.
- CI plays the simulated week on a Postgres 17 server as well.
- Removed two unused voice settings. The optional spoken brief was not built.

## P8: verify and status

- `/verify`: five steps that compare a page here with a record held elsewhere, including the running commit.
- `/status`: last and next run of every job, failures, data age, source health, pause state and any order that does not match the broker.
- Trade cards can recompute the SHA-256 fingerprint of the saved news text in the reader's browser.

## P7: landing page and dashboard

- Landing page at `/` with the live panel, pilot calendar and a comparison with the S&P 500 and Anand mode.
- Views for Karthik, each family and Mr Anand, plus trades, trade cards, ideas skipped, rules, inbox and sources.
- Pages read the database on the server, refresh after every scheduler tick, and say "no data yet" instead of going blank.
- The glow film plays only on large landscape screens. Phones and reduced-motion readers get a rim painted on canvas.

## P4 to P6: trading core, email and learning
- Twelve-check risk gate, position sizing, and one function that can place a buy order.
- Scheduler with one entry point (`/api/tick`), a lease so two checks never overlap, and unique job keys.
- Exits: profit target, stop, third-day limit, broken thesis, trims, pause and close, end of pilot.
- Partial fills: the rest is cancelled after ten minutes and what was bought gets its own protection.
- Nightly check of every trade against the broker's fills. A mismatch is shown, never hidden.
- Pre-open report, inbox rules, confirmation codes for risky changes, question answering, final report.
- Source trust from real trades and from every story that was not traded. Anand mode, family values, owner summary.
- `npm run simulate-week` runs a whole fictional pilot and checks the result.
- Fixed while testing: clearing the "sell everything" flag failed, so a PAUSE AND CLOSE email got no reply.

## P1 to P3: broker, news, Claude
- Alpaca paper broker and a mock that copies its bracket, partial-fill and rejection behaviour.
- News from SEC filings, press wires, Alpaca, Finnhub and the FDA, plus a calendar of economic releases.
- Claude calls with strict tools, zod validation and a daily spending cap.

## P0: foundations
- Schema with row level security on every table, settings, hard safety rules and the requirements list.
