# News sources and trust

The brief leaves the choice of sources to the system. These are the eight it follows, why, and how much it trusts them at the start. The list is in [`lib/config/sources.ts`](../lib/config/sources.ts).

| Source | Kind | Starting trust | Why it is here |
|---|---|---|---|
| SEC EDGAR 8-K filings | First-hand | 0.60 | Filed under legal liability, timestamped, free to open |
| FDA press announcements | First-hand | 0.60 | The regulator's own decision on a drug or device |
| SEC EDGAR Form 4 | First-hand | 0.58 | Executives buying with their own money |
| PR Newswire | Press wire | 0.55 | The company's own words at release; promotional |
| GlobeNewswire | Press wire | 0.55 | The same, with other companies |
| Business Wire | Press wire | 0.55 | The same. Its own feed was shut down, so its releases arrive through Alpaca News |
| Benzinga via Alpaca News | News desk | 0.50 | Fast and already tagged by ticker; mixes fact and comment |
| Finnhub company news | Collected | 0.45 | Wide coverage, uneven quality |

A publisher first seen inside a feed starts at 0.40, or 0.45 if it comes through Finnhub. Economic release dates come from FRED, with a saved calendar as backup. They are used to avoid buying within ten minutes of a major release.

## What was seen when the feeds were tested

Tested from a laptop on 16 December 2026 with the real keys. A cloud server may get different answers, so `npm run doctor` tests each one again.

| Source | Result |
|---|---|
| PR Newswire | Works |
| GlobeNewswire | Works from a laptop. It refuses cloud servers (403), so in production its releases arrive through Alpaca News |
| Business Wire | The public feed has been switched off |
| FDA | Works |
| SEC EDGAR 8-K | Works |
| SEC EDGAR Form 4 | Answers. No large insider purchase in the sample |
| Alpaca News | Works: 373 items in 18 hours. It labels all of them Benzinga, but none linked there, so each story is credited to the site it links to |
| Finnhub | Answers. Its links lead to open stories, mostly at Yahoo Finance. It is asked about stocks held, on the watchlist, or in the news with a link we could not confirm |

A source that fails is shown on `/status` and skipped. The others carry on.

## How trust moves

Each score is the mean of a Beta distribution. In plain words, it is wins divided by wins plus losses, where the starting score counts as ten results.

- **A completed trade** moves the score of the source behind it.
- **A story that was not traded** is also scored after the close: did the stock go the way the story suggested? This counts a quarter as much, and all such stories together count for at most twenty results.
- The score also leans on how that source has done **for that kind of event**.

Trust changes two things. It sets the size of a trade, `5.5% × (0.5 + conviction) × (0.5 + trust)`, limited by the rules. Below **0.35** the risk gate stops the trade.

With this few trades, scores move slowly. That is deliberate: one lucky trade should not make a source look good.

Before go-live, `npm run seed-priors` can set the starting trust of Alpaca's news from its last 60 days. Pages then say how many events it came from.

## What is never used

- A story whose link does not open, or that sits behind a paywall.
- A story from a news feed whose link leads to a list page, a page not in English, or a page that does not carry the headline. The company is then looked up at Finnhub instead.
- A story that does not name the US company behind the ticker. TSCO is Tesco in London and Tractor Supply in New York.
- A story older than 18 hours before the open, or two hours during the day.
- A story that tries to give the system instructions. It is stored, labelled and ignored.
