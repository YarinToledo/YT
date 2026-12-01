// Supabase Edge Function: day-plan ("Today's trading plan", day-plan spec §2)
// Called by the IBKR worker with the same x-ingest-secret as `ingest`:
//   { mode: 'preopen' }                 after the after-close scan → next session's plan rows, evening message
//   { mode: 'live', symbols: [...] }    after each batch of session_bars → plan rows, setup/update/limit alerts
//   { mode: 'eod', symbols: [...] }     after the final sweep → final rows, end-of-day summary, pruning
//   { mode: 'test' }                    a Telegram test message
// `send: false` evaluates (and writes rows) without sending or recording alerts.
// I/O only: the logic is in run.ts and the app's synced engine (_shared/scan). Outbound calls: PostgREST on
// SUPABASE_URL with the service role, and the fixed Telegram sendMessage URL. It never places or changes orders.
// Every plan and message is a rule check from the course lessons, not a recommendation.
// Secrets: INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional APP_URL. SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Needs the migration 20261202020000_day_plan.sql.
import { nextSessionDay, sessionInfo, etDay } from '../_shared/scan/marketClock.ts'
import { TEST_MESSAGE } from '../_shared/scan/planAlerts.ts'
import { sendTelegram } from '../_shared/telegram.ts'
import {
  contextFrom, DAILY_MESSAGE_CAP, daysBefore, etMidnightIso, eventMessages, KEEP_DAYS, messagesSentOn, parseRequest, runLive, runPreopen,
  SENT_LOOKBACK_DAYS, type AlertRow, type RunResult, type SettingsRow, type SignalRow, type StoredAlert, type TradeRow,
} from './run.ts'

const MAX_BODY = 20_000

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** Constant-time string comparison (as in ingest). */
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

// ------------------------------------------------------------------------------------------------ PostgREST

