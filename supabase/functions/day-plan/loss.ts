// Daily loss limit for the day-plan function: how much of today's loss limit the journal's closed trading trades used,
// the Telegram alerts at 75% and 100%, and blocking today's open orders once the limit is reached.
// Pure: no Deno, no fetch, no wall clock. The arithmetic mirrors the app's riskUsage (apps/web/src/lib/calc.ts):
//   equity      = starting capital + deposits − withdrawals + realized P&L of every closed trade with a known exit
//   daily limit = (equity − today's realized P&L) × SHORT_TERM_SHARE × daily_loss_limit_pct / 100
//   daily loss  = max(0, −today's realized P&L of trading trades), long-term holdings left out
// "Today" is the ET session day of closed_at (the app uses local midnight in Israel; a US session, 09:30–16:00 ET, falls
// on the same calendar date in both). Every message is a rule check from the course lessons, not a recommendation.
import { FOOTER } from '../_shared/scan/planAlerts.ts'
import { etDay } from '../_shared/scan/marketClock.ts'
import type { Plan, PlanNote } from '../_shared/scan/planTypes.ts'

/** Share of the account that is short-term trading capital (calc.ts SHORT_TERM_SHARE). */
export const SHORT_TERM_SHARE = 0.25
/** Alert levels, as a share of the daily limit. */
export const LOSS_LEVELS = [0.75, 1] as const
/** Most closed trades read for equity; a read that hits it skips the check (equity would be wrong). */
export const LOSS_TRADES_LIMIT = 5000
export const LOSS_FLOWS_LIMIT = 1000
/** The note on a plan blocked by the daily loss limit. The app shows note keys through its Hebrew table. */
export const LOSS_NOTE_KEY = 'Daily loss limit reached: {loss} of {limit} lost today'
/** The note when there is no short-term capital (noCapital). */
export const NO_CAPITAL_NOTE_KEY = 'No trading capital: equity is zero or negative'

/** account_settings columns the check needs. */
export interface LossSettingsRow { starting_capital?: unknown; daily_loss_limit_pct?: unknown }
/** A closed journal trade (`direction,status,entry_price,exit_price,quantity,fees,closed_at,investment_horizon`). */
export interface ClosedTradeRow {
  direction?: unknown; status?: unknown; entry_price?: unknown; exit_price?: unknown; quantity?: unknown; fees?: unknown
  closed_at?: unknown; investment_horizon?: unknown
}
/** A cash_flows row (`amount,flow_date`). */
export interface CashFlowRow { amount?: unknown }

export interface LossInput { settings: LossSettingsRow; trades: readonly ClosedTradeRow[]; flows: readonly CashFlowRow[] }

export interface LossState {
  day: string
  loss: number
  limit: number
  /** loss / limit. */
  used: number
  /** The highest level of LOSS_LEVELS reached, or null. */
  level: number | null
  locked: boolean
  /** Equity, or the equity the limit is measured from, is zero or negative: no short-term capital, so new orders are
   * blocked (the app's riskUsage noCapital: fail closed). */
  noCapital: boolean
}

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string' || v.trim() === '') return null
  const n = Number(v.trim())
  return Number.isFinite(n) ? n : null
}

/** Realized P&L of a closed trade, net of fees; null when its exit price is missing (calc.ts tradePnl). */
export function closedPnl(t: ClosedTradeRow): number | null {
  if (t.status !== 'CLOSED') return null
  const exit = num(t.exit_price), entry = num(t.entry_price), qty = num(t.quantity)
  if (exit == null || !(exit > 0) || entry == null || qty == null) return null
  const sign = t.direction === 'SHORT' ? -1 : 1
  return sign * (exit - entry) * qty - (num(t.fees) ?? 0)
}

/** The daily loss state of the ET session `day`, or null when the settings cannot size a limit. */
export function lossState(i: LossInput, day: string): LossState | null {
  const start = num(i.settings.starting_capital), pct = num(i.settings.daily_loss_limit_pct)
  if (start == null || pct == null || !(pct > 0)) return null
  let realized = 0, dayPnl = 0, dayTrading = 0
  for (const t of i.trades) {
    const pnl = closedPnl(t)
    if (pnl == null) continue
    realized += pnl
    const at = typeof t.closed_at === 'string' ? Date.parse(t.closed_at) : NaN
    if (!Number.isFinite(at) || etDay(at) !== day) continue
    dayPnl += pnl
    if (t.investment_horizon !== 'LONG_TERM') dayTrading += pnl
  }
  const flows = i.flows.reduce((s, f) => s + (num(f.amount) ?? 0), 0)
  const equity = start + flows + realized
  const limit = ((equity - dayPnl) * SHORT_TERM_SHARE * pct) / 100
  const loss = Math.max(0, -dayTrading)
  if (!(equity > 0) || !(limit > 0)) return { day, loss, limit: Math.max(0, limit), used: Infinity, level: 1, locked: true, noCapital: true }
  const used = loss / limit
  const reached = LOSS_LEVELS.filter(l => used >= l - 1e-9)
  const level = reached.length ? reached[reached.length - 1] : null
  return { day, loss, limit, used, level, locked: level === 1, noCapital: false }
}

/** plan_alerts key of the loss alerts of `day`; the event is the level in percent ('75', '100'). */
export const lossKey = (day: string) => `loss:${day}`
export const lossEvent = (level: number) => String(Math.round(level * 100))

/** The alert rows for every level reached (a jump past 100% records 75% too, so it is not sent later). */
export function lossAlertRows(s: LossState | null): { plan_key: string; event: string; trading_day: string }[] {
  if (!s || s.level == null) return []
  return LOSS_LEVELS.filter(l => l <= s.level!).map(l => ({ plan_key: lossKey(s.day), event: lossEvent(l), trading_day: s.day }))
}

