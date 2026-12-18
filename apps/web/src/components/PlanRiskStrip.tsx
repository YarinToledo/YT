import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { costR, DAILY_TRADE_LIMIT, PLAN_MIN_TARGET_R } from '../lib/planRisk'
import type { RiskBudget } from '../lib/planSizing'
import type { PlanSettings } from '../lib/planTypes'
import { openBlockReason } from './PositionsTable'
import { Tx, usdTxt, useLocalVars } from './PlanRow'

/** The course's usual targets are 1.5–2R (lesson3 §4.11); a Risk setting above this warns on every plan. */
const COURSE_TARGET_MAX_R = 2

/** Risk strip (spec §5): the risk unit (tap to open the plan settings), trades opened on the session shown out of the
 * lesson's 2, the costs in R at that unit (risk-full@00:25-00:51, @10:48-11:09), the app's open-position lock, and a
 * note when the Risk setting's minimum reward:risk is above the course's targets. On a phone it stays one short row of
 * three, so the first plan shows on the first screen. */
export default function PlanRiskStrip({ budget, tradesToday, day = null, planSettings, onOpenSettings }: {
  budget: RiskBudget
  /** Trades opened on the session shown (sessionData PlanView.tradesToday). */
  tradesToday: number
  /** The session shown when it is not today (the evening shows the next one): the count is for that day. */
  day?: string | null
  planSettings: PlanSettings
  onOpenSettings(): void
}) {
  const t = useT()
  const lv = useLocalVars()
  const { settings, usage } = useStore()
  const cost = budget.riskUsd != null ? costR(budget.riskUsd, planSettings.commissionUsd) : null
  const reason = openBlockReason(usage)
  const atLimit = tradesToday >= DAILY_TRADE_LIMIT

  return (
    <section className="plan-strip" aria-label={t('Risk for today’s plans')}>
      <button type="button" className="plan-strip-item plan-strip-btn" onClick={onOpenSettings} aria-haspopup="dialog">
        <span>{t('Risk unit')}</span>
        <b dir="ltr">{budget.riskUsd != null ? usdTxt(budget.riskUsd) : '—'}</b>
        <small>{budget.unit === 'usd' ? t('Fixed dollars per trade · tap to change') : t('{p}% of short-term capital · tap to change', { p: settings.risk_per_trade_pct })}</small>
      </button>
      <div className={`plan-strip-item${atLimit ? ' warn' : ''}`}>
        <span>{day ? <Tx k="Trades opened on {day}" v={lv({ day })} /> : t('Trades opened today')}</span>
        <b dir="ltr">{tradesToday} / {DAILY_TRADE_LIMIT}</b>
        {/* The allowance as a bar, as on the /today hero (redesign ג2). */}
        <span className="dash-progress-bar"><i style={{ width: `${(Math.min(1, tradesToday / DAILY_TRADE_LIMIT) * 100).toFixed(0)}%` }} /></span>
        <small>{atLimit ? t('Daily limit reached: new setups are blocked') : t('The lesson allows {n} a day', { n: DAILY_TRADE_LIMIT })}</small>
      </div>
      <div className="plan-strip-item">
        <span>{t('Costs per trade')}</span>
        <b dir="ltr">{cost != null ? `≈${cost.toFixed(2)}R` : '—'}</b>
        <small>{budget.riskUsd != null
          ? <Tx k="at a {usd} risk, {c} commission a side" v={{ usd: usdTxt(budget.riskUsd), c: usdTxt(planSettings.commissionUsd) }} />
          : t('Set a risk unit to see costs')}</small>
      </div>
      {reason && <p className="warning block plan-strip-note">{t('{reason}: the app blocks opening positions', { reason: t(reason) })}</p>}
      {settings.min_reward_risk > COURSE_TARGET_MAX_R && (
        <p className="hint plan-strip-note"><Tx k="Your Risk setting asks for at least 1:{m}; the course targets are {lo}–{hi}R, so the Trade Planner will warn on these plans." v={{ m: settings.min_reward_risk, lo: PLAN_MIN_TARGET_R, hi: COURSE_TARGET_MAX_R }} /></p>
      )}
    </section>
  )
}
