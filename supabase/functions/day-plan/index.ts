// Supabase Edge Function: day-plan ("Today's trading plan", day-plan spec §2)
// Called by the IBKR worker with the same x-ingest-secret as `ingest`:
//   { mode: 'preopen' }                 after the after-close scan → next session's plan rows, evening message
//   { mode: 'live', symbols: [...] }    after each batch of session_bars → plan rows, setup/update/limit alerts
//   { mode: 'eod', symbols: [...] }     after the final sweep → final rows, end-of-day summary, pruning
//   { mode: 'test' }                    a Telegram test message
// `send: false` evaluates (and writes rows) without sending or recording alerts.
// I/O only: the logic is in run.ts and the app's synced engine (_shared/scan). Outbound calls: PostgREST on
// SUPABASE_URL with the service role, the fixed Telegram sendMessage URL and, with FMP_API_KEY set, the fixed FMP earnings
// calendar URL (once a day, cached in lt_reference 'earnings_cal'; earnings.ts). It never places or changes orders.
// Every plan and message is a rule check from the course lessons, not a recommendation.
// live also checks today's daily loss limit (loss.ts): Telegram at 75% and 100% of account_settings.daily_loss_limit_pct,
// and at 100% today's unfilled orders are blocked. It reads account_settings, closed trades and cash_flows of the single user.
// Secrets: INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional APP_URL and FMP_API_KEY (earnings notes). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. Needs the migration 20261202020000_day_plan.sql.
import { nextSessionDay, sessionInfo, etDay } from '../_shared/scan/marketClock.ts'
import { TEST_MESSAGE } from '../_shared/scan/planAlerts.ts'
import { sendTelegram } from '../_shared/telegram.ts'
import { recordAlert, toAppAlert, type AppAlertKind } from '../_shared/appAlerts.ts'
import { LOSS_FLOWS_LIMIT, LOSS_TRADES_LIMIT, lossPaths, lossState, sendLossAlert, type CashFlowRow, type ClosedTradeRow, type LossSettingsRow, type LossState } from './loss.ts'
import { cacheUsable, EARNINGS_KEY, earningsAlert, earningsMessage, fetchRange, FMP_EARNINGS, parseCached, parseFmpEarnings, unsentEarnRows, type Calendar } from './earnings.ts'
import { contentRangeTotal, dayPlanPagePath, loadAllPages, recordAndPrune } from './results.ts'
import {
  alertRowsAfterHead, contextFrom, daysBefore, etMidnightIso, eventMessages, freeMsgSlots, KEEP_DAYS, parseRequest, readHoldings, runLive, runPreopen, SCAN_READ_LIMIT,
  SENT_LOOKBACK_DAYS, splitUpserts, upsertBatches, type AlertRow, type RunResult, type SettingsRow, type SignalRow, type StoredAlert,
  type TradeRow,
} from './run.ts'

const MAX_BODY = 20_000
/** Sends stop this long after the request started (A: the Edge Function wall-clock limit is about 150 s; a run killed
 * there runs no cleanup, so its alert rows would stay for messages never sent). */
const SEND_BUDGET_MS = 90_000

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

/** Today's daily loss state for the single user (loss.ts). Any failed or capped read skips the check (null): the alert
 * is a convenience, it never stops the plan run. */
async function loadLoss(userId: string | null, day: string): Promise<LossState | null> {
  if (!userId) return null
  try {
    const p = lossPaths(userId)
    const [settings, trades, flows] = await Promise.all([select<LossSettingsRow>(p.settings), select<ClosedTradeRow>(p.trades), select<CashFlowRow>(p.flows)])
    if (settings.length !== 1) return null
    if (trades.length >= LOSS_TRADES_LIMIT || flows.length >= LOSS_FLOWS_LIMIT) {
      console.warn('day-plan: loss check skipped, a read hit its row limit')
      return null
    }
    return lossState({ settings: settings[0], trades, flows }, day)
  } catch (e) {
    console.error(`day-plan: loss check skipped: ${(e as Error).message}`)
    return null
  }
}

/** The earnings calendar for plans of `day`: the lt_reference cache when usable, else one FMP call whose result (or
 * failure) is cached. null without FMP_API_KEY or on any error: the plans then carry no earnings note. */
