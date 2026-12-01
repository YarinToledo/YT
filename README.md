# TradePilot

Personal trading journal and risk planner. Trades are entered manually; stock research uses the configured server-side market-data and AI providers. No orders are sent to a broker.

```
apps/web     Vite + React + TypeScript (deploy to Vercel)
supabase/    SQL migrations (Postgres + Auth + RLS) and Edge Functions
worker/ibkr  IB Gateway + Python worker for live signals (cloud server)
design/      original HTML prototype
```

## Features

- **Overview**: equity, realized P&L, win rate, open positions, 30-day equity curve, live risk usage, activity feed
- **Trade planner**: sizes a position from entry/stop/target using `risk % × current equity`, always rounding down so risk never exceeds budget; warns below your minimum R:R
- **Risk enforcement**: opening a position is blocked when max open positions, the daily loss limit, or the weekly loss limit (week starts Monday) is reached
- **Lifecycle**: planned → open (record fill) → closed (record exit, fees, notes) or cancelled
- **Trade journal**: filter, search, edit, delete, CSV export
- **Analytics**: profit factor, expectancy, average R, breakdowns by symbol, setup and direction
- **Market watch**: watchlist with notes and a "plan trade" shortcut
- **Settings**: starting capital, fractional shares, risk limits
- **Today's trading plan** (`/plan`): the course's day-trading rules checked against today's session, with order levels and statuses
- **Long-term plan** (`/long-term`): the course's long-term portfolio rules, fair-value calculator, Top 10 review and tracking against QQQ and SPY

## Run locally

```bash
cd apps/web
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests for sizing / P&L / risk math
```

With no Supabase keys the app runs in **demo mode**: sample data stored in your browser's localStorage.

## Connect Supabase

1. Create a project at supabase.com (free tier is fine).
2. SQL Editor → paste and run `supabase/migrations/20261117000000_init.sql`
   (or `supabase db push` if you use the Supabase CLI).
3. Authentication → Users → **Add user** with your email and password.
   Then Authentication → Providers → Email → turn off "Allow new users to sign up" so nobody else can register.
4. Copy `apps/web/.env.example` to `apps/web/.env` and fill in Settings → API → Project URL and anon key.
5. Restart `npm run dev` and sign in.

## Stock analysis (Financial Modeling Prep)

The **Stock Analysis** page calls the `market-data` Edge Function, which proxies Financial Modeling Prep so the key stays server-side.

1. Get a free key at financialmodelingprep.com.
2. Supabase → Edge Functions → Secrets → add `FMP_API_KEY`.
3. Deploy `supabase/functions/market-data/index.ts` (Dashboard → Edge Functions → Deploy a new function → Via Editor, name `market-data`),
   or `npx supabase functions deploy market-data --project-ref <ref>`.

The **AI analyst** on that page uses the same function with a second secret, `ANTHROPIC_API_KEY` (console.anthropic.com).
It sends Claude the computed data plus your risk settings; Claude adds web search for news and returns a recommendation
and a trade plan. Each run costs a few cents.

Indicators (SMA, RSI, MACD, ATR, support/resistance) are computed in the browser in `apps/web/src/lib/indicators.ts`.

## Hot stocks

The **Hot Stocks** page runs a momentum-swing "stocks in play" screen on end-of-day data: FMP biggest gainers + most active
+ your watchlist, filtered in the browser (`apps/web/src/lib/hotstocks.ts`) for unusual volume, a strong close and an uptrend.
Each pass gets a buy-stop / stop / target plan at your R:R and risk %. "Rank with AI" asks Claude to check the news behind each
move and rank them. A scan costs about 2 + N FMP requests (N ≤ 30); the free plan allows 250 a day.

## Live data from Interactive Brokers

`worker/ibkr/` runs IB Gateway (paper account, read-only) and a Python worker on a cloud server. It pushes Opening Range
Breakout signals and a hot-stocks snapshot through the `ingest` Edge Function into `market_signals`, shown live on the
Hot Stocks page. Setup: `worker/ibkr/README.md`.

## Deploy to Vercel

Import the repo in Vercel, set **Root Directory** to `apps/web`, framework preset Vite, and add the
`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` environment variables. `vercel.json` handles SPA routing.

## Six-specialist research desk

