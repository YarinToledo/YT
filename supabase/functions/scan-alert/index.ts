// Supabase Edge Function: scan-alert
// Called by the IBKR worker (same x-ingest-secret as `ingest`) after it pushes data:
//   { mode: 'close' }  after the after-close daily scan → Telegram: setups for the next session that meet every rule
//   { mode: 'open' }   after the first 30 minutes of the session → levels from the first 30-minute candle
//   { mode: 'test' }   a test message, to check the Telegram setup
// The rules are the app's own scanner code (synced into _shared/scan). Read-only: it sends messages, never orders.
// Each message sent is copied to app_alerts for JARVIS (_shared/appAlerts.ts; a failed copy never stops the send).
// Secrets: INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional APP_URL. SUPABASE_* are provided by Supabase.
import { sendTelegram } from '../_shared/telegram.ts'
import { recordAlert, toAppAlert, type AppAlertKind } from '../_shared/appAlerts.ts'
import { handleScanAlert, type SignalRow } from './run.ts'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function db(path: string): Promise<SignalRow[]> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/market_signals?${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  if (!r.ok) throw new Error(`DB ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return await r.json()
}

/** Every row of a query, page by page in a fixed order (no silent cap: a scan of any size is read whole). */
const PAGE = 500, MAX_PAGES = 20
async function dbAll(path: string): Promise<SignalRow[]> {
  const out: SignalRow[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await db(`${path}&order=symbol.asc&limit=${PAGE}&offset=${page * PAGE}`)
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
  throw new Error(`more than ${PAGE * MAX_PAGES} rows for ${path}`)
}

const latestDay = async (kind: string, before?: string) =>
  (await db(`select=trading_day&kind=eq.${kind}${before ? `&trading_day=lt.${before}` : ''}&order=trading_day.desc&limit=1`))[0]?.trading_day ?? null

/** Telegram, then the copy for JARVIS (only after a successful send, so a retried send is not stored twice). */
async function send(text: string, kind: AppAlertKind, url: string | null = null) {
  await sendTelegram(text, { token: Deno.env.get('TELEGRAM_BOT_TOKEN'), chatId: Deno.env.get('TELEGRAM_CHAT_ID') })
  await recordAlert(toAppAlert(kind, text, url), { url: Deno.env.get('SUPABASE_URL'), serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') })
}

Deno.serve(async (req: Request) => {
  const r = await handleScanAlert(
    { method: req.method, secretHeader: req.headers.get('x-ingest-secret'), body: () => req.json() },
    {
      secret: Deno.env.get('INGEST_SECRET'),
      appUrl: Deno.env.get('APP_URL'),
      latestDay,
      rows: (kind, day) => dbAll(`select=symbol,trading_day,payload&kind=eq.${kind}&trading_day=eq.${day}`),
      send,
    },
  )
  return json(r.body, r.status)
})
