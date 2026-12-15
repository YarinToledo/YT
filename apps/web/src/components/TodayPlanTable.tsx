import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { STATUS_LABEL } from './PlanRow'
import { usePlanSettings } from './PlanSettings'
import { isDemo } from '../lib/data'
import { px } from '../lib/format'
import { useT } from '../lib/i18n'
import { etDay, etParts, sessionInfo } from '../lib/marketClock'
import { miniPlans } from '../lib/mini'
import { loadPlanView, tradesOpenedOn, type PlanView } from '../lib/sessionData'
import { useStore } from '../lib/store'

/** The plan page's cadence: every 60 s from 09:00 ET to 30 min after the close, 5 min at other hours of a session day,
 * never on closed days. */
export function pollEveryMs(now: number): number | null {
  const p = etParts(now)
  const info = sessionInfo(p.day)
  if (!info.open || info.closeMin == null) return null
  return p.min >= 9 * 60 && p.min <= info.closeMin + 30 ? 60_000 : 300_000
}

/** Today's plan view, loaded and refreshed on the plan cadence (read-only; shared by /mini and /today). `wall` is the
 * clock the caller shows (ticks every 30 s); `view` is null until the first load. */
export function useTodayPlan() {
  const store = useStore()
  const planSettings = usePlanSettings()
  const settingsKey = JSON.stringify(planSettings)
  const [wall, setWall] = useState(() => Date.now())
  const today = etDay(wall)
  const dayTrades = useMemo(() => tradesOpenedOn(store.trades, today), [store.trades, today])
  const takenKey = dayTrades.taken.join(',')
  const [view, setView] = useState<PlanView | null>(null)
  const viewRef = useRef<PlanView | null>(null)
  const seq = useRef(0)
  const lastLoad = useRef(0)
  const settingsRef = useRef(planSettings)
  settingsRef.current = planSettings
  const dayRef = useRef(dayTrades)
  dayRef.current = dayTrades

  const load = useCallback(async (incremental: boolean) => {
    const id = ++seq.current
    lastLoad.current = Date.now()
    const v = await loadPlanView({ now: Date.now(), settings: settingsRef.current, tradesToday: dayRef.current.n, takenToday: dayRef.current.taken, prev: incremental ? viewRef.current : null })
    if (id !== seq.current) return
    viewRef.current = v
    setView(v)
  }, [dayTrades.n, takenKey, settingsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(false) }, [load])
  useEffect(() => {
    const tick = window.setInterval(() => {
      const n = Date.now()
      setWall(n)
      if (isDemo || document.visibilityState !== 'visible') return
      const every = pollEveryMs(n)
      if (every != null && n - lastLoad.current >= every - 1_000) load(true)
    }, 30_000)
    return () => window.clearInterval(tick)
  }, [load])

  return { view, wall, today, tradesToday: dayTrades.n }
}

/** Today's plan rows: symbol, status, entry, stop, target, in the plan page's order. `max` shows only the first rows
 * and says how many more the full plan has. */
export function PlanTable({ view, max }: { view: PlanView | null; max?: number }) {
  const t = useT()
  const all = miniPlans(view?.sections)
  const plans = max != null ? all.slice(0, max) : all
  const more = all.length - plans.length
  if (!view) return <p className="subtle">{t('Loading…')}</p>
  if (plans.length === 0) return <p className="subtle">{t('No plan rows for this session yet.')}</p>
  return (
    <table className="mini-table">
      <thead><tr><th>{t('Symbol')}</th><th>{t('Status')}</th><th className="num">{t('Entry')}</th><th className="num">{t('Stop')}</th><th className="num">{t('Target')}</th></tr></thead>
      <tbody>
        {plans.map(p => (
          <tr key={p.key}>
            <td><span className="ticker">{p.symbol}</span> <small className="subtle">{t(p.side === 'long' ? 'LONG' : 'SHORT')}</small></td>
            <td>{t(STATUS_LABEL[p.status])}</td>
            <td className="num">{px(p.order.entry)}</td>
            <td className="num">{px(p.stop)}</td>
            <td className="num">{px(p.target)}</td>
          </tr>
        ))}
      </tbody>
      {more > 0 && <tfoot><tr><td colSpan={5} className="subtle">{more === 1 ? t('1 more row in the full plan') : t('{n} more rows in the full plan', { n: more })}</td></tr></tfoot>}
    </table>
  )
}