Open **Research Desk** (`/agents`) for six explicit workflows: the existing momentum screener,
daily/weekly technical analysis, the existing on-demand AI/news review, strategy backtesting,
portfolio stress, and a review of the last 20 dated closed trades. `tool` and `s` URL parameters
retain the selected workflow and symbol. Hebrew/English, RTL, keyboard navigation and narrow screens
are supported. AI requests still require an explicit button press.

The desk reuses the existing `market-data` function and account store. No new secrets, database
migrations, model service, or backend deployment are required. Existing FMP/Anthropic/Supabase
configuration is still needed for market data and AI; the demo displays that limitation honestly.
Portfolio and journal tools operate on whatever account is currently loaded, including labelled demo data.

`apps/web/src/lib/desk.ts` contains the auditable calculations:

- Weekly candles aggregate provider OHLCV; the current New York calendar week is excluded conservatively,
  even after Friday's close. At least 30 prior weekly candles are required for the weekly indicator card;
  indicators with longer warmups remain blank.
- Backtesting supports a configurable SMA crossover and a prior-high breakout. Signals use the previous
  bar and fill at the next open. One long position, cash-capped sizing, both-sided fees/slippage, gap-stop
  fills at the open, stop-first treatment of ambiguous OHLC bars, and final sample liquidation are explicit.
  The current New York market date is excluded. Selected sample dates include the indicator warmup;
  result dates start after warmup. Buy-and-hold uses matching test dates and costs with fractional shares.
  Drawdown is end-of-day mark-to-market, not intraday drawdown. Results are in-sample; provider corporate-action
  adjustments are not independently verified. No automatic parameter optimization or claims of an edge.
- The 20% portfolio shock uses recorded entry costs and realized equity; it is not live valuation,
  a correlation estimate, or a maximum-loss guarantee. It assumes no stop execution or rebalancing.
- Journal observations count missing setup labels/targets, planned ratios below the current minimum,
  and net losses beyond 1.05R. These do not establish emotional behavior or historical rule violations.
  Incomplete outcome records are excluded and counted. Nothing modifies existing trades.

Validation: `cd apps/web && npm test && npm run build`. Domain tests cover signal timing, future-data
independence, ambiguous candles, gap losses, cost/cash limits, weekly boundaries, stress netting and journal selection.

## Violet portfolio shell and analysis map

The primary navigation now contains My portfolio, Market Watch and Stock Analysis. Existing
advanced tools remain reachable through More tools and their original routes. The shared dark
violet theme supports RTL, visible keyboard focus and reduced motion.

Stock Analysis presents a company-centered navigation map. Growth, valuation and financial health
open separate views of the provider's financial records; technical, business and on-demand AI research
reuse the existing tools. Missing metrics remain unavailable rather than becoming scores. Provider
snapshot timestamps and stale-data warnings remain visible. No broker actions or schema changes.

Browser-local demo mode offers an explicitly fictional GOOGL design fixture. It is never substituted
for provider data in a connected account, persisted in the market cache, or sent to the AI service.
The live market-data and authenticated AI paths require the existing account/provider configuration.

## Company research without price coverage

The analysis screen keeps company research available when quotes or history fail. An explicit authenticated request researches the business and news using the existing Anthropic account; demo mode never submits demo values to AI. The separate company report excludes portfolio balances and risk settings. Facts and news must cite HTTPS URLs returned by the model web search; assessments and missing information are shown separately. Source matching is a provenance check, not independent verification of every claim.

`market-data` falls back to public SEC company facts for exact ticker matches when FMP company identity or annual income data is missing. It retains reporting periods, original currencies, filing dates and accession links. It does not create prices, technical indicators, ratios or trade levels from filings. Companies outside SEC coverage can still use business research when public sources exist; complete coverage is not guaranteed. Existing FMP coverage and subscription limits still apply to prices.

Deploy the entire `supabase/functions/market-data` directory (runtime entrypoint plus `sec.ts`, `snapshot.ts`, `research.ts`) with JWT verification enabled. Existing `FMP_API_KEY` and `ANTHROPIC_API_KEY` secrets remain server-side. Optional `SEC_USER_AGENT` can supply a declared application/contact identity; the default identifies TradePilot and its public repository. SEC requests are queued per function isolate and cached in bounded memory; cold starts and parallel isolates do not share a global rate limit. No schema migration is needed.

