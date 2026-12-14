import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import ScrollableTable from '../components/living/ScrollableTable'
import { px } from '../lib/format'
import { useLang } from '../lib/i18n'
import { STRATEGY_HE } from '../lib/planAlerts'
import { PLAN_STRATEGIES } from '../lib/planTypes'
import { KIND_LABEL, loadSentAlerts, type AlertsRead, type SentAlert, type WatchdogState } from '../lib/sentAlerts'
import { israelStamp } from '../lib/systemStatus'

const WATCHDOG_TEXT: Readonly<Record<string, string>> = Object.freeze({
  ok: 'OK: the service reports on time',
  silent: 'Alerting: the service stopped reporting',
  disconnected: 'Alerting: TWS is disconnected',
})

function Watchdog({ w, now }: { w: WatchdogState | null; now: number }) {
  const { t } = useLang()
  const at = (iso: string | null) => (iso ? israelStamp(iso, now) : '—')
  return (
    <section className="card alerts-watchdog">
      <div className="card-title">{t('Watchdog')}</div>
      {!w ? <p className="subtle">{t('No watchdog state to show.')}</p> : (
        <dl className="alerts-kv">
          <dt>{t('Status')}</dt><dd className={w.status === 'ok' ? 'positive' : w.status ? 'warn' : ''}>{w.status ? t(WATCHDOG_TEXT[w.status]) : t('Unknown')}{w.since && w.status !== 'ok' ? <> · {t('since {time}', { time: at(w.since) })}</> : null}</dd>
          <dt>{t('Last Telegram message')}</dt><dd><bdi>{at(w.lastSent)}</bdi></dd>
          <dt>{t('Last report from the service')}</dt><dd><bdi>{at(w.lastBeatAt)}</bdi></dd>
          <dt>{t('Last check')}</dt><dd><bdi>{at(w.checkedAt)}</bdi></dd>
        </dl>
      )}
      <p className="hint">{t('Times are Israel time.')}</p>
    </section>
  )
}

function AlertRow({ a, now }: { a: SentAlert; now: number }) {
  const { lang, t } = useLang()
  const strategy = a.strategy ? (lang === 'he' ? STRATEGY_HE[a.strategy] : PLAN_STRATEGIES[a.strategy].tag) : null
  const detail = a.kind === 'update' && a.value != null ? t('New entry {price}', { price: px(a.value) })
    : a.kind === 'loss' && a.value != null ? t('{pct}% of the limit', { pct: a.value })
      : null
  return (
    <tr>
      <td><bdi>{a.sentAt ? israelStamp(a.sentAt, now) : '—'}</bdi></td>
      <td>{t(KIND_LABEL[a.kind])}{detail && <small className="subtle"> · {detail}</small>}</td>
      <td>{a.symbol ? <span className="ticker">{a.symbol}</span> : '—'}</td>
      <td>{strategy ?? '—'}{a.side && <small className="subtle"> · {t(a.side === 'long' ? 'LONG' : 'SHORT')}</small>}</td>
    </tr>
  )
}

/** "Alerts sent" (/alerts): what the day-plan function sent to Telegram in the last 30 days, and the watchdog. */
export default function Alerts() {
  const { lang, t } = useLang()
  const [read, setRead] = useState<AlertsRead | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const load = useCallback(() => { setRead(null); setNow(Date.now()); loadSentAlerts().then(setRead) }, [])
  useEffect(() => { load() }, [load])
  const dayName = (d: string) => new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en-US', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))

  return (
    <div className="stack alerts-page">
      <p className="subtle">{t('Telegram alerts from Today’s plan, newest first. Each is a check of the course rules, not a recommendation. Kept for 30 days.')} <Link to="/plan">{t("Today's plan")}</Link></p>
      {read == null ? <div className="card"><p className="subtle">{t('Loading…')}</p></div>
        : read.state === 'demo' ? <div className="card empty">{t('Demo mode sends no alerts, so there is nothing to show here.')}</div>
          : read.state === 'denied' ? <div className="card empty">{t('No read access to the alerts yet. The database permission (migration alerts_read_policies) is not applied.')}</div>
            : read.state === 'error' ? <div className="card empty">{t('Could not load the alerts.')} <button type="button" className="btn sm secondary" onClick={load}>{t('Try again')}</button></div>
              : <>
                <Watchdog w={read.watchdog} now={now} />
                {read.days.length === 0 ? (
                  <div className="card empty">{t('No alerts in the last 30 days. If you expected some, the read permission (migration alerts_read_policies) may not be applied yet.')}</div>
                ) : read.days.map(d => (
                  <section key={d.day} className="card table-card alerts-day">
                    <div className="card-head">
                      <div className="card-title">{dayName(d.day)}</div>
                      <span className="subtle">{d.alerts.length === 1 ? t('1 alert') : t('{n} alerts', { n: d.alerts.length })}{d.messages > 0 && <> · {d.messages === 1 ? t('1 Telegram message') : t('{n} Telegram messages', { n: d.messages })}</>}</span>
                    </div>
                    {d.alerts.length > 0 && (
                      <ScrollableTable label={dayName(d.day)} style={{ marginTop: 12 }}>
                        <table>
                          <thead><tr><th>{t('Time (Israel)')}</th><th>{t('Alert')}</th><th>{t('Symbol')}</th><th>{t('Strategy')}</th></tr></thead>
                          <tbody>{d.alerts.map(a => <AlertRow key={`${a.key}|${a.event}`} a={a} now={now} />)}</tbody>
                        </table>
                      </ScrollableTable>
                    )}
                  </section>
                ))}
              </>}
    </div>
  )
}
