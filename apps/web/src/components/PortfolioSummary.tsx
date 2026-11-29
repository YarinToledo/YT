import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { useT } from '../lib/i18n'
import { fetchQuotes, type Quote } from '../lib/market'
import { portfolioSnapshot, type Horizon } from '../lib/portfolio'
import { money, pct, px, qty, signedMoney, signedPct, tone, dateTime } from '../lib/format'
import { isDemo } from '../lib/data'

export default function PortfolioSummary() {
  const { trades, settings, updateTrade, capital, cashFlows } = useStore()
  const t = useT()
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(Date.now())
  const symbols = [...new Set(trades.filter(tr => tr.status === 'OPEN' && tr.direction === 'LONG').map(tr => tr.symbol))].sort().join(',')
  useEffect(() => {
    let alive = true
    setQuotes({}); setError(null); setBusy(true)
    fetchQuotes(symbols ? symbols.split(',') : []).then(q => { if (alive) { setQuotes(q); setTick(Date.now()) } }).catch(() => { if (alive) setError(t('Prices are unavailable. Allocation uses entry costs.')) }).finally(() => { if (alive) setBusy(false) })
    return () => { alive = false }
  }, [symbols, t])
  useEffect(() => { const id = window.setInterval(() => setTick(Date.now()), 60000); return () => clearInterval(id) }, [])
  const s = useMemo(() => portfolioSnapshot(trades, capital, quotes, tick), [trades, capital, quotes, tick])
  async function refresh() {
    setBusy(true); setError(null)
    try { setQuotes(await fetchQuotes(symbols ? symbols.split(',') : [], true)); setTick(Date.now()) }
    catch { setError(t('Prices are unavailable. Allocation uses entry costs.')) }
    finally { setBusy(false) }
  }
  async function classify(id: string, value: string) {
    setSaving(id)
    try { await updateTrade(id, { investment_horizon: (value || null) as Horizon }) } catch { /* store surfaces the error */ }
    finally { setSaving(null) }
  }
  const names = [t('Long-term holdings'), t('Short-term holdings'), t('Unclassified holdings')]
  return <>
    <section className="grid metrics portfolio-metrics">
      <article className="card"><div className="metric-label">{t('Estimated portfolio value')}</div><div className="metric-value">{money(s.equity)}</div><p className="metric-foot">{t('Based on recorded capital and trades · USD')}</p></article>
      <article className="card"><div className="metric-label">{t('Capital contributed')}</div><div className="metric-value">{money(capital)}</div><p className="metric-foot">{cashFlows.length ? t('Start {s} · net deposits {d}', { s: money(settings.starting_capital), d: signedMoney(capital - settings.starting_capital) }) : t('Starting capital · no deposits recorded')}</p></article>
      <article className="card"><div className="metric-label">{t('Realized P&L')}</div><div className={`metric-value ${tone(s.realized)}`}>{signedMoney(s.realized)}</div><p className="metric-foot">{t('Closed trades, after recorded fees')}</p></article>
      <article className="card"><div className="metric-label">{t('Unrealized P&L')}</div><div className={`metric-value ${tone(s.unrealized ?? 0)}`}>{s.unrealized == null ? '—' : signedMoney(s.unrealized)}</div><p className="metric-foot">{s.equity == null ? t('Complete recent quotes are required.') : t('P&L on recorded capital') + ': ' + signedPct((s.realized + (s.unrealized ?? 0)) / capital)}</p></article>
    </section>
    <section className="card portfolio-allocation">
      <div className="card-head"><div><h2 className="card-title">{t('Long term / short term')}</h2><p className="subtle">{t('Target: 75% long term · 25% short term')}</p></div><button className="btn secondary sm" onClick={refresh} disabled={busy || isDemo}>{busy ? t('Loading…') : t('Refresh prices')}</button></div>
      <div className="allocation-track" aria-label={t('Allocation of invested holdings')}>{s.buckets.map((b, i) => <span key={i} className={`allocation-segment segment-${i}`} style={{ width: `${(b.share ?? 0) * 100}%` }} />)}</div>
      <div className="allocation-buckets">{s.buckets.map((b, i) => <div key={i}><span className="subtle">{names[i]}</span><strong>{money(b.amount)}</strong><span>{pct(b.share, 1)} {i < 2 && <small className="subtle">· {t('Target')} {i === 0 ? '75%' : '25%'}</small>}</span></div>)}</div>
      <p className="subtle">{s.basis === 'value' ? t('Allocation uses available recent quoted values.') : t('Allocation uses entry costs for every holding because some recent prices are missing.')} {t('Percentages cover open long holdings, including unclassified holdings; cash is separate.')}</p>
      <p className="subtle">{t('Estimated cash')}: {money(s.cash)} · {t('Includes recorded deposits and withdrawals.')}</p>
      {s.hasShorts && <p className="risk-note">{t('Open short sales are managed in advanced tools; total value and cash are unavailable here.')}</p>}
      {error && <p className="risk-note">{error}</p>}
    </section>
    <section className="card table-card"><div className="card-head"><h2 className="card-title">{t('My holdings')}</h2><span className="subtle">{t('Manual records · no broker synchronization')}</span></div>
      {s.rows.length === 0 ? <div className="empty">{t('No open long holdings. Planned trades do not count as investments.')}</div> : <div className="table-scroll"><table><thead><tr><th>{t('Instrument')}</th><th>{t('Investment horizon')}</th><th>{t('Qty')}</th><th>{t('Entry')}</th><th>{t('Latest available price')}</th><th>{t('Holding value')}</th><th>{t('P&L since entry')}</th><th>{t('Weight in invested holdings')}</th></tr></thead><tbody>{s.rows.map(r => <tr key={r.trade.id}>
        <td><Link className="ticker" to={`/analyze?s=${encodeURIComponent(r.trade.symbol)}`}>{r.trade.symbol}</Link><span className="company">{r.trade.company}</span></td>
        <td><select aria-label={t('Horizon for {s}', { s: r.trade.symbol })} value={r.trade.investment_horizon ?? ''} disabled={saving != null} onChange={e => classify(r.trade.id, e.target.value)}><option value="">{t('Unclassified')}</option><option value="LONG_TERM">{t('Long term')}</option><option value="SHORT_TERM">{t('Short term')}</option></select></td>
        <td className="num">{qty(r.trade.quantity)}</td><td className="num">{px(r.trade.entry_price)}</td><td className="num">{px(r.price)}<span className="company">{r.at ? t('Retrieved') + ' ' + dateTime(new Date(r.at).toISOString()) : t('Data unavailable')}</span></td>
        <td className="num">{money(r.value)}</td><td className={`num ${tone(r.gain ?? 0)}`}>{r.gain == null ? '—' : signedMoney(r.gain)}<span className="company">{signedPct(r.gainPct)}</span></td><td className="num">{pct(s.invested > 0 ? (s.complete ? r.value! : r.cost) / s.invested : null, 1)}</td>
      </tr>)}</tbody></table></div>}
      <p className="subtle">{t('Quotes may be delayed. Retrieval time is not the exchange timestamp. Prices expire after 15 minutes.')}</p>
    </section>
  </>
}