Validation: 90 unit tests and the production build pass, including annual restatements, currency conflicts, provider failures, exact share classes, blank numeric data and unverified citations. The no-price UI path was inspected in the browser. Authenticated live AI research has not been exercised in this review.

## Portfolio allocation overview

The home screen lists open long holdings and lets the owner classify each as long term, short term or unclassified. Apply the portfolio_horizon migration before using classification; existing records remain unclassified and the existing owner-scoped RLS policies still apply. The 75/25 targets are comparison labels, not automatic allocations or trade instructions.

All allocation weights use recent quote values only when every open long holding has a positive finite quote retrieved within 15 minutes. Otherwise all weights use entry costs, clearly labelled. Cash is separate from invested-holding percentages. Quotes can be delayed; retrieval timestamps are not exchange timestamps. Missing quotes suppress aggregate unrealized gains and estimated total value. Open short sales suppress estimated cash and total value and remain under advanced trading tools.

Estimated cash equals recorded starting capital plus net closed-trade gains minus open long entry costs and recorded open fees. Estimated value adds open long quoted values. This assumes no further deposits, withdrawals or missing trades. Recorded starting capital is not described as a deposit ledger. There is no return calculation adjusted for external cash flows.

Validation: 97 tests and production build pass, including fee reconciliation, partial prices, quote expiry, unclassified allocations, planned/closed trade exclusion and open-short handling.

## Today's trading plan

**Today's trading plan** (`/plan`, second link in the menu) checks the course's day-trading rules against the next NYSE
session: SC Swing, Day after, Bollinger (options 1 and 2), Gap, SCR, SCM, Reversal, Spring and the two IPO setups. Each row
shows the rule's order (type, entry, stop, target, time in force), the share count at your risk unit, every rule check
with its lesson citation (`lesson@mm:ss`) and the assumptions marked **A**. Rows are grouped into Act now, Before the
open, At the open, Live, Closed today and Near misses. "Plan trade" hands the levels and the direction to the trade
planner; the daily limit of two trades from the lessons blocks further plans.

- **Built in the browser until the day plan is deployed** (below). Without `day_plan` rows, the page builds the plan from the evening `daily_scan`
  and the `opening_bars` (through the 09:55 ET bar) that the IBKR worker already writes to `market_signals`, and says so in
  a banner. Statuses on that path are as of 10:00 ET at most. The same engine (`planEngine.ts`) is synced to
  `supabase/functions/_shared/scan` for the server.
- **Data delay.** IBKR API market data on the paper account is about 15 minutes delayed, and the page always shows
  "as of" in New York and Israel time. Real-time data needs an IBKR real-time API market-data subscription on the live
  account, shared with the paper account (Settings → Paper Trading Account in the IBKR portal).
- **Calendar.** `marketClock.ts` holds the NYSE holidays and 13:00 early closes for 2026–2027 and converts times with
  the US and Israeli daylight-saving rules (09:30 NY is 15:30 or 16:30 in Israel). Other years fall back to weekdays
  with a warning. `npm run sync:shared` also writes the calendar to `worker/ibkr/nyse_calendar.json` (Node 22.18+).
- **Settings** are stored in `account_settings.prefs.plan`; no migration is needed for this page.
- Demo mode shows a fictional day with made-up `DEMO*` symbols and prices.

### Deploy the day plan (live tracking and Telegram)

The `day-plan` Edge Function runs the same engine on the worker's 5-minute `session_bars`, stores one `day_plan` row
per symbol and day (the page then reads those instead of building the plan in the browser) and sends the Telegram
alerts: the evening plan, setups, level updates (at most 3 per plan), the daily-limit notice and an end-of-day summary
labelled "not your fills". Each message says it is a rule check from the course lessons, not a recommendation.
It reads and writes Supabase only and calls only the fixed Telegram `sendMessage` URL; nothing places orders.

1. **Migration.** SQL Editor → run `supabase/migrations/20261202020000_day_plan.sql` (idempotent): the `session_bars`
   and `day_plan` kinds, `market_signals.updated_at` with its index, and the `plan_alerts` table (RLS on, no
   policies: service role only). Run it **before** deploying `ingest`: the new `ingest` writes `updated_at`.
