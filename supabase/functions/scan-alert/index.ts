// Supabase Edge Function: scan-alert
// Called by the IBKR worker (same x-ingest-secret as `ingest`) after it pushes data:
//   { mode: 'close' }  after the after-close daily scan → Telegram: setups for the next session that meet every rule
//   { mode: 'open' }   after the first 30 minutes of the session → levels from the first 30-minute candle
//   { mode: 'test' }   a test message, to check the Telegram setup
// The rules are the app's own scanner code (synced into _shared/scan). Read-only: it sends messages, never orders.
// Each message sent is copied to app_alerts for JARVIS (_shared/appAlerts.ts; a failed copy never stops the send).
// Secrets: INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional APP_URL. SUPABASE_* are provided by Supabase.
import { closeAlert, openAlert, type RawBar, type SymbolBars } from '../_shared/scan/alerts.ts'
import { sendTelegram } from '../_shared/telegram.ts'
import { recordAlert, toAppAlert, type AppAlertKind } from '../_shared/appAlerts.ts'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

type Row = { symbol: string | null; trading_day: string; payload: { bars?: unknown } }

async function db(path: string): Promise<Row[]> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/market_signals?${path}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } })
  if (!r.ok) throw new Error(`DB ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return await r.json()
}

/** Every row of a query, page by page in a fixed order (no silent cap: a scan of any size is read whole). */
const PAGE = 500, MAX_PAGES = 20
async function dbAll(path: string): Promise<Row[]> {
  const out: Row[] = []
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = await db(`${path}&order=symbol.asc&limit=${PAGE}&offset=${page * PAGE}`)
    out.push(...rows)
    if (rows.length < PAGE) return out
  }
  throw new Error(`more than ${PAGE * MAX_PAGES} rows for ${path}`)
}

const latestDay = async (kind: string, before?: string) =>
  (await db(`select=trading_day&kind=eq.${kind}${before ? `&trading_day=lt.${before}` : ''}&order=trading_day.desc&limit=1`))[0]?.trading_day ?? null

const symbolBars = (rows: Row[]): SymbolBars[] =>
  rows.filter(r => r.symbol && Array.isArray(r.payload?.bars)).map(r => ({ symbol: r.symbol!, bars: r.payload.bars as RawBar[] }))

/** Telegram, then the copy for JARVIS (only after a successful send, so a retried send is not stored twice). */
async function send(text: string, kind: AppAlertKind, url: string | null = null) {
  await sendTelegram(text, { token: Deno.env.get('TELEGRAM_BOT_TOKEN'), chatId: Deno.env.get('TELEGRAM_CHAT_ID') })
  await recordAlert(toAppAlert(kind, text, url), { url: Deno.env.get('SUPABASE_URL'), serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') })
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const secret = Deno.env.get('INGEST_SECRET')
  if (!secret || secret.length < 24) return json({ error: 'INGEST_SECRET is not set (min 24 chars)' }, 500)
  if (!safeEqual(req.headers.get('x-ingest-secret') ?? '', secret)) return json({ error: 'Unauthorized' }, 401)
  const mode = (await req.json().catch(() => null))?.mode
  const appUrl = (Deno.env.get('APP_URL') ?? 'https://yt-esuv.vercel.app').replace(/\/$/, '')

  try {
    if (mode === 'test') {
      await send('✅ <b>TOLEDO TRADING TEAM</b>: חיבור הטלגרם עובד. התראות הסורק יגיעו לכאן.', 'test')
      return json({ ok: true, sent: true })
    }
    if (mode === 'close') {
      const day = await latestDay('daily_scan')
      if (!day) return json({ ok: true, sent: false, reason: 'no daily scan' })
      const rows = symbolBars(await dbAll(`select=symbol,trading_day,payload&kind=eq.daily_scan&trading_day=eq.${day}`))
      // Nothing meets every rule: no message (an empty "0 results" text every evening was noise).
      const text = closeAlert(day, rows, appUrl)
      if (text) await send(text, 'scan_close', appUrl)
      return json({ ok: true, sent: !!text, day, symbols: rows.length })
    }
    if (mode === 'open') {
      const openDay = await latestDay('opening_bars')
      if (!openDay) return json({ ok: true, sent: false, reason: 'no opening bars' })
      const scanDay = await latestDay('daily_scan', openDay)
      if (!scanDay) return json({ ok: true, sent: false, reason: 'no earlier daily scan' })
      const rows = symbolBars(await dbAll(`select=symbol,trading_day,payload&kind=eq.daily_scan&trading_day=eq.${scanDay}`))
      const opening = new Map(symbolBars(await dbAll(`select=symbol,trading_day,payload&kind=eq.opening_bars&trading_day=eq.${openDay}`)).map(r => [r.symbol, r.bars]))
      const text = openAlert(scanDay, rows, opening, openDay, appUrl)
      if (text) await send(text, 'scan_open', appUrl)
      return json({ ok: true, sent: !!text, scanDay, openDay })
    }
    return json({ error: "mode must be 'close', 'open' or 'test'" }, 400)
  } catch (e) {
    return json({ error: (e as Error).message }, 502)
  }
})
