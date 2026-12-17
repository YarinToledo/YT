// Supabase Edge Function: watchdog (audit reliability finding 1). Called by pg_cron every 5 minutes
// (public.worker_watchdog_invoke, migration 20261204000000_worker_watchdog.sql) with x-cron-secret = LT_CRON_SECRET.
// It reads the newest heartbeat the IBKR worker wrote to market_signals and the stored state (worker_watchdog), and sends
// ONE Telegram message when the worker goes silent or TWS disconnects, and ONE when it is back. The worker cannot report
// its own outage (no network, Mac asleep, process down), so this check runs on Supabase.
// I/O only: the logic is in logic.ts. Outbound calls: PostgREST on SUPABASE_URL with the service role, and the fixed
// Telegram sendMessage URL. It never trades.
// Once a session has closed it also stores that session's minutes without data in worker_data_gaps (gaps.ts).
// Each message sent is copied to app_alerts for JARVIS (_shared/appAlerts.ts; a failed copy never stops the run).
// Secrets: LT_CRON_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided.
import { sendTelegram } from '../_shared/telegram.ts'
import { recordAlert, toAppAlert, type AppAlertKind } from '../_shared/appAlerts.ts'
import { authorize, decide, parseBeat, parseState, scanDecision } from './logic.ts'
import { recordGaps } from './gaps.ts'

/** Telegram must finish within this (A: the Edge Function wall-clock limit is about 150 s). */
const SEND_BUDGET_MS = 60_000

const env = (k: string) => Deno.env.get(k)
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

async function db(path: string, init: { method?: string; prefer?: string; body?: unknown } = {}): Promise<Response> {
  const url = env('SUPABASE_URL')!, key = env('SUPABASE_SERVICE_ROLE_KEY')!
  const r = await fetch(`${url.replace(/\/$/, '')}/rest/v1/${path}`, {
    method: init.method ?? 'GET',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(init.prefer ? { Prefer: init.prefer } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  if (!r.ok) {
    const text = (await r.text().catch(() => '')).slice(0, 200).split(key).join('<key>')
    throw new Error(`DB ${r.status} on ${path.split('?')[0]}: ${text}`)
  }
  return r
}

/** The copy of a sent message for JARVIS; never throws. */
const record = (kind: AppAlertKind, text: string) =>
  recordAlert(toAppAlert(kind, text), { url: env('SUPABASE_URL'), serviceKey: env('SUPABASE_SERVICE_ROLE_KEY') })

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)
  const auth = authorize(req.headers.get('x-cron-secret'), env('LT_CRON_SECRET'))
  if (!auth.ok) return json({ error: auth.error }, auth.status)
  if (!env('SUPABASE_URL') || !env('SUPABASE_SERVICE_ROLE_KEY')) return json({ error: 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set' }, 500)

  const now = Date.now()
  try {
    const [beats, states, scans] = await Promise.all([
      db('market_signals?kind=eq.heartbeat&select=payload,created_at&order=created_at.desc&limit=1').then(r => r.json()),
      db('worker_watchdog?id=eq.worker&select=status,since,last_sent,last_beat_at,scan_alerted_day&limit=1').then(r => r.json()),
      db('market_signals?kind=eq.daily_scan&select=trading_day&order=trading_day.desc&limit=1').then(r => r.json()),
    ])
    const row = Array.isArray(beats) && beats.length ? beats[0] : null
    const beat = row ? parseBeat(row.payload, row.created_at) : null
    const prev = parseState(Array.isArray(states) ? states[0] : null)
    const d = decide(beat, prev, now)
    const stateRow = Array.isArray(states) ? states[0] : null
    const alertedDay: string | null = typeof stateRow?.scan_alerted_day === 'string' ? stateRow.scan_alerted_day : null
    const latestScan: string | null = Array.isArray(scans) && typeof scans[0]?.trading_day === 'string' ? scans[0].trading_day : null
    const scan = scanDecision(now, latestScan, alertedDay)
    let scanAlerted = alertedDay
    if (scan.day && scan.text) {
      // A failed send leaves scan_alerted_day as it was, so the next run (5 minutes) tries again.
      try {
        await sendTelegram(scan.text, { token: env('TELEGRAM_BOT_TOKEN'), chatId: env('TELEGRAM_CHAT_ID') }, { deadline: now + SEND_BUDGET_MS })
        scanAlerted = scan.day
        await record('scan_late', scan.text)
      } catch { /* retried next run */ }
    }

    if (d.send && d.text) {
      try {
        await sendTelegram(d.text, { token: env('TELEGRAM_BOT_TOKEN'), chatId: env('TELEGRAM_CHAT_ID') }, { deadline: now + SEND_BUDGET_MS })
      } catch (e) {
        // State is not stored, so the next run (5 minutes) tries the same message again.
        return json({ error: String((e as Error)?.message ?? e).slice(0, 300), status: d.check.status }, 502)
      }
      await record('watchdog', d.text)
    }
    await db('worker_watchdog?on_conflict=id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: [{ id: 'worker', status: d.next.status, since: d.next.since, last_sent: d.next.lastSent, last_beat_at: d.next.lastBeatAt,
        scan_alerted_day: scanAlerted, checked_at: new Date(now).toISOString() }],
    })
    // Minutes without data of each closed session (worker_data_gaps), after the alerts: it never fails the run.
    const gaps = await recordGaps(now, {
      haveDays: cutoff => db(`worker_data_gaps?trading_day=gte.${cutoff}&select=trading_day`).then(r => r.json())
        .then((rows: { trading_day: string }[]) => rows.map(r => r.trading_day)),
      beats: day => db(`market_signals?kind=eq.heartbeat&trading_day=eq.${day}&select=payload,created_at&order=created_at.asc,id.asc&limit=5000`).then(r => r.json()),
      insert: row => db('worker_data_gaps?on_conflict=trading_day', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [row] }).then(() => undefined),
    })
    return json({ ok: true, status: d.check.status, window: d.check.window.kind, ageMin: d.check.ageMin, sent: d.send,
      scan: { latest: latestScan, due: scan.day, alerted: scanAlerted }, gaps })
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e).slice(0, 300) }, 502)
  }
})