2. **Functions.** Deploy `ingest` (accepts `session_bars`, never `day_plan`; stamps `updated_at`; keeps session_bars
   5 days, heartbeat and snapshots 3, daily_scan / opening_bars / orb 10, day_plan 30), `scan-alert` (unchanged
   behaviour, now sends through `_shared/telegram.ts`) and `day-plan` (`supabase/functions/day-plan/index.ts`, which
   imports `run.ts`, `_shared/telegram.ts` and `_shared/scan/*`; run `npm run sync:shared` in apps/web first).
   Secrets (names only): `INGEST_SECRET` (all three), `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (scan-alert,
   day-plan), optional `APP_URL` (link in messages); `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided.
3. **Worker.** Set `DAY_PLAN=1` in `worker/ibkr/.env` and restart it. Check with `python worker.py --day-plan-test`
   (a Telegram test message through `day-plan`).

Modes (`POST` with `x-ingest-secret`; errors are `{error}` with 400, 401, 405, 500 or 502):

| Mode | Reply |
|---|---|
| `preopen` | `{ok, scanDay, nextDay, plans, symbols:[{s, every}], keep, sent}` (empty, `nextDay: null`, when the scan day is not a session) |
| `live` | `{ok, asOf, evaluated, upserted, watch:[{s, every, score}], events:[{key, event}], sent}` (`sent` = messages) |
| `eod` | `{ok, closed, sent}` |
| `test` | `{ok, sent}` |

`send: false` evaluates and writes rows without sending or recording alerts. Only changed `day_plan` rows are written,
and a rerun sends nothing new: alerts are inserted into `plan_alerts` first and a message goes out only for rows that
were new; a failed send deletes that run's rows so the next run retries.

Assumptions (**A**):
- At most 30 Telegram messages a day; once reached, the run's remaining messages are dropped and their alerts stay
  recorded. A burst of events goes in one line per event so 40 fit one message; more are split under 4,000 characters.
- Share counts appear only with a dollar risk unit (`riskUnit: 'usd'`), and only when exactly one `account_settings`
  row exists; otherwise the message shows R and asks for a $ risk unit. Trades today are that user's.
- Events more than 10 minutes behind the data clock go in one catch-up section. Status alerts (triggered, stopped,
  target, end of day, expired) are sent only with `statusAlerts` on, for plans whose setup was sent.
- A symbol evaluated without any plan keeps its stored row; carried multi-day plans come from the day's own stored row,
  else from the latest earlier day's rows; earlier setup alerts are looked up 20 days back.
- `preopen` is empty when the scan's day is not a session (e.g. 2026-12-25) or its next session has passed.

## Long-term plan

**Long-term plan** (`/long-term`, also linked from the Research Desk's portfolio builder) applies the course's
long-term rules. Tabs: Plan (index ETFs, ten stock slots, conviction and small-cap weights, sector cap, cash left by the
caps), Shortlist (companies that pass the rule gates), Stock (lesson-order checklist and the fair-value calculator:
EPS × (1 + growth)^5 × exit P/E, discounted at WACC, with a 40% margin rule), Top 10 (the yearly QQQ Top 10 review on the
first session of the year), Tracking (your lots against QQQ and SPY) and Rules (criteria version 1 with a citation
or an **A** for every value).

- **Migration:** run `supabase/migrations/20261202000000_long_term.sql`. Until it is applied the page says which file to
  run. The shared `lt_*` tables are read-only for signed-in users; your calculator inputs and criteria are owner-scoped
  by RLS. The tables fill once the long-term data jobs run; until then the page shows a building state and uses the
  existing market-data snapshot for EPS and quotes for prices.
- Demo mode uses eight fictional companies and stores calculator inputs in this browser only.

Validation: `cd apps/web && npm test` (40 files, 369 tests), `npx tsc --noEmit -p tsconfig.json` and `npm run build` pass.
`sharedSync.test.ts` fails while `_shared/scan` or `worker/ibkr/nyse_calendar.json` is stale; the synced copies also
type-check without DOM types. Both pages were checked in demo mode at 375 px in Hebrew. The live paths (worker rows in
`market_signals`, the `lt_*` tables) were not exercised.

**Not a recommendation.** Both pages are rule checks from the course lessons. They do not pick, rank or recommend stocks,
give personal advice or place orders; every status describes what the rule's order would have done, not your fills. Each
page shows that disclaimer.
