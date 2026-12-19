import { useEffect, useState } from 'react'
import { useT } from '../../lib/i18n'
import { isDemo } from '../../lib/data'
import { px } from '../../lib/format'
import type { EntryMarket } from '../../lib/stockOutlook'
import type { Draft, Policy } from '../../lib/research/engine'
import { analystCounts, analystLine } from '../../lib/analystCounts'
import { SERVER_WAIT_MS, withTimeout } from '../../lib/withTimeout'
import { entryCheck, fetchStockOutlook, type StockOutlook as OutlookData } from '../../lib/stockOutlook'


export default function StockOutlook({ symbol, draft, policy, market }: {
  symbol: string; draft: Draft | null; policy: Policy | null; market: EntryMarket | null
}) {
  const t = useT()
  const [result, setResult] = useState<{ data: OutlookData | null } | null>(null)
  useEffect(() => {
    if (isDemo) return
    let active = true
    withTimeout(fetchStockOutlook(symbol), SERVER_WAIT_MS).then(data => { if (active) setResult({ data }) })
      .catch(() => { if (active) setResult({ data: null }) })
    return () => { active = false }
  }, [symbol])
  const gate = entryCheck(draft, policy, isDemo ? null : market)
  const analysts = result?.data?.analysts
  const company = result?.data?.company
  const updateNeeded = gate.status === 'review' && !!company?.data && company.data.filed > (draft?.asOf.slice(0, 10) ?? '')
  return (
    <div className="az-proj stack">
      <div>
        <h3 className="az-sub-title">{t('Entry assessment')}</h3>
        <p><strong>{t(gate.status === 'missing' ? 'No entry signal: insufficient current evidence'
          : gate.status === 'wait' ? 'Do not enter under the saved conservative valuation'
          : gate.status === 'terms-missing' ? 'Do not enter yet: research checks are incomplete'
          : updateNeeded ? 'Do not enter yet: review the newer filing' : 'Price qualifies for further entry review')}</strong></p>
        {gate.status !== 'missing' && <p className="subtle">{t('USD close {p} on {d}; saved conservative fair value {v}.', { p: px(gate.close), d: gate.day, v: px(gate.threshold) })}</p>}
        {gate.status === 'missing' && <p className="subtle">{t('A recent USD close and a dated, documented valuation range are needed to assess entry.')}</p>}
        <p className="hint">{t('Analyst opinions and management outlook provide context; they do not trigger an entry or an order.')}</p>
      </div>
      <div>
        <h3 className="az-sub-title">{t('Analyst rating')}</h3>
        {isDemo ? <p className="subtle">{t('Live outlook is not available in demo mode.')}</p> : !result ? <p role="status">{t('Loading…')}</p>
          : result.data === null ? <p className="subtle">{t('No data')}</p>
          : !analysts?.data ? <p className="subtle">{t(analysts?.state === 'missing' ? 'No analyst rating was returned for this symbol.' : 'Analyst source unavailable.')}</p>
            : <>
              <p>{analystLine(analystCounts(analysts.data.counts), t)}</p>
              <p className="subtle">{t('Buyers include strong buy; sellers include strong sell.')}</p>
              <p className="hint">{analysts.data.provider === 'Finnhub' ? <a href="https://finnhub.io/docs/api/recommendation-trends" target="_blank" rel="noopener noreferrer">Finnhub · {analysts.data.period}</a> : <a href="https://site.financialmodelingprep.com/developer/docs/stable/grades-summary"  target="_blank" rel="noopener noreferrer">FMP</a>} · {t('Retrieved {d}', { d: analysts.data.retrieved.slice(0, 10) })} · {t('Individual rating dates are not provided.')}</p>
            </>}
      </div>
      <div>
        <h3 className="az-sub-title">{t('Company outlook from filings')}</h3>
        {isDemo ? <p className="subtle">{t('Live outlook is not available in demo mode.')}</p> : !result ? <p role="status">{t('Loading…')}</p>
          : result.data === null ? <p className="subtle">{t('No data')}</p>
          : !company?.data ? <p className="subtle">{t(company?.state === 'missing' ? 'No matching US earnings filing found.' : 'Official filing source unavailable.')}</p>
            : <>
              <p><a href={company.data.url} target="_blank" rel="noopener noreferrer">{t('Company earnings release or filing')}</a> · <bdi>{company.data.filed}</bdi> · SEC EDGAR</p>
              {company.data.table && <div className="table-scroll">
                <table className="az-table">
                  <caption>{t('Management guidance')} · <bdi>{company.data.table.period}</bdi></caption>
                  <thead><tr><th scope="col">{t('Metric')}</th><th scope="col">GAAP</th><th scope="col">{t('Non-GAAP')}</th></tr></thead>
                  <tbody>{company.data.table.rows.map((r, i) => <tr key={r.label + i}><th scope="row">{t(r.label)}</th>
                    <td data-label="GAAP"><bdi>{r.gaap}</bdi></td><td data-label={t('Non-GAAP')}><bdi>{r.adjusted}</bdi></td>
                  </tr>)}</tbody>
                </table>
              </div>}
              {company.data.excerpt && <p className="az-user-text" dir="auto" lang="en"><q>{company.data.excerpt}</q></p>}
              {!company.data.excerpt && !company.data.table && <p className="subtle">{t('No guidance was extracted. Open the original filing to check.')}</p>}
              <p className="hint">{t('Management outlook is forward-looking, not a reported result.')}</p>
            </>}
      </div>
    </div>
  )
}
