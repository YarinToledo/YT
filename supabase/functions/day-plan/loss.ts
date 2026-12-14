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
  if (!(limit > 0)) return null
  const loss = Math.max(0, -dayTrading)
  const used = loss / limit
  const reached = LOSS_LEVELS.filter(l => used >= l - 1e-9)
  const level = reached.length ? reached[reached.length - 1] : null
  return { day, loss, limit, used, level, locked: level === 1 }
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
  const body = top >= 100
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
  const note: PlanNote = { key: LOSS_NOTE_KEY, vars: { loss: usd(s.loss), limit: usd(s.limit) } }
  return plans.map(p => {
    if (!OPEN_ORDER.includes(p.status)) return p
    const track = p.track ?? { through: null, status: p.status, stop: p.stop, target: p.target, risk: p.risk, fill: p.fill, triggeredAt: p.triggeredAt,
      exit: p.exit, best: p.fill ? p.fill.price : null, rMax: p.rMax, rNow: p.rNow, partial: p.partial, sessionsHeld: p.sessionsHeld, notes: p.notes }
    return { ...p, status: 'blocked', track, notes: [...p.notes.filter(n => n.key !== LOSS_NOTE_KEY), note] }
  })
}

/** A plan blocked only by the loss limit: its per-plan 'limit' alert would say "2 trades opened", which is not why. */
export const lossBlocked = (p: Plan) => p.status === 'blocked' && p.notes.some(n => n.key === LOSS_NOTE_KEY) && !p.notes.some(n => n.key.startsWith('Daily limit: '))

/** PostgREST paths of the reads (the single user's rows). */
export const lossPaths = (userId: string) => ({
  settings: `account_settings?select=starting_capital,daily_loss_limit_pct&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
  trades: `trades?select=direction,status,entry_price,exit_price,quantity,fees,closed_at,investment_horizon&status=eq.CLOSED&user_id=eq.${encodeURIComponent(userId)}&order=closed_at.asc&limit=${LOSS_TRADES_LIMIT}`,
  flows: `cash_flows?select=amount&user_id=eq.${encodeURIComponent(userId)}&limit=${LOSS_FLOWS_LIMIT}`,
})
