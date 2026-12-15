import { useState } from 'react'
import { useT } from '../../lib/i18n'
import { compact, num2, pct } from '../../lib/format'
import { annualRevenueGrowth, explainDataErrors, type Fundamentals, type MarketData } from '../../lib/market'
import type { Bias } from '../../lib/indicators'
import { loadCompany, searchCompany, type CompanyHit } from '../../lib/research/api'
import { reportedGroups, type Figure } from '../../lib/analyzeView'
import CompanyFacts from './CompanyFacts'
import { LabelTerm } from '../Term'
import { Missing, SourceTag } from './Section'

type Sec = { state: 'idle' } | { state: 'loading' } | { state: 'error'; reason: string } | { state: 'ok'; payload: Awaited<ReturnType<typeof loadCompany>> }

function fmtFigure(f: Figure): string {
  const v = f.value!
  switch (f.fmt) {
    case 'usd': return f.currency && f.currency !== 'USD' ? `${compact(v)} ${f.currency}` : `$${compact(v)}`
    case 'pct': return pct(v, 1)
    case 'eps': return f.currency && f.currency !== 'USD' ? `${num2(v)} ${f.currency}` : num2(v)
    default: return num2(v, f.label === 'Debt / equity' || f.label === 'Current ratio' ? 2 : 1)
  }
}

function FigureRow({ f }: { f: Figure }) {
  const t = useT()
  return (
    <div className="az-fig">
      <dt><LabelTerm label={f.label} /></dt>
      <dd>
        {f.value == null ? <Missing reason={f.missing} /> : <b className={`az-num${f.value < 0 ? ' negative' : ''}`} dir="ltr">{fmtFigure(f)}</b>}
        <small className="az-basis">
          {t(f.basis)}{f.period && <> · <bdi>{f.period}</bdi></>}
        </small>
        {f.value != null && <SourceTag source={f.source} url={f.url}>{f.how && <> · {t(f.how)}</>}</SourceTag>}
      </dd>
    </div>
  )
}

/** Fixed-threshold readings that were on the old fundamentals card (P/E under 15 is "low", and so on). Kept as is,
 * labelled as readings, not rules. */
function fundamentalNotes(f: Fundamentals, growth: number | null): { key: string; vars?: Record<string, string>; bias: Bias }[] {
  const out: { key: string; vars?: Record<string, string>; bias: Bias }[] = []
  if (f.pe != null) out.push(f.pe <= 0 ? { key: 'Negative earnings (no meaningful P/E)', bias: 'bearish' } : f.pe < 15 ? { key: 'P/E {v}: low valuation', vars: { v: f.pe.toFixed(1) }, bias: 'bullish' } : f.pe > 35 ? { key: 'P/E {v}: high valuation, needs strong growth', vars: { v: f.pe.toFixed(1) }, bias: 'bearish' } : { key: 'P/E {v}: moderate valuation', vars: { v: f.pe.toFixed(1) }, bias: 'neutral' })
  if (f.netMargin != null) out.push(f.netMargin >= 0.15 ? { key: 'Net margin {v}: highly profitable', vars: { v: pct(f.netMargin, 1) }, bias: 'bullish' } : f.netMargin < 0 ? { key: 'Net margin {v}: losing money', vars: { v: pct(f.netMargin, 1) }, bias: 'bearish' } : { key: 'Net margin {v}', vars: { v: pct(f.netMargin, 1) }, bias: 'neutral' })
  if (growth != null) out.push(growth >= 0.1 ? { key: 'Revenue grew {v} last year', vars: { v: pct(growth, 1) }, bias: 'bullish' } : growth < 0 ? { key: 'Revenue shrank {v} last year', vars: { v: pct(Math.abs(growth), 1) }, bias: 'bearish' } : { key: 'Revenue grew {v} last year', vars: { v: pct(growth, 1) }, bias: 'neutral' })
  if (f.roe != null) out.push(f.roe >= 0.15 ? { key: 'Return on equity {v}: efficient use of capital', vars: { v: pct(f.roe, 1) }, bias: 'bullish' } : { key: 'Return on equity {v}', vars: { v: pct(f.roe, 1) }, bias: f.roe < 0 ? 'bearish' : 'neutral' })
  if (f.debtToEquity != null && f.debtToEquity > 2) out.push({ key: 'Debt/equity {v}: heavily leveraged', vars: { v: f.debtToEquity.toFixed(2) }, bias: 'bearish' })
  if (f.currentRatio != null && f.currentRatio < 1) out.push({ key: 'Current ratio {v}: short-term liabilities exceed current assets', vars: { v: f.currentRatio.toFixed(2) }, bias: 'bearish' })
  return out
}

/** Official filings for this symbol from the company list (SEC), loaded only on request (it costs two calls). */
function SecFacts({ symbol, hit }: { symbol: string; hit: CompanyHit | null }) {
  const t = useT()
  const [sec, setSec] = useState<Sec>({ state: 'idle' })
  async function load() {
    setSec({ state: 'loading' })
    try {
      const h = hit ?? (await searchCompany(symbol)).find(x => x.ticker.toUpperCase() === symbol.toUpperCase())
      if (!h) { setSec({ state: 'error', reason: 'No SEC-registered company was found for this symbol (funds and many foreign listings have none).' }); return }
      setSec({ state: 'ok', payload: await loadCompany(h) })
    } catch (e) { setSec({ state: 'error', reason: (e as Error).message }) }
  }
  if (sec.state === 'ok') return <CompanyFacts company={sec.payload.company} quote={sec.payload.quote} showHead={false} onRefresh={p => setSec({ state: 'ok', payload: p })} />
  return (
    <div className="az-sec-facts">
      <p className="subtle">{t('Cash flow, cash, assets and liabilities from the latest SEC filings, each with its period, filing date and link.')}</p>
      <button type="button" className="btn secondary" disabled={sec.state === 'loading'} onClick={load}>{sec.state === 'loading' ? t('Loading…') : t('Load figures from SEC filings')}</button>
      {sec.state === 'error' && <p className="az-reason" role="alert"><span aria-hidden="true">! </span>{t(sec.reason)}</p>}
    </div>
  )
}

