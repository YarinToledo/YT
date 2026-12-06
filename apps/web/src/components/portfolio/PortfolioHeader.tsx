import { lazy, Suspense, useId, useState, type ReactNode } from 'react'
import './livingGlobe.css'
import { useLang, useT } from '../../lib/i18n'
import { ibkrLabelText } from '../../lib/ibkrPrices'
import { money, signedMoney, signedPct } from '../../lib/format'
import { REASON_KEYS, type Amount, type PortfolioView, type Reason } from '../../lib/portfolioView'
import MissingExitNote from '../MissingExitNote'

const LivingGlobe = lazy(() => import('./LivingGlobe'))

/** 'HH:MM' in the device's zone, 24 h, as Latin digits. */
const hhmm = (at: number) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })

function useReason() {
  const t = useT()
  return (r: Reason | null) => r == null ? '' : t(REASON_KEYS[r.code], { symbols: `\u2066${(r.symbols ?? []).join(', ')}\u2069` })
}

/** Up / down arrow beside a P&L sign so colour is never the only signal. */
function Arrow({ n }: { n: number }) {
  if (n === 0) return null
  return <span className="pf-arrow" aria-hidden="true">{n > 0 ? '▲' : '▼'}</span>
}

function Pnl({ amount, big = false }: { amount: Amount; big?: boolean }) {
  const t = useT()
  const reason = useReason()
  if (amount.value == null) {
    return <span className={`pf-missing${big ? ' big' : ''}`}><span>{t('Not available')}</span><small>{reason(amount.reason)}</small></span>
  }
  const v = amount.value
  return <span className={`pf-num ${v > 0 ? 'positive' : v < 0 ? 'negative' : ''}`}><Arrow n={v} /><bdi>{signedMoney(v)}</bdi></span>
}

/** What the net deposited capital is made of. When the deposits could not be loaded the figure is the starting capital
 * alone, and the note says so instead of claiming deposits are included. */
function CapitalNote({ view }: { view: PortfolioView }) {
  const t = useT()
  const b = view.capitalBasis
  if (b.flows === 'unavailable') return <>{t('Starting capital only: deposits and withdrawals could not be loaded, so they are not included.')}</>
  if (b.flows === 'none') return <>{t('Starting capital · no deposits recorded')}</>
  if (b.startingCapital == null || b.netFlows == null) return <>{t('Starting capital plus deposits, minus withdrawals')}</>
  return <>{t('Start {s} · net deposits {d}', { s: money(b.startingCapital), d: signedMoney(b.netFlows) })}</>
}

/** Source line: where the holdings and prices come from, when the prices were fetched, and the refresh control. */
function SourceLine({ view, onRefresh }: { view: PortfolioView; onRefresh: () => void }) {
  const { t, lang } = useLang()
  const q = view.quotes
  // Symbols priced from IBKR (FMP gave none): named with their own data time, never as a live retrieval.
  const ibkr = q.ibkr.length > 0 && <span>{t('Prices from IBKR, not live: {list}', {
    list: q.ibkr.map(p => `\u2066${p.symbol}\u2069 (${ibkrLabelText(p, q.now, t, lang)})`).join(', '),
  })}</span>
  const refresh = (label: string) => (
    <button type="button" className="pf-link-btn" onClick={onRefresh} disabled={q.state === 'loading' || q.state === 'demo'}>{t(label)}</button>
  )
  let prices: ReactNode
  switch (q.state) {
    case 'demo':
      prices = <span>{t('Demo · sample data, no market prices')}</span>
      break
    case 'none':
      prices = <span>{t('No open holdings to price')}</span>
      break
    case 'loading':
      prices = <span role="status">{t('Loading prices…')}</span>
      break
    case 'expired':
      prices = <><span className="pf-src-warn"><span aria-hidden="true">! </span>{t('Prices expired')}</span>{ibkr && <> · {ibkr}</>} · {refresh('Refresh now')}</>
      break
    case 'failed':
      prices = <><span className="pf-src-warn"><span aria-hidden="true">! </span>{t('Prices could not be loaded')}</span>{ibkr && <> · {ibkr}</>} · {refresh('Refresh now')}</>
      break
    default:
      prices = <>
        {(q.fmpPriced > 0 || q.ibkr.length === 0) && <span>{q.fetchedAt != null
          ? t('Prices: {source}, retrieved {time} (valid {min} min)', { source: q.source, time: `⁦${hhmm(q.fetchedAt)}⁩`, min: q.validMin })
          : t('Prices: {source}', { source: q.source })}</span>}
        {ibkr && <>{q.fmpPriced > 0 && ' · '}{ibkr}</>}
        {q.state === 'partial' && <span className="pf-src-warn"> · <span aria-hidden="true">! </span>{t('No price for {symbols}', { symbols: `⁦${q.missing.join(', ')}⁩` })}</span>}
        {q.refreshFailed && <span className="pf-src-warn"> · <span aria-hidden="true">! </span>{t('the last refresh failed')}</span>}
        {' · '}{refresh('Refresh prices')}
      </>
  }
  return <p className="pf-source"><span>{t('Holdings entered manually')}</span> · {prices}</p>
}

