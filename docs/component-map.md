# Component map

One row for each part of the system, one column for each stage. Code and Gemini are kept apart: Gemini reads and writes, code decides what is allowed.

![Component map: a grid of seven actors and six stages, from trigger to output](component-map.png)

[Open as SVG](component-map.svg) to zoom in.

## The same steps in words

| Step | Part | Stage | What happens |
|---|---|---|---|
| 1 | Supabase | Trigger | A timer calls `/api/tick` every five minutes, and every minute from 8:30 to 9:45 AM in New York |
| 2 | News sources | Input | Filings, press releases, news and economic release dates are read |
| 3 | Code | Processing | Repeats are removed, each link is opened, and the text is saved with its SHA-256 fingerprint |
| 4 | Gemini (Flash-Lite) | AI | Each story gets an event type, direction, importance and ticker |
| 5 | Code | Processing | Stories are ranked by importance, trust and freshness. Thin or very cheap stocks are dropped |
| 6 | Gemini (Hydrogen) | AI | Buy or skip, with a written reason, a word-for-word quote and what would prove it wrong |
| 7 | **Code: the risk gate** | Processing | **The review gate.** Twelve checks stand in for a human reviewer. One failure and no order can exist |
| 8 | Alpaca | Output | A buy with its profit target and stop attached. The client order ID is the trade ID |
| 9 | Code | Processing | Sells at the target, the stop, a broken reason, or the third trading day |
| 10 | Code | Processing | Every trade is matched to the broker's fills, and source trust is updated |
| 11 | Gemini | AI | Writes the lesson, the report wording and answers to questions, from figures code supplies |
| 12 | AgentMail | Output | The report goes out at 7:15 PM in India. Replies go only to Karthik's address |
| 13 | Dashboard | Output | Public pages show all of it, read from the database |

**What Gemini is shown for a decision:** the saved story inside a block marked as data, the price and its move, the rules in force, trust in that source, and lessons from earlier trades. It gets no keys and has no tool that can trade.

## As a diagram in code

```mermaid
flowchart LR
  subgraph Trigger
    T1[Supabase timer]
    T2[Email arrives at AgentMail]
  end
  subgraph Input
    N[Filings and news]
    P[Alpaca prices and account]
  end
  subgraph Context
    K[Rules, positions, trust, lessons]
  end
  subgraph Processing
    C1[Clean, check link, hash]
    C2[Shortlist]
    G{{Risk gate: 12 checks}}
    M[Watch and sell]
    E[Rules by email]
  end
  subgraph AI
    A1[Flash-Lite rates the story]
    A2[Hydrogen decides]
    A3[Gemini writes lessons and reports]
  end
  subgraph Output
    O[Alpaca orders]
    R[Report and replies]
    D[Dashboard]
  end
  T1 --> C1
  N --> C1 --> A1 --> C2 --> A2 --> G
  P --> C2
  K --> C2
  G -- all pass --> O
  G -- any fail --> D
  M --> O
  O --> A3 --> R
  O --> D
  A3 -. new trust and lessons .-> K
  T2 --> E --> R
  E -. new rule version .-> K
```
