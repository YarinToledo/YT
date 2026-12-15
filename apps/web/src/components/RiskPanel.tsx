import { money, ratio } from '../lib/format'
import { useT } from '../lib/i18n'
import { missingExitSince, missingExitTrades, openRiskCap, openRiskOver, plannedRR, startOfDay, startOfWeek } from '../lib/calc'
import MissingExitNote from './MissingExitNote'
import { useStore } from '../lib/store'

/** Usage bar: green while comfortable, amber from 50%, red from 80% of the limit. */
function Bar({ value, max }: { value: number; max: number }) {
  const ratio = max > 0 ? value / max : 0
  const w = Math.min(100, ratio * 100)
  const level = ratio >= 0.8 ? 'high' : ratio >= 0.5 ? 'mid' : 'low'
  return (
    <div className="progress-row">
      <div className="progress"><i className={level} style={{ width: `${w}%` }} /></div>
      <span className={`progress-pct ${level}`}>{Math.round(ratio * 100)}%</span>
    </div>
  )
}

export default function RiskPanel() {
  const { settings: s, usage: u, trades } = useStore()
  const t = useT()
  const active = trades.filter(x => x.status === 'OPEN' || x.status === 'PLANNED')
  const rrs = active.map(plannedRR).filter((r): r is number => r != null)
  const avgRR = rrs.length ? rrs.reduce((a, b) => a + b, 0) / rrs.length : null

  const locked = u.noCapital || u.dailyLocked || u.weeklyLocked
  const cap = openRiskCap(u, s)
  const over = openRiskOver(u, s)
  // Closed trades without an exit price are left out of the daily and weekly loss (their result is unknown): never let
  // those rows read as a confident $0 without saying so. The lock rule itself is unchanged.
  const now = new Date()
  const missingDay = missingExitSince(trades, startOfDay(now)).length
  const missingWeek = missingExitSince(trades, startOfWeek(now)).length
  const missingNote = (n: number) => n > 0 && <div className="subtle risk-missing">{t('not including {n} without an exit price', { n })}</div>
  return (
    <article className="card">
      <div className="card-head"><div className="card-title">{t('Risk Control')}</div><span className="subtle">{t('Live usage')}</span></div>
      <div className="risk-list">
        <div>
          <div className="risk-row"><span>{t('Open risk · {a}/{b} positions', { a: u.openCount, b: s.max_open_positions })}</span><b dir="ltr" className={over ? 'warn' : ''}>{money(u.openRisk)} / {money(cap)}</b></div>
          <Bar value={u.openRisk} max={cap} />
          {over && <p className="warning block" role="alert">{t('Open risk is above the limit: {risk} of {limit}', { risk: money(u.openRisk), limit: money(cap) })}</p>}
        </div>
        <div>
          <div className="risk-row"><span>{t('Daily loss · limit {v}%', { v: s.daily_loss_limit_pct })}</span><b dir="ltr">{money(u.dailyLoss)} / {money(u.dailyLimit)}</b></div>
          {missingNote(missingDay)}
          <Bar value={u.dailyLoss} max={u.dailyLimit} />
        </div>
        <div>
          <div className="risk-row"><span>{t('Weekly loss · limit {v}%', { v: s.weekly_loss_limit_pct })}</span><b dir="ltr">{money(u.weeklyLoss)} / {money(u.weeklyLimit)}</b></div>
          {missingNote(missingWeek)}
          <Bar value={u.weeklyLoss} max={u.weeklyLimit} />
        </div>
        <div>
          <div className="risk-row"><span>{t('Avg planned R:R · minimum {v}', { v: ratio(s.min_reward_risk) })}</span><b className={avgRR != null && avgRR < s.min_reward_risk ? 'warn' : ''}>{ratio(avgRR)}</b></div>
          <div className="progress"><i style={{ width: `${avgRR == null ? 0 : Math.min(100, (avgRR / s.min_reward_risk) * 100)}%` }} /></div>
        </div>
      </div>
      <MissingExitNote trades={missingExitTrades(trades)} assumes="equity" />
      {locked ? (
        <div className="risk-note danger">
          {u.noCapital
            ? t('No short-term capital: the account equity is zero or negative. Opening new positions is blocked until equity is positive again.')
            : u.weeklyLocked
            ? t('Weekly loss limit reached. Opening new positions is blocked until the week resets.')
            : t('Daily loss limit reached. Opening new positions is blocked until the day resets.')}
        </div>
      ) : (
        <div className="risk-note">{t('Risk per trade: {p}% of short-term capital {c} (25% of the account) = {v}. Limits are enforced when you open positions in TOLEDO TRADING TEAM.', { p: s.risk_per_trade_pct, c: money(u.tradingCapital), v: money(u.riskPerTrade) })}</div>
      )}
    </article>
  )
}