function db(path: string, init: { method?: string; prefer?: string; body?: unknown } = {}): Promise<Response> {
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const headers: Record<string, string> = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  if (init.prefer) headers.Prefer = init.prefer
  return fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, {
    method: init.method ?? 'GET', headers, body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

async function check(r: Response): Promise<Response> {
  if (!r.ok) throw new Error(`DB ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r
}

const select = async <T>(path: string): Promise<T[]> => (await (await check(await db(path))).json()) as T[]
const q = (v: string) => encodeURIComponent(v)
const inList = (xs: readonly string[]) => q(`(${xs.map(x => `"${x}"`).join(',')})`)

const SIGNAL = 'select=symbol,trading_day,payload'

async function latestDay(kind: string, op: 'lt' | 'lte', day: string): Promise<string | null> {
  const rows = await select<{ trading_day: string }>(`market_signals?select=trading_day&kind=eq.${kind}&trading_day=${op}.${day}&order=trading_day.desc&limit=1`)
  return rows[0]?.trading_day ?? null
}

const dayRows = (kind: string, day: string, extra = '', limit = 1000) =>
  select<SignalRow>(`market_signals?${SIGNAL}&kind=eq.${kind}&trading_day=eq.${day}${extra}&limit=${limit}`)

/** The latest day_plan day before `day` and its rows (the open multi-day plans to carry). */
async function earlier(day: string): Promise<{ earlierDay: string | null; earlierStored: SignalRow[] }> {
  const earlierDay = await latestDay('day_plan', 'lt', day)
  return { earlierDay, earlierStored: earlierDay ? await dayRows('day_plan', earlierDay) : [] }
}

const loadSent = (today: string) =>
  select<StoredAlert>(`plan_alerts?select=plan_key,event,trading_day&trading_day=gte.${daysBefore(today, SENT_LOOKBACK_DAYS)}&limit=10000`)

async function upsertPlans(rows: RunResult['upserts']): Promise<void> {
  const at = new Date().toISOString()   // the column default applies on insert only
  for (let i = 0; i < rows.length; i += 50) {
    const part = rows.slice(i, i + 50).map(r => ({ ...r, updated_at: at }))
    await check(await db('market_signals?on_conflict=kind,trading_day,symbol', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: part }))
  }
}

/** Insert alert rows; the ones that come back are new (spec §2 Dedupe step 1). */
async function insertAlerts(rows: AlertRow[]): Promise<AlertRow[]> {
  if (!rows.length) return []
  const r = await check(await db('plan_alerts?on_conflict=plan_key,event', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body: rows }))
  return (await r.json()) as AlertRow[]
}

/** Remove a run's alert rows after a failed send, so the next run retries them (Dedupe step 4). Errors are ignored. */
async function deleteAlerts(rows: AlertRow[]): Promise<void> {
  await Promise.all(rows.map(a => db(`plan_alerts?plan_key=eq.${q(a.plan_key)}&event=eq.${q(a.event)}`, { method: 'DELETE' }).catch(() => null)))
}

// ------------------------------------------------------------------------------------------------ loading

async function load(mode: 'preopen' | 'live' | 'eod', symbols: string[] | null, now: number, appUrl: string | null): Promise<{ res: RunResult; sent: StoredAlert[] }> {
  const today = etDay(now)
  const [settings, sent] = await Promise.all([select<SettingsRow>('account_settings?select=user_id,prefs&limit=2'), loadSent(today)])
  const ctx = contextFrom(settings, appUrl)
  if (mode === 'preopen') {
    const scanDay = await latestDay('daily_scan', 'lte', today)
    const ok = scanDay != null && sessionInfo(scanDay).open
    const nextDay = ok ? nextSessionDay(scanDay!) : null
    const [scan, nextStored, prev] = ok && nextDay! >= today
      ? await Promise.all([dayRows('daily_scan', scanDay!, '', 300), dayRows('day_plan', nextDay!), earlier(nextDay!)])
      : [[], [], { earlierDay: null, earlierStored: [] }]
    return { res: runPreopen({ now, scanDay, scan, nextStored, ...prev, sent, ctx }), sent }
  }
  if (!sessionInfo(today).open) {
    return { res: runLive({ mode, now, bars: [], symbols, todayStored: [], earlierStored: [], earlierDay: null, sent, trades: [], ctx }), sent }
  }
  const want = symbols ? [...new Set([...symbols, 'SPY'])] : null
  const tradePath = `trades?select=symbol,direction,status,opened_at,investment_horizon&status=in.(OPEN,CLOSED)&opened_at=gte.${q(etMidnightIso(today))}`
    + (ctx.userId ? `&user_id=eq.${q(ctx.userId)}` : '') + '&limit=500'
  const [bars, todayStored, prev, trades] = await Promise.all([
    dayRows('session_bars', today, want ? `&symbol=in.${inList(want)}` : '', want ? want.length : 100),
    dayRows('day_plan', today),
    earlier(today),
    select<TradeRow>(tradePath),
  ])
  return { res: runLive({ mode, now, bars, symbols, todayStored, ...prev, sent, trades, ctx }), sent }
}

// ------------------------------------------------------------------------------------------------ handler

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const secret = Deno.env.get('INGEST_SECRET')
  if (!secret || secret.length < 24) return json({ error: 'INGEST_SECRET is not set (min 24 chars)' }, 500)
  if (!safeEqual(req.headers.get('x-ingest-secret') ?? '', secret)) return json({ error: 'Unauthorized' }, 401)
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return json({ error: 'Body too large' }, 400)
  const text = await req.text().catch(() => '')
  if (text.length > MAX_BODY) return json({ error: 'Body too large' }, 400)
  let body: unknown = null
  try { body = JSON.parse(text) } catch { /* invalid JSON */ }
  const parsed = parseRequest(body)
  if (!parsed.ok) return json({ error: parsed.error }, 400)
  const { mode, symbols, send } = parsed.req
  const telegram = { token: Deno.env.get('TELEGRAM_BOT_TOKEN'), chatId: Deno.env.get('TELEGRAM_CHAT_ID') }
  const appUrl = (Deno.env.get('APP_URL') ?? 'https://yt-esuv.vercel.app').replace(/\/$/, '')

  try {
    if (mode === 'test') {
      if (send) await sendTelegram(TEST_MESSAGE, telegram)
      return json({ ok: true, sent: send })
    }
    const now = Date.now()
    const { res, sent } = await load(mode, symbols, now, appUrl)
    await upsertPlans(res.upserts)

    let messagesSent = 0
    let fixedSent = false
    let kept = res.events
    let capped = false
    if (send && res.day) {
      const left = DAILY_MESSAGE_CAP - messagesSentOn(sent, res.day)
      if (left <= 0) {
        capped = true
      } else {
        const fresh = await insertAlerts([...res.extraAlerts, ...res.events.map(e => ({ plan_key: e.key, event: e.event, trading_day: res.day! }))])
        const isNew = new Set(fresh.map(a => `${a.plan_key}\u0000${a.event}`))
        kept = res.events.filter(e => isNew.has(`${e.key}\u0000${e.event}`))
        const head = res.extraAlerts[0]
        const fixed = head && isNew.has(`${head.plan_key}\u0000${head.event}`) ? res.fixedMessages : []
        // A: once the daily cap is reached the rest of this run's messages are dropped (their events stay recorded)
        const messages = [...fixed, ...eventMessages(kept, res.day, res.msg)].slice(0, left)
        try {
          for (const m of messages) {
            await sendTelegram(m, telegram)
            messagesSent++
            await insertAlerts([{ plan_key: `msg:${new Date().toISOString()}:${messagesSent}`, event: 'msg', trading_day: res.day }]).catch(() => [])
          }
          fixedSent = fixed.length > 0 && messagesSent >= fixed.length
        } catch (e) {
          await deleteAlerts(fresh)
          throw e
        }
      }
    }

    if (mode === 'eod' && res.day) {
      // Retention (spec §2): day_plan and plan_alerts rows older than KEEP_DAYS. Errors are ignored.
      const cutoff = daysBefore(res.day, KEEP_DAYS)
      await Promise.all([
        db(`plan_alerts?trading_day=lt.${cutoff}`, { method: 'DELETE' }).catch(() => null),
        db(`market_signals?kind=eq.day_plan&trading_day=lt.${cutoff}`, { method: 'DELETE' }).catch(() => null),
      ])
    }

    const events = kept.map(e => ({ key: e.key, event: e.event }))
    if (mode === 'live') return json({ ...res.reply, events, sent: messagesSent, ...(capped ? { capped } : {}) })
    if (mode === 'eod') return json({ ...res.reply, sent: fixedSent, ...(capped ? { capped } : {}) })
    return json({ ...res.reply, sent: fixedSent, ...(capped ? { capped } : {}) })
  } catch (e) {
    return json({ error: (e as Error).message }, 502)
  }
})
