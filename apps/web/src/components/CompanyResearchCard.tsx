import { useT } from '../lib/i18n'
import { annualRevenueGrowth, type MarketData } from '../lib/market'
import { pct, num2 } from '../lib/format'

/** Deterministic research: no model requests, credentials or generated claims. */
export default function CompanyResearchCard({ symbol, data }: { symbol: string; data: MarketData }) {
  const t = useT()
  const latest = [...data.years].sort((a, b) => (b.periodEnd ?? b.year).localeCompare(a.periodEnd ?? a.year))[0]
  const growth = annualRevenueGrowth(data.years)
  const margin = latest?.revenue != null && latest.revenue > 0 && latest.netIncome != null ? latest.netIncome / latest.revenue : null
  const website = (() => { try { const u = new URL(data.profile?.website ?? ''); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null } })()
  const sources = [...new Map((data.filings?.years ?? data.years).flatMap(y => y.sources ?? []).map(s => [s.url, s])).values()]
  const number = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 })
  return <article className="card company-research-card">
    <div className="card-head"><div><h2 className="card-title">{t('Company research')}</h2><p className="subtle">{t('Reports and transparent calculations. No AI account required.')}</p></div><span className="tag">{t('Without AI')}</span></div>
    <h3>{data.profile?.name ?? symbol}</h3>
    {data.profile?.description ? <p>{data.profile.description}</p> : <p className="subtle">{t('Business description is unavailable from the data source.')}</p>}
    <p className="subtle">{[data.profile?.sector, data.profile?.industry, data.profile?.exchange].filter(Boolean).join(' · ')}</p>
    {latest ? <>
      <p className="subtle">{t('Reporting period')}: {latest.periodEnd ?? latest.year} · {t('Currency')}: {latest.currency ?? t('Not reported')}</p>
      <dl className="kv">
        <dt>{t('Revenue')}</dt><dd>{number(latest.revenue)}</dd>
        <dt>{t('Net income')}</dt><dd>{number(latest.netIncome)}</dd>
        <dt>EPS</dt><dd>{num2(latest.eps)}</dd>
        <dt>{t('Annual revenue growth')}</dt><dd>{growth == null ? '—' : pct(growth, 1)}</dd>
        <dt>{t('Net profit margin')}</dt><dd>{margin == null ? '—' : pct(margin, 1)}</dd>
      </dl>
      <p className="subtle">{t('Growth compares consecutive annual periods in the same currency. Net margin is net income divided by revenue.')}</p>
    </> : <div className="risk-note">{t('Annual financial reports are unavailable. No figures or conclusions are generated in their place.')}</div>}
    <section><h3>{t('Sources and reports')}</h3><ul className="signals">
      {website && <li><a href={website} target="_blank" rel="noopener noreferrer">{t('Company website')}</a></li>}
      {data.filings && <li><a href={data.filings.url} target="_blank" rel="noopener noreferrer">{t('SEC company filings')}</a></li>}
      {sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{t('Official filing')} · {s.filed}</a></li>)}
      <li><a href={`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(symbol)}`} target="_blank" rel="noopener noreferrer">{t('Search SEC reports by ticker')}</a></li>
    </ul><p className="subtle">{t('Search links are starting points; verify the company and reporting date before using a document.')}</p></section>
    <details><summary>{t('Data availability')}</summary><p>{t('Data source')}: {[...new Set(Object.values(data.dataSources ?? {}))].join(' · ') || t('Data unavailable')}</p><p>{t('Updated')}: {new Date(data.fetchedAt).toLocaleString()}</p>{Object.keys(data.errors).length > 0 && <p className="subtle">{t('Unavailable sections')}: {Object.keys(data.errors).join(', ')}</p>}</details>
    <p className="subtle">{t('This view organizes reported data; it does not generate news summaries, forecasts or buy recommendations.')}</p>
  </article>
}
