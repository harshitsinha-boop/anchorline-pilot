# Changelog

All work was done on 15 December 2026.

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
