import { useState } from 'react'
import { compact } from '../../lib/format'
import { useLang, useT } from '../../lib/i18n'
import { safeUrl, type CompanyData, type Fact, type Quote } from '../../lib/research/engine'
import { loadCompany } from '../../lib/research/api'

export const METRIC_LABEL: Record<string, string> = {
  revenue: 'Annual revenue', netIncome: 'Annual net income', operatingCash: 'Operating cash flow (annual)',
  cash: 'Cash and equivalents', assets: 'Total assets', liabilities: 'Total liabilities',
}

/** Calendar day in the UI language (UTC, as filed). Missing → null so callers show a reason, not a dash. */
export function useDay() {
  const { lang } = useLang()
  return (v: string | null | undefined) => (v ? new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(v)) : '—')
}

/** Figures from SEC filings (Edge Function `research`): each with its period, filing date, form and a link to the
 * filing. Shared by /research (fills the draft) and /analyze (reported data). */
export default function CompanyFacts({ company: c, quote: q, savedClose, onRefresh, showHead = true }: {
  company: CompanyData
  quote: Quote | null
  savedClose?: {symbol:string;close:number;day:string}|null
  /** With a handler, a refresh button reloads the filings and hands the new payload over. */
  onRefresh?(p: Awaited<ReturnType<typeof loadCompany>>): void
  showHead?: boolean
}) {
  const t = useT()
  const day = useDay()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  return (
    <section className="company-facts" aria-label={t('Reported company data')}>
      {(showHead || onRefresh) && (
        <div className="card-head" style={{ padding: 0 }}>
          {showHead ? (
            <div>
              <div className="eyebrow">{c.provider} · {t('reported data')}</div>
              <div className="card-title" dir="auto">{c.name} <span className="ticker" dir="ltr">{c.ticker}</span></div>
              <div className="subtle">{c.exchange}{c.industry ? ` · ${c.industry}` : ''}</div>
            </div>
          ) : <div className="eyebrow">{c.provider} · {t('reported data')}</div>}
          {onRefresh && (
            <button type="button" className="btn sm secondary" disabled={busy} onClick={async () => {
              setBusy(true); setErr(null)
              try { onRefresh(await loadCompany(c)) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
            }}>{busy ? t('Loading…') : t('Refresh data')}</button>
          )}
        </div>
      )}
      {err && <div className="risk-note danger">{t(err)} {t('Earlier data was not replaced.')}</div>}
      <div className="facts-grid">
        {Object.entries(c.metrics).map(([k, f]) => <FactBox key={k} label={METRIC_LABEL[k] ?? k} f={f} day={day} />)}
      </div>
      <div className="subtle facts-note">
        <p>{t('Retrieved from the filings source: {d}. Figures may refer to different periods; each shows its period and filing date. Liabilities are not necessarily financial debt.', { d: day(c.retrievedAt) })}</p>
        <p>
          {q?.available
            ? t('{kind} price from {p}: ${price} · {d}. Not real-time.', { kind: q.kind === 'end_of_day' ? t('Closing') : t('Delayed'), p: q.provider ?? '', price: q.price ?? '', d: new Date(q.asOf!).toLocaleString() })
            : savedClose && savedClose.symbol===c.ticker ? <bdi>IBKR · {t('Closing')} · ${savedClose.close.toFixed(2)} · {savedClose.day}</bdi>
            : t(q?.message || 'Share price is not part of SEC filings. Enter the price and its date manually.')}
        </p>
        {c.warnings.map(w => <p key={w} className="negative"><span aria-hidden="true">! </span>{t(w)}</p>)}
      </div>
    </section>
  )
}

function FactBox({ label, f, day }: { label: string; f: Fact | null; day: (v: string | null) => string }) {
  const t = useT()
  const src = f?.source ? safeUrl(f.source) : null
  return (
    <div className="fact">
      <span>{t(label)}</span>
      <strong dir="ltr" className="az-num">{f && Number.isFinite(f.value) ? `$${compact(f.value)}` : t('Not available')}</strong>
      {f ? (
        <>
          <small>{f.kind === 'annual' ? t('Fiscal year ended {d}', { d: day(f.periodEnd) }) : t('As of {d}', { d: day(f.periodEnd) })}</small>
          <small>{t('Filed {d} · {form}', { d: day(f.filed), form: f.form })}</small>
          {src && <a href={src} target="_blank" rel="noopener noreferrer">{t('Open source')}</a>}
        </>
      ) : <small>{t('No matching USD filing found')}</small>}
    </div>
  )
}
