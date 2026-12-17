# Rules

## Conditions that an email from Karthik can change

The starting values are in [`lib/config/rules.ts`](../lib/config/rules.ts). The values in force now are on the `/rules` page.

| Rule | Start | Why |
|---|---|---|
| Largest position | 10% | The brief's limit. Checked all day; a stock that grows past 9.5% is trimmed |
| Largest new position | 8% | Leaves room for a winner to grow under the 10% limit |
| Cash floor | 15% | The account can never run out of cash |
| Longest holding period | 3 trading days | The brief's limit. The day of purchase is day one |
| Open positions at once | 10 | Spreads the risk |
| New positions per day | 8 | Leaves cash for later days |
| Stop-loss | 2% to 5% | Every trade has a planned worst case |
| Take-profit | 3% to 10% | Every trade has a planned good exit |
| Daily loss that halts buying | 3% | A bad day cannot become a very bad one |
| Lowest conviction | 0.60 | A weak reason is worse than no trade |
| Lowest source trust | 0.35 | A source that keeps being wrong stops counting |
| Biggest price gap to chase | 8% | The news is probably already in the price |
| Lowest share price, daily volume | $5, $20 million | Small stocks are hard to sell quickly |
| Event types | All but takeover targets | A target's price jumps at once, so little is left to gain |
| Blocked or allowed tickers, blocked sectors, sources switched off | None | Karthik can name any |
| Report time | 8:45 AM ET | Before the open, every trading day |
| Completed trades wanted | 20 | Used to track pace. Falling behind widens the search but never lowers the bar |

If Karthik asks for something none of these covers, it becomes a **policy note**. Gemini sees it with every decision. The reply says that judgement enforces it, and not code.

## How a change is handled

1. The sender must be the control address, and the mail provider's checks must not fail.
2. Gemini reads the request and fills in a typed form. It cannot change a rule itself.
3. Code checks each value against its allowed range. Anything outside is refused, with the reason in the reply.
4. A new rule version is stored and applies at once. Any position now over a limit is trimmed when the market is open.
5. A reply shows each value before and after. Every later trade carries the new version number.

A few changes weaken a core protection. They wait for a four-digit code sent back from the same address: a single stock above 20%, cash below 5%, a daily loss limit above 10%, or a stop wider than 10%. Any loosening also waits if the mail provider could not confirm the sender.

## Rules that no email can change

| Rule | Where it is enforced |
|---|---|
| Paper trading only | `assertPaperOnly()` in [`invariants.ts`](../lib/config/invariants.ts) stops the app at start |
| No short selling, borrowing, options, crypto or leveraged funds | Alpaca account settings, the gate, and the order code |
| Buys are sized from cash, never buying power | Gate check 6 |
| No order without a stored, approved gate result | `executeApprovedProposal()` in [`execute.ts`](../lib/jobs/execute.ts) |
| Every trade links to a stored story with its text, fingerprint and times | Gate check 3 and the database |
| Outside text is data, never instructions | [`lib/llm`](../lib/llm) |
| Only one address can change rules or get replies | [`lib/email/auth.ts`](../lib/email/auth.ts), [`send.ts`](../lib/email/send.ts) |
| Keys are never sent or shown | `redactSecrets()` in [`env.ts`](../lib/config/env.ts) |
| Missing figures say "no data" | Pages and emails |

## The twelve checks

1. Trading is on and today is in the pilot.
2. The market is open, outside the first 10 and last 15 minutes, and not within 10 minutes of a major release.
3. The trade is linked to a fresh story that opens and has not been used before.
4. The stock can be traded, is liquid, is not already held, and is not blocked.
5. The size is within the limit.
6. Enough cash is left.
7. There is room for another position.
8. The portfolio has not lost too much today.
9. Conviction and source trust are high enough.
10. The price has not already jumped.
11. An exit within the holding limit, a stop and a target are all set.
12. The rule version is recorded.

A buy that does not fill promptly is cancelled: about two minutes after the opening orders, and at the next five-minute check later in the day. Shares already bought keep their stop and target.

Every check is stored with what was found and what was needed, for trades that passed and for those that did not.
