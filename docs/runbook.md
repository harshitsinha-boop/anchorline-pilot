# Runbook

## Each trading day

1. Open `/status`. "Last check" should be under ten minutes old and nothing should need attention.
2. At 7:15 PM India time, see that the report reached `REPORT_TO` and is listed on `/inbox`.
3. After 2:45 AM India time, every closed trade should say "Alpaca-verified".

## Stop trading

Email `PAUSE` to the system's address from the control address. Open positions keep their stops and are still sold on time. `PAUSE AND CLOSE` also sells everything. `RESUME` starts again.

If email is down, the owner can pause with:

```bash
curl -X POST "$APP_BASE_URL/api/admin/pause" -H "Authorization: Bearer $ADMIN_TOKEN"
```

This switch can only stop trading. Starting again takes a `RESUME` email.

## When something looks wrong

| What you see | What to do |
|---|---|
| "The scheduler has not checked in" | In the Supabase SQL editor, run the three queries at the end of [`supabase/cron.sql`](../supabase/cron.sql). A 401 answer means `cron_secret` in Vault differs from `CRON_SECRET` in Vercel. Put the right value in `.env.local` and run `npm run start-timer`. Until it is fixed, run the "Backup tick" workflow by hand in GitHub |
| A job says "Failed" | The reason is beside it. A failed job is tried three times, then every ten minutes while its window is open |
| A trade says "Mismatch" | Compare the order IDs on the trade card with Alpaca. The broker is right. Pause first if the cause is unclear |
| "Position to look at" | Something is held at Alpaca that this system did not buy. Sell it there by hand. The system does not touch it |
| No trades for a day | Look at `/ideas`. If stories were seen and turned down, this is a quiet day. If none were seen, look at News sources on `/status` |
| No report | Look at the "Send the pre-open report" row on `/status`, then run `npm run doctor` for the AgentMail line |
| A rule email had no effect | Find it on `/inbox`. It may be waiting for a code, or have come from another address |
| Pages say "Figures are hidden" | Demo rows are still in the live database. Run `npm run reset-demo` |
| Gemini's daily cap is reached | Raise `MAX_LLM_USD_PER_DAY` in Vercel and redeploy. Selling does not depend on it |

## Useful commands

```bash
npm run doctor
```

Checks every setting and service and prints a table. It makes only harmless calls. The exception is that it sets shorting off and margin to 1x, which is the point.

```bash
curl -X POST "$APP_BASE_URL/api/admin/selftest" -H "Authorization: Bearer $ADMIN_TOKEN"
```

The same checks from the deployed app, plus a dry run from news to risk gate. It cannot place an order.

## After the pilot

Trading stops by itself after the last session in `PILOT_END`, and all positions are sold that day. The final report follows an hour after the close. Leave the site, the database and the Alpaca keys as they are until marking is finished.