/** Section 3: what the company reported, in groups, a source beside every figure. Merges the old company research
 * card, the fundamentals card and the research page's SEC facts. With no market data the reason is shown and the
 * SEC filings and search links still work. */
export default function ReportedData({ symbol, data, failedReason, hit }: { symbol: string; data: MarketData | null; failedReason: string | null; hit: CompanyHit | null }) {
  const t = useT()
  const groups = data ? reportedGroups(data) : []
  const years = data?.years ?? []
  const notes = data?.fundamentals ? fundamentalNotes(data.fundamentals, annualRevenueGrowth(years)) : []
  const website = (() => { try { const u = new URL(data?.profile?.website ?? ''); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null } })()
  const sources = [...new Map((data?.filings?.years ?? years).flatMap(y => y.sources ?? []).map(s => [s.url, s])).values()]
  const errs = data ? Object.keys(data.errors) : []
  return (
    <div className="az-reported">
      {!data && failedReason && <p className="az-reason"><span aria-hidden="true">! </span>{t('Market data could not be loaded, so the provider figures are not shown.')} {t('Reason')}: {t(failedReason)}</p>}
      {groups.map(g => (
        <section key={g.id} className="az-group" aria-label={t(g.title)}>
          <h3 className="az-sub-title">{t(g.title)}</h3>
          <dl className="az-figs">{g.figures.map(f => <FigureRow key={f.label} f={f} />)}</dl>
        </section>
      ))}

      {years.length > 0 && (
        <details className="lt-details">
          <summary>{t('Annual reports by year')}</summary>
          <table className="az-table">
            <thead><tr><th>{t('Period end')}</th><th>{t('Currency')}</th><th className="num">{t('Revenue')}</th><th className="num">{t('Net income')}</th><th className="num">EPS</th></tr></thead>
            <tbody>{[...years].reverse().map(y => {
              const cur = y.currency ?? data?.profile?.currency ?? null
              const cell = (v: number | null, f: (n: number) => string) => v == null ? <Missing reason="Not in this report" short /> : <bdi className={v < 0 ? 'negative' : ''}>{f(v)}</bdi>
              return (
                <tr key={y.periodEnd ?? y.year}>
                  <td data-label={t('Period end')}><bdi>{y.periodEnd ?? y.year}</bdi></td>
                  <td data-label={t('Currency')}>{cur ?? t('Not reported')}</td>
                  <td data-label={t('Revenue')} className="num az-num">{cell(y.revenue, compact)}</td>
                  <td data-label={t('Net income')} className="num az-num">{cell(y.netIncome, compact)}</td>
                  <td data-label="EPS" className="num az-num">{cell(y.eps, n => num2(n))}</td>
                </tr>
              )
            })}</tbody>
          </table>
          <p className="hint">{t('Source')}: <bdi>{data?.dataSources?.income ?? t('Not named by the provider')}</bdi>{data?.filings && <> · SEC EDGAR</>}</p>
        </details>
      )}

      <details className="lt-details">
        <summary>{t('SEC filings: cash flow, cash, assets, liabilities')}</summary>
        <SecFacts symbol={symbol} hit={hit} />
      </details>

      {notes.length > 0 && (
        <details className="lt-details">
          <summary>{t('Quick readings by fixed thresholds')}</summary>
          <p className="hint">{t('Fixed display thresholds (for example P/E under 15 reads as low). Not your strategy rules and not advice.')}</p>
          <ul className="signals">{notes.map((n, i) => <li key={i} className={n.bias}>{t(n.key, n.vars)}</li>)}</ul>
        </details>
      )}

      <section id="az-news" className="az-group az-news" aria-label={t('Sources and reports')}>
        <h3 className="az-sub-title">{t('Sources and reports')}</h3>
        <ul className="signals">
          {website && <li><a href={website} target="_blank" rel="noopener noreferrer">{t('Company website')}</a></li>}
          {data?.filings && <li><a href={data.filings.url} target="_blank" rel="noopener noreferrer">{t('SEC company filings')}</a></li>}
          {sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{t('Official filing')} · <bdi>{s.filed}</bdi></a></li>)}
          <li><a href={`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(symbol)}`} target="_blank" rel="noopener noreferrer">{t('Search SEC reports by ticker')}</a></li>
        </ul>
        <p className="hint">{t('Search links are starting points; verify the company and reporting date before using a document.')} {t('No news summaries are generated here.')}</p>
      </section>

      {errs.length > 0 && (
        <p className="az-reason"><span aria-hidden="true">! </span>{t('Some data was unavailable: {list}', { list: errs.join(', ') })}{explainDataErrors(data!.errors) ? ` · ${t(explainDataErrors(data!.errors)!)}` : ''}</p>
      )}
    </div>
  )
}
