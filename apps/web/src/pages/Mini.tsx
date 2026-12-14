import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SystemStatus from '../components/SystemStatus'
import { STATUS_LABEL } from '../components/PlanRow'
import { isDemo } from '../lib/data'
import { px, signedMoney, tone } from '../lib/format'
import { useT } from '../lib/i18n'
import { canShowAccountData } from '../lib/loadState'
import { etDay, etParts, sessionInfo } from '../lib/marketClock'
import { usePlanSettings } from '../components/PlanSettings'
import { miniPlans, realizedOnEtDay } from '../lib/mini'
import { loadPlanView, PLAN_DISCLAIMER, tradesOpenedOn, type PlanView } from '../lib/sessionData'
import { useStore } from '../lib/store'

/** The plan page's cadence: every 60 s from 09:00 ET to 30 min after the close, 5 min at other hours of a session day,
 * never on closed days. */
function pollEveryMs(now: number): number | null {
  const p = etParts(now)
  const info = sessionInfo(p.day)
  if (!info.open || info.closeMin == null) return null
  return p.min >= 9 * 60 && p.min <= info.closeMin + 30 ? 60_000 : 300_000
}

/** /mini: a read-only, compact view for the JARVIS floating window (docs/team/jarvis-interface.md §11). Today's plan
 * rows (symbol, status, entry, stop, target), today's realized P&L and the system status, with no navigation, header or
 * footer and no action buttons. Laid out for 320–420 px. Loaded in a WebContentsView or BrowserWindow, never an iframe
 * (the site sends frame-ancestors 'none'). Uses the site's normal session. */
export default function Mini() {
  const t = useT()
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

  // The page has no header: name it for the window title and screen readers.
  useEffect(() => {
    const prev = document.title
    document.title = `TTT · ${t("Today's plan")}`
    return () => { document.title = prev }
  }, [t])

  const plans = miniPlans(view?.sections)
  const pnl = canShowAccountData(store) ? realizedOnEtDay(store.trades, today) : null

  return (
    <main className="mini">
      <div className="mini-status"><SystemStatus compact /></div>

      <section className="mini-pnl" aria-label={t('Realized P&L today (New York day)')}>
        <span>{t('Realized P&L today (New York day)')}</span>
        <b className={pnl ? tone(pnl.pnl) : 'subtle'}>{pnl ? signedMoney(pnl.pnl) : t('Unavailable')}</b>
      </section>

      <section className="mini-plan" aria-labelledby="mini-plan-title">
        <h1 id="mini-plan-title" className="mini-title">{t("Today's plan")}{view && view.day !== today && <small className="subtle"> · <bdi>{view.day}</bdi></small>}</h1>
        {!view ? <p className="subtle">{t('Loading…')}</p>
          : plans.length === 0 ? <p className="subtle">{t('No plan rows for this session yet.')}</p>
            : (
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
              </table>
            )}
        <p className="mini-note subtle">{t(PLAN_DISCLAIMER)}</p>
      </section>
    </main>
  )
}
