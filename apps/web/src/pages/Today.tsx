import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import SystemStatus, { StatusHeadline, useSystemBeat } from '../components/SystemStatus'
import { useTodayPlan } from '../components/TodayPlanTable'
import Icon from '../components/Icon'
import TradingWordmark from '../components/living/TradingWordmark'
import { DashHero, KpiTiles, PlanTasks, Ring, WeekBars } from '../components/today/TodayDash'
import { openBlockReason } from '../components/PositionsTable'
import { isDemo, unconfiguredDeploy } from '../lib/data'
import { missingExitSince, openRiskCap, openRiskOver, startOfDay, startOfWeek, tradeStats } from '../lib/calc'
import { money, pct } from '../lib/format'
import { useT } from '../lib/i18n'
import { etDay } from '../lib/marketClock'
import { canShowAccountData } from '../lib/loadState'
import { KIND_LABEL, loadSentAlerts, todayAlerts, WATCHDOG_TEXT, type AlertsRead } from '../lib/sentAlerts'
import { DAILY_TRADE_LIMIT } from '../lib/planRisk'
import { PLAN_DISCLAIMER } from '../lib/sessionData'
import { greetingKey, pnlWave, resultBars, ringShare, weekBars } from '../lib/todayDash'
import { israelStamp, systemStatus } from '../lib/systemStatus'
import { useStore } from '../lib/store'

/** One glass card: an icon, a title, a link to the full screen, and its content. */
function Card({ id, title, icon, to, link, wide, children }: { id: string; title: string; icon: string; to?: string; link?: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`card today-card${wide ? ' wide' : ''}`} id={id} aria-labelledby={`${id}-title`}>
      <div className="card-head">
        <h2 className="card-title" id={`${id}-title`}><span className="dash-ico" aria-hidden="true"><Icon name={icon} size={17} /></span>{title}</h2>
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
    <Card id="today-status" title={t('System status')} icon="settings" wide>
      <span className="dash-bot" aria-hidden="true"><Icon name="settings" size={30} /></span>
      <div className="dash-bubble">
      <StatusHeadline model={model} />
      {model.kind === 'status' && (
        <details className="today-details">
          <summary>{t('Details')}</summary>
          <SystemStatus />
        </details>
      )}
      </div>
    </Card>
  )
}

function PlanCard({ view, tradesToday, showTrades }: { view: ReturnType<typeof useTodayPlan>['view']; tradesToday: number; showTrades: boolean }) {
  const t = useT()
  return (
    <Card id="today-plan" title={t("Today's plan")} icon="plan" to="/plan" link={t('Open the full plan')}>
      <PlanTasks view={view} max={5} />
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
      <Card id="today-risk" title={t('Open risk')} icon="risk" to="/risk" link={t('Open risk management')}>
        <Ring share={null}><b>—</b><small>{t('Open risk used')}</small></Ring>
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
  const share = ringShare(u.openRisk, cap)
  return (
    <Card id="today-risk" title={t('Open risk')} icon="risk" to="/risk" link={t('Open risk management')}>
      <Ring share={share}><b dir="ltr">{share == null ? '—' : pct(share, 0)}</b><small>{t('Open risk used')}</small></Ring>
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
      <WeekBars bars={weekBars(trades, now.getTime())} />
    </Card>
  )
}

/** Today's alerts. "Today" is the New York trading day of `now` (plan_alerts.trading_day), not the local day. */
export function AlertsCard({ read, now }: { read: AlertsRead | null; now: number }) {
  const t = useT()
  const day = read ? todayAlerts(read, etDay(now)) : null
  return (
    <Card id="today-alerts" title={t('Alerts today')} icon="hot" to="/alerts" link={t('All alerts')}>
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

/** The last card: a wide button to the full plan. */
function FocusCard() {
  const t = useT()
  return (
    <section className="card today-card dash-go" aria-labelledby="today-go-title">
      <div className="card-head"><h2 className="card-title" id="today-go-title"><span className="dash-ico" aria-hidden="true"><Icon name="analyze" size={17} /></span>{t('Full plan')}</h2></div>
      <span className="dash-nebula" aria-hidden="true" />
      <p className="subtle">{t('Every row, entry, stop and target for today.')}</p>
      <Link className="dash-go-btn" to="/plan"><span aria-hidden="true">▶</span>{t('Open the full plan')}</Link>
    </section>
  )
}

/** "Today" (/today): the day at a glance, laid out as Yarin's reference dashboard: a greeting with today's focus and
 * the TTT lockup, four number tiles, today's plan beside open risk, the system status in the wide card, then today's alerts
 * beside a button to the full plan. Each card links to its full screen. Read-only. */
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
  const account = canShowAccountData(store)
  const stats = account ? tradeStats(store.trades) : null

  return (
    <div className="stack today-page">
      <DashHero greeting={greetingKey(wall)} focus={account ? { done: tradesToday, max: DAILY_TRADE_LIMIT } : null} stage={<TradingWordmark alt="" eager />} />
      <KpiTiles
        plans={view ? miniCount(view) : null}
        tradesToday={account ? tradesToday : null}
        net={stats ? stats.net : null}
        winRate={stats && stats.closed > 0 ? stats.winRate : null}
        wave={account ? pnlWave(store.trades, 14, wall) : null}
        results={account ? resultBars(store.trades, 8) : null}
        weekTrades={account ? weekBars(store.trades, wall).map(b => b.n) : null} />
      <div className="dash-pair">
        <PlanCard view={view} tradesToday={tradesToday} showTrades={account} />
        <RiskCard />
      </div>
      <StatusCard />
      <div className="dash-pair">
        <AlertsCard read={alerts} now={wall} />
        <FocusCard />
      </div>
    </div>
  )
}

/** Rows in today's plan, as the plan page counts them. */
function miniCount(view: NonNullable<ReturnType<typeof useTodayPlan>['view']>): number {
  return view.rows?.length ?? 0
}
