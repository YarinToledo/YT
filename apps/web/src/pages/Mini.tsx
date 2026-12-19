import { Link } from 'react-router-dom'
import { useEffect } from 'react'
import SystemStatus from '../components/SystemStatus'
import { PlanTable, useTodayPlan } from '../components/TodayPlanTable'
import { signedMoney, tone } from '../lib/format'
import { useT } from '../lib/i18n'
import { canShowAccountData } from '../lib/loadState'
import { realizedOnEtDay } from '../lib/mini'
import { PLAN_DISCLAIMER } from '../lib/sessionData'
import { useStore } from '../lib/store'

/** /mini: a read-only, compact view for the JARVIS floating window (docs/team/jarvis-interface.md §11). Today's plan
 * rows (symbol, status, entry, stop, target), today's realized P&L and the system status, with no navigation, header or
 * footer and no action buttons. Laid out for 320–420 px. Loaded in a WebContentsView or BrowserWindow, never an iframe
 * (the site sends frame-ancestors 'none'). Uses the site's normal session. */
export default function Mini() {
  const t = useT()
  const store = useStore()
  const { view, today } = useTodayPlan()

  // The page has no header: name it for the window title and screen readers.
  useEffect(() => {
    const prev = document.title
    document.title = `TTT · ${t("Today's plan")}`
    return () => { document.title = prev }
  }, [t])

  const pnl = canShowAccountData(store) ? realizedOnEtDay(store.trades, today) : null

  return (
    <main className="mini">
      <Link to="/plan" style={{color:"inherit"}}>→ חזרה לתוכנית המלאה</Link><div className="mini-status"><SystemStatus compact /></div>

      <section className="mini-pnl" aria-label={t('Realized P&L today (New York day)')}>
        <span>{t('Realized P&L today (New York day)')}</span>
        <b className={pnl ? tone(pnl.pnl) : 'subtle'}>{pnl ? signedMoney(pnl.pnl) : t('Unavailable')}</b>
      </section>

      <section className="mini-plan" aria-labelledby="mini-plan-title">
        <h1 id="mini-plan-title" className="mini-title">{t("Today's plan")}{view && view.day !== today && <small className="subtle"> · <bdi>{view.day}</bdi></small>}</h1>
        <PlanTable view={view} />
        <p className="mini-note subtle">{t(PLAN_DISCLAIMER)}</p>
      </section>
    </main>
  )
}