const usd = (n: number) => `$${n.toFixed(2)}`

/** The message for the loss rows that are new in this run: the highest new level only. */
export function lossMessages(s: LossState | null, fresh: readonly { plan_key: string; event: string }[]): string[] {
  if (!s) return []
  const levels = fresh.filter(a => a.plan_key === lossKey(s.day)).map(a => Number(a.event)).filter(Number.isFinite)
  if (!levels.length) return []
  const top = Math.max(...levels)
  const amounts = `${usd(s.loss)} מתוך ${usd(s.limit)}`
  const body = s.noCapital
    ? `⛔ <b>TOLEDO TRADING TEAM</b>: ההון בחשבון לפי היומן הוא אפס או שלילי, ולכן אין הון למסחר קצר טווח.\nלפי הכללים אין עסקאות חדשות. הפקודות של התוכנית שעוד לא התמלאו סומנו כחסומות. כדאי לבדוק את ההון ההתחלתי ואת ההפקדות בהגדרות.`
    : top >= 100
    ? `⛔ <b>TOLEDO TRADING TEAM</b>: הגעת למגבלת ההפסד היומי (${amounts}).\nלפי הכללים אין עסקאות חדשות היום. הפקודות של התוכנית שעוד לא התמלאו סומנו כחסומות.`
    : `⚠️ <b>TOLEDO TRADING TEAM</b>: הפסד היום הגיע ל־${Math.floor(s.used * 100)}% ממגבלת ההפסד היומי (${amounts}).\nנשארו ${usd(Math.max(0, s.limit - s.loss))} עד שהתוכנית נחסמת להיום.`
  return [`${body}\n\n${FOOTER}`]
}

const OPEN_ORDER: readonly Plan['status'][] = ['waiting', 'forming']

/** Once the limit is reached, every plan whose order has not filled is 'blocked' with LOSS_NOTE_KEY (no Act now, no
 * setup alert). Filled plans are positions and keep their status. The track snapshot keeps the unblocked state, as in
 * the app's applyDailyLimit, so the plan resumes if the loss is corrected in the journal. */
export function blockForLoss(plans: readonly Plan[], s: LossState | null): Plan[] {
  if (!s?.locked) return [...plans]
  const note: PlanNote = s.noCapital ? { key: NO_CAPITAL_NOTE_KEY } : { key: LOSS_NOTE_KEY, vars: { loss: usd(s.loss), limit: usd(s.limit) } }
  return plans.map(p => {
    if (!OPEN_ORDER.includes(p.status)) return p
    const track = p.track ?? { through: null, status: p.status, stop: p.stop, target: p.target, risk: p.risk, fill: p.fill, triggeredAt: p.triggeredAt,
      exit: p.exit, best: p.fill ? p.fill.price : null, rMax: p.rMax, rNow: p.rNow, partial: p.partial, sessionsHeld: p.sessionsHeld, notes: p.notes }
    return { ...p, status: 'blocked', track, notes: [...p.notes.filter(n => n.key !== LOSS_NOTE_KEY && n.key !== NO_CAPITAL_NOTE_KEY), note] }
  })
}

/** A plan blocked only by the loss limit: its per-plan 'limit' alert would say "2 trades opened", which is not why. */
export const lossBlocked = (p: Plan) => p.status === 'blocked' && p.notes.some(n => n.key === LOSS_NOTE_KEY || n.key === NO_CAPITAL_NOTE_KEY)
  && !p.notes.some(n => n.key.startsWith('Daily limit: '))

export interface LossAlertRow { plan_key: string; event: string; trading_day: string }
export interface LossSendDeps {
  /** Inserts with ignore-duplicates; returns the rows that are new (plan_alerts). */
  insert: (rows: LossAlertRow[]) => Promise<LossAlertRow[]>
  send: (text: string) => Promise<void>
  remove: (rows: LossAlertRow[]) => Promise<void>
}

/** Records and sends the loss alert on its own path, outside the daily message cap (DAILY_MESSAGE_CAP): the 75% / 100%
 * alert is the one message that must not be dropped on a busy day. A failed send removes its rows, so the next run
 * retries; the error is returned, not thrown, so the plan run goes on. */
export async function sendLossAlert(s: LossState | null, deps: LossSendDeps): Promise<{ sent: number; error: string | null }> {
  const rows = lossAlertRows(s)
  if (!rows.length) return { sent: 0, error: null }
  let fresh: LossAlertRow[]
  try {
    fresh = await deps.insert(rows)
  } catch (e) {
    // a failed plan_alerts write: nothing recorded, nothing sent; the plan rows are still stored by the caller
    return { sent: 0, error: (e as Error).message }
  }
  const messages = lossMessages(s, fresh)
  let sent = 0
  try {
    for (const m of messages) { await deps.send(m); sent++ }
    return { sent, error: null }
  } catch (e) {
    await deps.remove(fresh).catch(() => undefined)
    return { sent, error: (e as Error).message }
  }
}

/** PostgREST paths of the reads (the single user's rows). */
export const lossPaths = (userId: string) => ({
  settings: `account_settings?select=starting_capital,daily_loss_limit_pct&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
  trades: `trades?select=direction,status,entry_price,exit_price,quantity,fees,closed_at,investment_horizon&status=eq.CLOSED&user_id=eq.${encodeURIComponent(userId)}&order=closed_at.asc&limit=${LOSS_TRADES_LIMIT}`,
  flows: `cash_flows?select=amount&user_id=eq.${encodeURIComponent(userId)}&limit=${LOSS_FLOWS_LIMIT}`,
})
