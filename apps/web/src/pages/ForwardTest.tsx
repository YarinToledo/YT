import {useCompute51} from '../lib/useCompute51'
import { useEffect, useMemo, useState } from 'react'
import { usePlanSettings } from '../components/PlanSettings'
import WinRange from '../components/WinRange'
import { forwardTest, MAX_TRUSTED_R, type FtGroup, type FtStrategy } from '../lib/forwardTest'
import { loadForwardPlans, type FtRead } from '../lib/forwardTestData'
import { useLang } from '../lib/i18n'
import { STRATEGY_HE } from '../lib/planAlerts'
import { costR } from '../lib/planRisk'
import { riskBudget } from '../lib/planSizing'
import { PLAN_STRATEGIES, type PlanStrategy } from '../lib/planTypes'
import { useStore } from '../lib/store'
import { LESSON_WIN } from '../lib/wilson'

const pct = (x: number) => `${Math.round(x * 100)}%`
/** R numbers as one left-to-right isolate with a real minus sign, so a Hebrew line does not show "0.87-". */
export const r2 = (x: number) => `⁦${x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}⁩`
const signedR = (x: number) => `⁦${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(2)}R⁩`
const usd = (x: number) => `$${Math.round(x * 100) / 100}`

function useName() {
  const { lang } = useLang()
  return (s: PlanStrategy) => lang === 'he' ? STRATEGY_HE[s]
    : s === 'boll1' || s === 'boll2' ? `${PLAN_STRATEGIES[s].tag} ${s === 'boll1' ? 1 : 2}` : PLAN_STRATEGIES[s].tag
}

function QualityLine({ q, g }: { q: 'A' | 'B' | 'none'; g: FtGroup }) {
  const { t } = useLang()
  const p = g.winRate == null ? t('Not checked') : pct(g.winRate)
  return <span>{q === 'none' ? t('No quality: n={n}, {p}', { n: g.n, p }) : t('{q}: n={n}, {p}', { q, n: g.n, p })}</span>
}

function StrategyCard({ s }: { s: FtStrategy }) {
  const { t } = useLang()
  const name = useName()
  const nc = t('Not checked')
  const lesson = LESSON_WIN[s.strategy]
  return (
    <section className="card ft-card" id={`ft-${s.strategy}`} aria-labelledby={`ft-${s.strategy}-title`}>
      <h2 className="card-title" id={`ft-${s.strategy}-title`}>{name(s.strategy)}</h2>
      <p><b>{t('Win rate {p}', { p: s.winRate == null ? nc : pct(s.winRate) })}</b> <WinRange p={s.winRate} n={s.winRate == null ? 0 : s.n} /></p>
      {lesson && <p className="subtle">{t('Lesson: {p}', { p: pct(lesson.p) })}</p>}
      <p>{t('Average R: gross {g} · net {n}', { g: s.grossAvg == null ? nc : r2(s.grossAvg), n: s.netAvg == null ? nc : r2(s.netAvg) })}</p>
      <p>{t('Net total: {r}', { r: s.netTotal == null ? nc : signedR(s.netTotal) })}</p>
      <p>{t('Break-even win rate by the target: {p}', { p: s.breakeven == null ? nc : pct(s.breakeven) })}</p>
      <p>{t('Break-even win rate by the actual results: {p}', { p: s.breakevenActual == null ? nc : pct(s.breakevenActual) })}</p>
      <p className="subtle">{t('Not triggered: {a} · Open: {b}', { a: s.notTriggered, b: s.open })}{s.noR > 0 && <> · {t('Closed without an R: {n}', { n: s.noR })}</>}{s.untrusted > 0 && <> · {t('R above {max}R, not checked: {n}', { max: MAX_TRUSTED_R, n: s.untrusted })}</>}</p>
      {(['A', 'B', 'none'] as const).some(q => s.byQuality[q].n > 0) && (
        <p className="subtle ft-quality">
          {(['A', 'B', 'none'] as const).filter(q => s.byQuality[q].n > 0)
            .map((q, i) => <span key={q}>{i > 0 && ' · '}<QualityLine q={q} g={s.byQuality[q]} /></span>)}
        </p>
      )}
    </section>
  )
}

/** The summary for a read (exported for tests). The cost is the round trip in R at the plan's risk unit
 * (planRisk.costR, the same as Today's plan). */
export function FtView({ read }: { read: FtRead | null }) {
  const { t } = useLang()
  const name = useName()
  const { prefs, settings, usage } = useStore()
  const planSettings = usePlanSettings()
  const budget = riskBudget({ riskUnit: prefs.riskUnit, riskUsd: prefs.riskUsd }, usage.tradingCapital, settings.risk_per_trade_pct)
  const cost = budget.riskUsd != null ? costR(budget.riskUsd, planSettings.commissionUsd) : null

  const request=useMemo(()=>read?.state==='ok'&&read.plans.length>=40&&read.plans.length<=5000?
    {mode:'forward' as const,plans:read.plans,cost}:null,[read,cost])
  const answer=useCompute51<'forward'>(request)
  if (read == null||answer===undefined) return <div className="card"><p className="subtle">{t('Loading…')}</p></div>
  if (read.state === 'error') return <div className="card empty">{t('Could not load the saved plans.')}</div>

  const ft = answer??forwardTest(read.plans, cost)
  const withTrades = ft.strategies.filter(s => s.n > 0)
  const without = ft.strategies.filter(s => s.n === 0)
  return (
    <div className="stack ft-page">
      <section className="card">
        <h2 className="card-title">{read.state === 'demo' ? t('Demo · sample plans of one day, not saved data') : t('Last 30 days')}</h2>
        {ft.days && <p className="subtle"><bdi>{t('Plans from {first} to {last}', ft.days)}</bdi></p>}
        <p className="subtle">{t('What the course rules would have done on market data, as the daily plan saved it. It is not a recommendation and not your fills. A win is a net R above 0, after costs.')}</p>
        <p>{cost != null && budget.riskUsd != null
          ? t('Costs at a risk of {usd} a trade: {r} a round trip', { usd: usd(budget.riskUsd), r: `⁦${cost.toFixed(2)}R⁩` })
          : t('Costs not checked: no risk unit')}</p>
      </section>
      {withTrades.map(s => <StrategyCard key={s.strategy} s={s} />)}
      {without.length > 0 && <p className="subtle">{t('No trades yet: {list}', { list: without.map(s => name(s.strategy)).join(', ') })}</p>}
    </div>
  )
}

/** "Forward test" (/forward-test): the course rules' saved plans of the last 30 days, summed up per strategy. */
export default function ForwardTest() {
  const [read, setRead] = useState<FtRead | null>(null)
  useEffect(() => { loadForwardPlans(Date.now()).then(setRead) }, [])
  return <FtView read={read} />
}
