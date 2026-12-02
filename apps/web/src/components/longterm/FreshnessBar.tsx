import { useT, useLang } from '../../lib/i18n'
import { ISRAEL_ZONE } from '../../lib/marketClock'
import type { Freshness, LtData } from '../../lib/ltApi'

/** lt_jobs names in words (spec §2.4 modes); an unknown name is shown as is. */
const JOB_TEXT: Record<string, string> = {
  universe: 'the universe list', facts: 'the SEC data', build: 'the data build', price_plan: 'the price plan', prices: 'the closing prices',
  digest: 'the weekly digest', setup_check: 'the setup check', metrics: 'the metrics', refresh: 'the one-symbol fetch',
}

/** Data freshness (spec §5): companies with SEC data, the price day (New York) and update time (Israel), the universe
 * and N-PORT dates and the calendar coverage. Prices turn amber at 3–10 sessions old and red beyond. */
export default function FreshnessBar({ fresh, data }: { fresh: Freshness | null; data: LtData | null }) {
  const t = useT()
  const { lang } = useLang()
  const loc = lang === 'he' ? 'he-IL' : 'en-US'
  const israel = (iso: string | null) => (iso ? new Date(iso).toLocaleString(loc, { timeZone: ISRAEL_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
  const day = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(loc, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }) : '—')

  if (!data || !fresh) return <div className="lt-fresh" aria-busy="true"><span className="subtle">{t('Loading…')}</span></div>
  if (data.missing) return <div className="lt-fresh red" role="status"><span>{t(data.missing.key, data.missing.vars)}</span></div>

  const none = !fresh.universe
  return (
    <div className={`lt-fresh ${fresh.priceTone}`} role="status">
      {none ? (
        <span>{t('No market data collected yet. The plan, the calculator, Top 10 and tracking work without it.')}</span>
      ) : (
        <>
          <span>{t('{n} of {m} companies with SEC data', { n: fresh.facts ?? 0, m: fresh.universe ?? 0 })}</span>
          {fresh.building && <span className="lt-fresh-build">{t('Building data: {n} of {m}', { n: fresh.facts ?? 0, m: fresh.universe ?? 0 })}</span>}
        </>
      )}
      <span className={`lt-fresh-price ${fresh.priceTone}`}>
        {!fresh.priceDay ? t('No closing prices yet')
          : !fresh.priceAge ? t('Prices from {d} (New York) · latest session', { d: day(fresh.priceDay) })
            : fresh.priceAge === 1 ? t('Prices from {d} (New York) · one session old', { d: day(fresh.priceDay) })
              : t('Prices from {d} (New York) · {n} sessions old', { d: day(fresh.priceDay), n: fresh.priceAge })}
      </span>
      {fresh.metricsAt && <span>{t('Updated {at} Israel time', { at: israel(fresh.metricsAt) })}</span>}
      {fresh.universeAt && <span>{t('Universe {d}', { d: israel(fresh.universeAt) })}</span>}
      {fresh.nportAsOf && <span>{t('QQQ holdings (N-PORT) as of {d}', { d: day(fresh.nportAsOf) })}</span>}
      {!fresh.covered && <span className="warn">{t('The market calendar covers 2026–2027 only; other years count weekdays as sessions.')}</span>}
      {fresh.failed.length > 0 && <span className="warn">{t('Last run failed: {jobs}', { jobs: fresh.failed.map(j => t(JOB_TEXT[j] ?? j)).join(', ') })}</span>}
    </div>
  )
}