async function loadCalendar(day: string, today: string, now: number): Promise<Calendar | null> {
  const key = Deno.env.get('FMP_API_KEY')
  if (!key) return null
  try {
    const cached = parseCached((await select<{ data: unknown }>(`lt_reference?select=data&key=eq.${EARNINGS_KEY}`))[0]?.data)
    if (cacheUsable(cached, day, today, now)) return cached!.ok ? cached!.cal : null
    const { from, to } = fetchRange(day)
    let cal: Calendar | null = null
    try {
      const r = await fetch(`${FMP_EARNINGS}?from=${from}&to=${to}&apikey=${encodeURIComponent(key)}`, { redirect: 'error', signal: AbortSignal.timeout(10_000) })
      if (r.ok) {
        cal = parseFmpEarnings(await r.json().catch(() => null))
        if (!cal) console.error('day-plan: earnings calendar: not a list of rows (an FMP error or limit); retried in an hour')
      } else console.error(`day-plan: earnings calendar HTTP ${r.status}`)
    } catch (e) {
      console.error(`day-plan: earnings calendar: ${(e as Error).name}`)
    }
    const data = { from, to, fetched_at: now, ok: cal != null, cal: cal ?? {} }
    await check(await db('lt_reference?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [{ key: EARNINGS_KEY, as_of: today, data }] }))
    return cal
  } catch (e) {
    console.error(`day-plan: earnings skipped: ${(e as Error).message}`)
    return null
  }
}

const loadSent = (today: string) =>
  select<StoredAlert>(`plan_alerts?select=plan_key,event,trading_day&trading_day=gte.${daysBefore(today, SENT_LOOKBACK_DAYS)}&limit=10000`)

async function upsertPlans(rows: RunResult['upserts']): Promise<void> {
  // updated_at is set here (the column default applies on insert only), strictly later for each batch
  for (const part of upsertBatches(rows, Date.now)) {
    await check(await db('market_signals?on_conflict=kind,trading_day,symbol', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: part }))
  }
}

/** Insert alert rows; the ones that come back are new (spec §2 Dedupe step 1). */
async function insertAlerts(rows: AlertRow[]): Promise<AlertRow[]> {
  if (!rows.length) return []
  const r = await check(await db('plan_alerts?on_conflict=plan_key,event', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body: rows }))
  return (await r.json()) as AlertRow[]
}

/** Reserve message slots (the daily cap) before sending: the slot rows that come back are this run's. Slots a
 * concurrent run took first are skipped. */
async function reserveSlots(free: readonly string[], n: number, day: string): Promise<AlertRow[]> {
  const got: AlertRow[] = []
  let i = 0
  while (got.length < n && i < free.length) {
    const want = free.slice(i, i + (n - got.length))
    i += want.length
    got.push(...await insertAlerts(want.map(k => ({ plan_key: k, event: 'msg', trading_day: day }))))
  }
  return got
}

/** Remove a run's alert rows after a failed send, so the next run retries them (Dedupe step 4). Errors are ignored. */
async function deleteAlerts(rows: AlertRow[]): Promise<void> {
  await Promise.all(rows.map(a => db(`plan_alerts?plan_key=eq.${q(a.plan_key)}&event=eq.${q(a.event)}`, { method: 'DELETE' }).catch(() => null)))
}

// ------------------------------------------------------------------------------------------------ loading

/** The preopen scan rows. A read that returns exactly the limit may have lost rows (no order), so it is logged. */
async function scanRows(day: string): Promise<SignalRow[]> {
  const rows = await dayRows('daily_scan', day, '', SCAN_READ_LIMIT)
  if (rows.length >= SCAN_READ_LIMIT) console.warn(`day-plan: daily_scan ${day} read hit the ${SCAN_READ_LIMIT}-row limit; some rows may be missing`)
  return rows
}

