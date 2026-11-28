import { useState } from 'react'
import { isDemo } from '../lib/data'
import { useT } from '../lib/i18n'
import { fetchCompanyResearch, type CompanyResearchPoint, type CompanyResearchResult, type MarketData } from '../lib/market'

/** Public company research only. Portfolio balances and risk settings are never sent. */
export default function CompanyResearchCard({ symbol, data }: { symbol: string; data: MarketData }) {
  const t = useT()
  const [hint, setHint] = useState('')
  const [result, setResult] = useState<CompanyResearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run() {
    setLoading(true); setError(null)
    const key = `tradepilot-company-research-v1-${symbol}-${hint.trim()}`
    try {
      let cached: CompanyResearchResult | null = null
      try { const raw = sessionStorage.getItem(key); if (raw) cached = JSON.parse(raw) as CompanyResearchResult } catch { /* cache is optional */ }
      if (cached && Date.now() - Date.parse(cached.generatedAt) < 6 * 3600000) { setResult(cached); return }
      const report = await fetchCompanyResearch(symbol, hint.trim(), {
        profile: data.profile && { name: data.profile.name, sector: data.profile.sector, industry: data.profile.industry, website: data.profile.website, currency: data.profile.currency },
        annual: data.years, filings: data.filings,
        dataQuality: { fetchedAt: data.fetchedAt, dataSources: data.dataSources, unavailable: Object.keys(data.errors), hasPriceHistory: data.bars.length > 0 },
      })
      setResult(report)
      try { sessionStorage.setItem(key, JSON.stringify(report)) } catch { /* optional */ }
    } catch (e) { setError((e as Error).message) } finally { setLoading(false) }
  }
  const points = (items: CompanyResearchPoint[]) => <ul className="signals">{items.map((point, i) => <li key={i}>{point.text}<div className="subtle">{point.asOf ?? t('Date unavailable')} · <a href={point.sourceUrl} target="_blank" rel="noopener noreferrer">{t('Source')}</a></div></li>)}</ul>
  const report = result?.report
  return <article className="card company-research-card">
    <div className="card-head"><div><h2 className="card-title">{t('Company research')}</h2><p className="subtle">{t('Business, financial reports and news — independent of the price chart.')}</p></div></div>
    <div className="company-research-form">
      <label className="field"><span>{t('Company name or exchange (optional)')}</span><input value={hint} onChange={e => { setHint(e.target.value); setResult(null) }} disabled={loading} maxLength={160} placeholder={data.profile?.name ?? t('Helps verify the right company')} /></label>
      <button type="button" className="btn" onClick={run} disabled={loading || isDemo}>{loading ? t('Researching the company…') : t('Research company')}</button>
    </div>
    {isDemo && <p className="subtle">{t('Company research needs a connected account. Demo values are never sent to AI.')}</p>}
    <p className="subtle">{t('AI research runs only when requested and uses your existing provider account.')}</p>
    {error && <div role="alert" className="risk-note danger">{t(error)}</div>}
    {report && <div className="company-report">
      <h3>{report.companyName || symbol}</h3>
      {report.business && <p>{report.business}</p>}
      {report.facts.length > 0 && <section><h3>{t('Reported facts')}</h3>{points(report.facts)}</section>}
      {report.assessments.length > 0 && <section><h3>{t('Assessments and growth drivers')}</h3><ul className="signals">{report.assessments.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      {report.risks.length > 0 && <section><h3>{t('Risks')}</h3><ul className="signals">{report.risks.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      {report.news.length > 0 && <section><h3>{t('Dated news')}</h3>{points(report.news)}</section>}
      {report.missingData.length > 0 && <section className="risk-note"><h3>{t('Missing or unverified information')}</h3><ul>{report.missingData.map((x, i) => <li key={i}>{x}</li>)}</ul></section>}
      <details><summary>{t('Sources and update time')}</summary><p className="subtle">{new Date(result.generatedAt).toLocaleString()} · {result.model}</p><ul>{result.sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></li>)}</ul></details>
    </div>}
  </article>
}
