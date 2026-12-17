// Supabase Edge Function: long-term (lt spec §1, §2.4). Collects the long-term planner's market data from fixed URLs
// (sources.ts) and runs the weekly digest. Modes, callers and responses are in spec §2.4:
//   universe (cron Sun, user) · facts (cron */2) · build (user) · refresh (user) · price_plan, prices (IBKR worker)
//   digest (cron Sat; also runs the owner's weekly saved scans) · setup_check (user) · filings (cron, new SEC filings of the
//   long-term holdings; filings.ts) · scan_run (user: one of their own saved scans; scans.ts)
// Auth: x-cron-secret = LT_CRON_SECRET, x-ingest-secret = INGEST_SECRET (both ≥ 24 chars, constant-time compare), or a
// signed-in user's JWT. Every mode writes its lt_jobs row; errors are {error, key?} and never carry a secret.
// I/O only: the logic is in jobs.ts and the app's synced modules (_shared/scan). Outbound calls: PostgREST with the
// service role, the fixed SEC/Wikipedia URLs (User-Agent from SEC_USER_AGENT; nothing is fetched without it) and the
// fixed Telegram endpoint. It never trades. Every output is a rule check from the course lessons, not a recommendation.
// Secrets: SEC_USER_AGENT, LT_CRON_SECRET, INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional LT_OWNER_USER_ID
// and APP_URL. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Needs the migrations 20261202000000_long_term.sql (tables, lt_claim_due) and, for the schedules, 20261203010000_long_term_cron.sql.
import { makeHandler } from './handler.ts'

Deno.serve(makeHandler({ env: k => Deno.env.get(k) }))