async function load(mode: 'preopen' | 'live' | 'eod', symbols: string[] | null, now: number, appUrl: string | null): Promise<{ res: RunResult; sent: StoredAlert[] }> {
  const today = etDay(now)
  const [settings, sent] = await Promise.all([select<SettingsRow>('account_settings?select=user_id,prefs&limit=2'), loadSent(today)])
  const ctx = contextFrom(settings, appUrl)
  if (mode === 'preopen') {
    const scanDay = await latestDay('daily_scan', 'lte', today)
    const ok = scanDay != null && sessionInfo(scanDay).open
    const nextDay = ok ? nextSessionDay(scanDay!) : null
    const [scan, nextStored, prev, holdings, earnings] = ok && nextDay! >= today
      ? await Promise.all([scanRows(scanDay!), dayRows('day_plan', nextDay!), earlier(nextDay!), readHoldings(p => select<TradeRow>(p), ctx.userId), loadCalendar(nextDay!, today, now)])
      : [[], [], { earlierDay: null, earlierStored: [] }, null, null]
    return { res: runPreopen({ now, scanDay, scan, nextStored, ...prev, sent, ctx, holdings, earnings }), sent }
  }
  if (!sessionInfo(today).open) {
    return { res: runLive({ mode, now, bars: [], symbols, todayStored: [], earlierStored: [], earlierDay: null, sent, trades: [], ctx }), sent }
  }
  const want = symbols ? [...new Set([...symbols, 'SPY'])] : null
  const tradePath = `trades?select=symbol,direction,status,opened_at,investment_horizon&status=in.(OPEN,CLOSED)&opened_at=gte.${q(etMidnightIso(today))}`
    + (ctx.userId ? `&user_id=eq.${q(ctx.userId)}` : '') + '&limit=500'
  const [bars, todayStored, prev, trades, loss, earnings] = await Promise.all([
    dayRows('session_bars', today, want ? `&symbol=in.${inList(want)}` : '', want ? want.length : 100),
    dayRows('day_plan', today),
    earlier(today),
    select<TradeRow>(tradePath),
    mode === 'live' ? loadLoss(ctx.userId, today) : Promise.resolve(null),
    loadCalendar(today, today, now),
  ])
  return { res: runLive({ mode, now, bars, symbols, todayStored, ...prev, sent, trades, ctx, loss, earnings }), sent }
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
  // A message goes to Telegram, then (only once it is sent) a copy to app_alerts for JARVIS; the copy never throws.
  const sendAndRecord = async (kind: AppAlertKind, text: string, deadline: number) => {
    await sendTelegram(text, telegram, { deadline })
    await recordAlert(toAppAlert(kind, text, appUrl), { url: Deno.env.get('SUPABASE_URL'), serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') })
  }

  try {
    if (mode === 'test') {
      if (send) await sendTelegram(TEST_MESSAGE, telegram)
      return json({ ok: true, sent: send })
    }
    const now = Date.now()
    const deadline = now + SEND_BUDGET_MS
    const { res, sent } = await load(mode, symbols, now, appUrl)

    let messagesSent = 0
    let fixedSent = false
    // The daily loss alert first, outside the message cap (loss.ts sendLossAlert); a failed send is logged and retried
    // by the next run, and the plan run goes on.
    if (send && res.day && res.loss) {
      const r = await sendLossAlert(res.loss, { insert: insertAlerts, send: m => sendAndRecord('daily_loss', m, deadline), remove: deleteAlerts })
      messagesSent += r.sent
      if (r.error) console.error(`day-plan: loss alert not sent: ${r.error}`)
    }
    let kept = res.events
    let capped = false
    const free = send && res.day ? freeMsgSlots(sent, res.day) : []
    if (send && res.day && free.length === 0) capped = true
    if (!send || !res.day || capped) {
      // A: nothing is sent, so nothing waits for a send (a capped run drops its messages, send:false records none)
      await upsertPlans(res.upserts)
    } else {
      // Rows whose update event is not sent yet are stored only after the sends succeed (the update is found against
      // the stored entry, so the next run must still see the old one to retry it).
      const ups = splitUpserts(res.upserts, res.events)
      await upsertPlans(ups.now)
      const fresh: AlertRow[] = []
      let slots: AlertRow[] = []
      let fixed: string[] = []
      // messages sent under the daily cap (the slots), apart from the loss alert
      let capSent = 0
      let total = 0
      try {
        const head = res.extraAlerts[0]
        const headNew = head ? (await insertAlerts([head])).length > 0 : false
        if (headNew) fresh.push(head)
        fresh.push(...await insertAlerts(alertRowsAfterHead(res, headNew)))
        const isNew = new Set(fresh.map(a => `${a.plan_key}\u0000${a.event}`))
        kept = res.events.filter(e => isNew.has(`${e.key}\u0000${e.event}`))
        fixed = headNew ? res.fixedMessages : []
        // live: one earnings warning for the setups sent now whose plan has a report in its window (once per symbol/day)
        const reports = res.reports ?? new Map<string, string>()
        const warn = [...new Set(kept.filter(e => e.kind === 'setup' && reports.has(e.symbol)).map(e => e.symbol))]
        const earnRows = await insertAlerts(warn.map(s => earningsAlert(res.day!, s)))
        fresh.push(...earnRows)
        const earnMsgs = earningsMessage(new Map(earnRows.map(a => { const s = a.plan_key.split(':').pop()!; return [s, reports.get(s)!] })))
        const messages: [AppAlertKind, string][] = [
          ...[...fixed, ...eventMessages(kept, res.day, res.msg)].map(m => ['day_plan', m] as [AppAlertKind, string]),
          ...earnMsgs.map(m => ['earnings', m] as [AppAlertKind, string]),
        ]
        total = messages.length
        // A: once the daily cap is reached the rest of this run's messages are dropped (their events stay recorded)
        slots = await reserveSlots(free, messages.length, res.day)
        for (const [kind, m] of messages.slice(0, slots.length)) {
          await sendAndRecord(kind, m, deadline)
          capSent++
        }
        fixedSent = fixed.length > 0 && capSent >= fixed.length
      } catch (e) {
        // the slots of messages not sent, and the alert rows: all of them, or only the events' once the evening
        // message or summary is out (so it is not sent twice)
        const keepFixed = fixed.length > 0 && capSent >= fixed.length
        await deleteAlerts([
          ...slots.slice(capSent),
          ...(keepFixed ? fresh.filter(a => !res.extraAlerts.some(x => x.plan_key === a.plan_key && x.event === a.event)) : fresh),
        ])
        throw e
      } finally {
        messagesSent += capSent
      }
      // slots not used, and the earnings rows when the warning (always the last message) did not get a slot
      await deleteAlerts([...slots.slice(capSent), ...unsentEarnRows(fresh, capSent, total)])
      await upsertPlans(ups.afterSend)
    }

    if (mode === 'eod' && res.day) {
      // Retention (spec §2): plan_alerts and day_plan rows older than KEEP_DAYS, after the final plans of today and of
      // the rows about to go are recorded in plan_results (results.ts); a failed record keeps the day_plan rows.
      await recordAndPrune({
        load: (day, cutoff) => loadAllPages(async (offset, size) => {
          const r = await check(await db(dayPlanPagePath(day, cutoff, offset, size), { prefer: 'count=exact' }))
          return { rows: (await r.json()) as SignalRow[], total: contentRangeTotal(r.headers.get('content-range')) }
        }),
        insert: async rows => {
          const r = await db('plan_results?on_conflict=plan_key', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: rows })
          if (r.ok) return { status: r.status, code: null }
          const text = await r.text()
          console.error(`day-plan: plan_results insert HTTP ${r.status}: ${text.slice(0, 200)}`)
          let code: unknown = null
          try { code = (JSON.parse(text) as { code?: unknown }).code } catch { /* not JSON */ }
          return { status: r.status, code: typeof code === 'string' ? code : null }
        },
        pruneAlerts: cutoff => db(`plan_alerts?trading_day=lt.${cutoff}`, { method: 'DELETE' }),
        prunePlans: cutoff => db(`market_signals?kind=eq.day_plan&trading_day=lt.${cutoff}`, { method: 'DELETE' }),
        log: m => console.error(m),
      }, res.day, daysBefore(res.day, KEEP_DAYS), res.msg.riskUsd, new Date(now).toISOString())
    }

    const events = kept.map(e => ({ key: e.key, event: e.event }))
    if (mode === 'live') return json({ ...res.reply, events, sent: messagesSent, ...(capped ? { capped } : {}) })
    if (mode === 'eod') return json({ ...res.reply, sent: fixedSent, ...(capped ? { capped } : {}) })
    return json({ ...res.reply, sent: fixedSent, ...(capped ? { capped } : {}) })
  } catch (e) {
    return json({ error: (e as Error).message }, 502)
  }
})
