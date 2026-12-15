import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import SystemStatus, { StatusHeadline, useSystemBeat } from '../components/SystemStatus'
import { PlanTable, useTodayPlan } from '../components/TodayPlanTable'
import { openBlockReason } from '../components/PositionsTable'
import { isDemo, unconfiguredDeploy } from '../lib/data'
import { missingExitSince, openRiskCap, openRiskOver, startOfDay, startOfWeek } from '../lib/calc'
import { money } from '../lib/format'
import { useT } from '../lib/i18n'
import { etDay } from '../lib/marketClock'
import { canShowAccountData } from '../lib/loadState'
import { KIND_LABEL, loadSentAlerts, todayAlerts, WATCHDOG_TEXT, type AlertsRead } from '../lib/sentAlerts'
import { PLAN_DISCLAIMER } from '../lib/sessionData'
import { israelStamp, systemStatus } from '../lib/systemStatus'
import { useStore } from '../lib/store'

/** One card: a title, a link to the full screen, and its content. */
function Card({ id, title, to, link, children }: { id: string; title: string; to?: string; link?: string; children: ReactNode }) {
  return (
    <section className="card today-card" id={id} aria-labelledby={`${id}-title`}>
      <div className="card-head">
        <h2 className="card-title" id={`${id}-title`}>{title}</h2>
        {to && link && <Link className="today-link" to={to}>{link}</Link>}
      </div>
      {children}
    </section>
  )
}

function StatusCard() {
  const t = useT()
  const { beat, now, loaded, checkFailed, lastCheck } = useSystemBeat()
  const model = systemStatus({ beat, loaded, now, demo: isDemo, unconfigured: unconfiguredDeploy, checkFailed, lastCheck })
  return (
    <Card id="today-status" title={t('System status')}>
      <StatusHeadline model={model} />
      {model.kind === 'status' && (
        <details className="today-details">
          <summary>{t('Details')}</summary>
          <SystemStatus />
        </details>
      )}
    </Card>
  )
}

function PlanCard({ view, tradesToday, showTrades }: { view: ReturnType<typeof useTodayPlan>['view']; tradesToday: number; showTrades: boolean }) {
  const t = useT()
  return (
    <Card id="today-plan" title={t("Today's plan")} to="/plan" link={t('Open the full plan')}>
      <PlanTable view={view} max={5} />
      {showTrades && <p className="subtle">{t('Trades opened today')}: <b>{tradesToday}</b></p>}
      <p className="hint">{t(PLAN_DISCLAIMER)}</p>
    </Card>
  )
}

/** The same numbers as RiskPanel (risk management), without the bars. */
function RiskCard() {
  const t = useT()
  const store = useStore()
  if (!canShowAccountData(store)) {
    return (
      <Card id="today-risk" title={t('Open risk')} to="/risk" link={t('Open risk management')}>
        <p className="subtle">{t('Not checked: the account data did not load.')}</p>
      </Card>
    )
  }
  const { settings: s, usage: u, trades } = store
  const reason = openBlockReason(u)
  const cap = openRiskCap(u, s)
  const over = openRiskOver(u, s)
  const now = new Date()
  const missing = (n: number) => n > 0 && <div className="subtle risk-missing">{t('not including {n} without an exit price', { n })}</div>
  return (
    <Card id="today-risk" title={t('Open risk')} to="/risk" link={t('Open risk management')}>
      <div className="risk-list">
        <div className="risk-row"><span>{t('Open risk · {a}/{b} positions', { a: u.openCount, b: s.max_open_positions })}</span><b dir="ltr" className={over ? 'warn' : ''}>{money(u.openRisk)} / {money(cap)}</b></div>
        <div>
          <div className="risk-row"><span>{t('Daily loss · limit {v}%', { v: s.daily_loss_limit_pct })}</span><b dir="ltr">{money(u.dailyLoss)} / {money(u.dailyLimit)}</b></div>
          {missing(missingExitSince(trades, startOfDay(now)).length)}
        </div>
        <div>
          <div className="risk-row"><span>{t('Weekly loss · limit {v}%', { v: s.weekly_loss_limit_pct })}</span><b dir="ltr">{money(u.weeklyLoss)} / {money(u.weeklyLimit)}</b></div>
          {missing(missingExitSince(trades, startOfWeek(now)).length)}
        </div>
      </div>
      {over && <p className="warning block" role="alert">{t('Open risk is above the limit: {risk} of {limit}', { risk: money(u.openRisk), limit: money(cap) })}</p>}
      {reason && <p className="warning block">{t('{reason}: the app blocks opening positions', { reason: t(reason) })}</p>}
    </Card>
  )
}

/** Today's alerts. "Today" is the New York trading day of `now` (plan_alerts.trading_day), not the local day. */
export function AlertsCard({ read, now }: { read: AlertsRead | null; now: number }) {
  const t = useT()
  const day = read ? todayAlerts(read, etDay(now)) : null
  return (
    <Card id="today-alerts" title={t('Alerts today')} to="/alerts" link={t('All alerts')}>
      {read == null ? <p className="subtle">{t('Loading…')}</p>
        : read.state === 'demo' ? <p className="subtle">{t('Demo mode sends no alerts, so there is nothing to show here.')}</p>
          : read.state === 'denied' ? <p className="subtle">{t('No read access to the alerts yet. The database permission (migration alerts_read_policies) is not applied.')}</p>
            : read.state === 'error' || !day ? <p className="subtle">{t('Could not load the alerts.')}</p>
              : <>
                <p>{day.count === 0 ? t('No alerts today.') : day.count === 1 ? t('1 alert') : t('{n} alerts', { n: day.count })}</p>
                {day.latest.length > 0 && (
                  <ul className="today-alerts">
                    {day.latest.map(a => (
                      <li key={`${a.key}|${a.event}`}>
                        <bdi className="subtle">{a.sentAt ? israelStamp(a.sentAt, now) : '—'}</bdi> {t(KIND_LABEL[a.kind])}{a.symbol && <> · <span className="ticker">{a.symbol}</span></>}
                      </li>
                    ))}
                  </ul>
                )}
                {day.watchdog?.status && <p className="subtle">{t('Watchdog')}: {t(WATCHDOG_TEXT[day.watchdog.status])}</p>}
              </>}
    </Card>
  )
}

/** Reload the alerts on a plan refresh (a new view after the first one), not when the first view arrives: the mount
 * load covers that. */
export function alertsReloadNeeded(prev: unknown, next: unknown): boolean {
  return prev != null && next != null && next !== prev
}

/** "Today" (/today): one phone screen with what needs doing first: the system status (what to do when something is
 * wrong), today's plan, open risk and today's alerts. Read-only; each card links to its full screen. */
export default function Today() {
  const store = useStore()
  const { view, wall, tradesToday } = useTodayPlan()
  const [alerts, setAlerts] = useState<AlertsRead | null>(null)
  const prevView = useRef<unknown>(null)
  // Once on the first load; after that the alerts follow the plan's refreshes.
  useEffect(() => { loadSentAlerts().then(setAlerts) }, [])
  useEffect(() => {
    if (alertsReloadNeeded(prevView.current, view)) loadSentAlerts().then(setAlerts)
    prevView.current = view
  }, [view])

  return (
    <div className="stack today-page">
      <StatusCard />
      <PlanCard view={view} tradesToday={tradesToday} showTrades={canShowAccountData(store)} />
      <RiskCard />
      <AlertsCard read={alerts} now={wall} />
    </div>
  )
}
