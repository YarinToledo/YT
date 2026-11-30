// Supabase Edge Function: scan-alert
// Called by the IBKR worker (same x-ingest-secret as `ingest`) after it pushes data:
//   { mode: 'close' }  after the after-close daily scan → Telegram: setups for the next session that meet every rule
//   { mode: 'open' }   after the first 30 minutes of the session → levels from the first 30-minute candle
//   { mode: 'test' }   a test message, to check the Telegram setup
// The rules are the app's own scanner code (synced into _shared/scan). Read-only: it sends messages, never orders.
// Secrets: INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional APP_URL. SUPABASE_* are provided by Supabase.
import { closeAlert, openAlert, type RawBar, type SymbolBars } from '../_shared/scan/alerts.ts'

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

const latestDay = async (kind: string, before?: string) =>
  (await db(`select=trading_day&kind=eq.${kind}${before ? `&trading_day=lt.${before}` : ''}&order=trading_day.desc&limit=1`))[0]?.trading_day ?? null

const symbolBars = (rows: Row[]): SymbolBars[] =>
  rows.filter(r => r.symbol && Array.isArray(r.payload?.bars)).map(r => ({ symbol: r.symbol!, bars: r.payload.bars as RawBar[] }))

async function send(text: string) {
  const token = Deno.env.get('TELEGRAM_BOT_TOKEN'), chat = Deno.env.get('TELEGRAM_CHAT_ID')
  if (!token || !chat) throw new Error('TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID secret is not set in Supabase')
  // Telegram caps a message at 4096 characters: cut at a line break.
  const body = text.length > 4000 ? text.slice(0, text.lastIndexOf('\n', 3900)) + '\n…' : text
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: body, parse_mode: 'HTML', disable_web_page_preview: true }),
  })
  if (!r.ok) throw new Error(`Telegram ${r.status}: ${(await r.text()).slice(0, 200)}`)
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
      await send('✅ <b>TradePilot</b>: חיבור הטלגרם עובד. התראות הסורק יגיעו לכאן.')
      return json({ ok: true, sent: true })
    }
    if (mode === 'close') {
      const day = await latestDay('daily_scan')
      if (!day) return json({ ok: true, sent: false, reason: 'no daily scan' })
      const rows = symbolBars(await db(`select=symbol,trading_day,payload&kind=eq.daily_scan&trading_day=eq.${day}&limit=200`))
      await send(closeAlert(day, rows, appUrl))
      return json({ ok: true, sent: true, day, symbols: rows.length })
    }
    if (mode === 'open') {
      const openDay = await latestDay('opening_bars')
      if (!openDay) return json({ ok: true, sent: false, reason: 'no opening bars' })
      const scanDay = await latestDay('daily_scan', openDay)
      if (!scanDay) return json({ ok: true, sent: false, reason: 'no earlier daily scan' })
      const rows = symbolBars(await db(`select=symbol,trading_day,payload&kind=eq.daily_scan&trading_day=eq.${scanDay}&limit=200`))
      const opening = new Map(symbolBars(await db(`select=symbol,trading_day,payload&kind=eq.opening_bars&trading_day=eq.${openDay}&limit=200`)).map(r => [r.symbol, r.bars]))
      const text = openAlert(scanDay, rows, opening, openDay, appUrl)
      if (text) await send(text)
      return json({ ok: true, sent: !!text, scanDay, openDay })
    }
    return json({ error: "mode must be 'close', 'open' or 'test'" }, 400)
  } catch (e) {
    return json({ error: (e as Error).message }, 502)
  }
})