/** The top of "התיק שלי": source line, then one panel with the estimated value, the net deposited capital and the
 * market P&L in money (expandable to realized / unrealized), with the only percent named for what it is. */
export default function PortfolioHeader({ view, onRefresh, action }: { view: PortfolioView; onRefresh: () => void; action?: ReactNode }) {
  const t = useT()
  const reason = useReason()
  const id = useId()
  const [open, setOpen] = useState(false)
  return <>
    <SourceLine view={view} onRefresh={onRefresh} />
    <section className="card pf-header ttt-portfolio-hero" aria-labelledby={`${id}-v`}>
      <div className="ttt-portfolio-hero-content">
        <div className="pf-header-top">
          <div className="pf-value">
            <div className="metric-label" id={`${id}-v`}>{t('Estimated portfolio value')}</div>
            {view.value.value != null
              ? <div className="pf-value-num pf-num"><bdi>{money(view.value.value)}</bdi></div>
              : <div className="pf-missing big"><span>{t('Not available')}</span><small>{reason(view.value.reason)}</small></div>}
          </div>
          {action && <div className="pf-header-action">{action}</div>}
        </div>
        <dl className="pf-stats">
          <div>
            <dt>{t('Net deposited capital')}</dt>
            <dd className="pf-num"><bdi>{money(view.netDeposited)}</bdi></dd>
            <dd className="subtle"><CapitalNote view={view} /></dd>
          </div>
          <div>
            <dt>{t('Market P&L')}</dt>
            <dd><Pnl amount={view.marketPnl} /></dd>
            <dd className="subtle">{t('Realized + unrealized')}</dd>
          </div>
        </dl>
        {view.pnlPctOfNetDeposited != null && (
          <p className="pf-pct">
            <span className={`pf-num ${view.pnlPctOfNetDeposited > 0 ? 'positive' : view.pnlPctOfNetDeposited < 0 ? 'negative' : ''}`}><Arrow n={view.pnlPctOfNetDeposited} /><bdi>{signedPct(view.pnlPctOfNetDeposited)}</bdi></span>
            {' '}<span className="subtle">{t('Market P&L relative to net deposited capital (not a cash-flow-adjusted return)')}</span>
          </p>
        )}
        {/* The P&L is known but there is no positive base to divide by: say why the percent is missing. When the P&L itself
            is missing its line already gives the reason. */}
        {view.pnlPctOfNetDeposited == null && view.marketPnl.value != null && (
          <p className="pf-pct">
            <span className="pf-missing"><span>{t('Not available')}</span><small>{t('No percent: net deposited capital is zero or negative')}</small></span>
            {' '}<span className="subtle">{t('Market P&L relative to net deposited capital (not a cash-flow-adjusted return)')}</span>
          </p>
        )}
        {/* Closed trades without an exit price are not in the realized or market P&L above: say so, with a way to fix them. */}
        <MissingExitNote trades={view.missingExit} assumes="cash" />
        <button type="button" className="pf-disclosure" aria-expanded={open} aria-controls={`${id}-b`} onClick={() => setOpen(o => !o)}>
          <span aria-hidden="true">{open ? '−' : '+'}</span> {t(open ? 'Hide breakdown' : 'Show breakdown')}
        </button>
        {open && (
          <dl className="pf-breakdown" id={`${id}-b`}>
            <div><dt>{t('Realized P&L')}</dt><dd><Pnl amount={{ value: view.realized, reason: null }} /></dd><dd className="subtle">{t('Closed trades, after recorded fees')}{view.missingExit.length > 0 && <> · {t('not including {n} without an exit price', { n: view.missingExit.length })}</>}</dd></div>
            <div><dt>{t('Unrealized P&L')}</dt><dd><Pnl amount={view.unrealized} /></dd><dd className="subtle">{t('Open holdings at the latest price, after recorded fees')}</dd></div>
          </dl>
        )}
      </div>
      <Suspense fallback={null}><LivingGlobe /></Suspense>
    </section>
  </>
}
