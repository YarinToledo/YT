import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../lib/store'
import { useLang, type T } from '../../lib/i18n'
import { fetchQuotes, type Quote } from '../../lib/market'
import { portfolioSnapshot } from '../../lib/portfolio'
import { holdingsView, type HoldingGroup } from '../../lib/holdingsView'
import { checkQuote } from '../../lib/portfolioView'
import { money, pct, px, qty, signedMoney, signedPct, tone } from '../../lib/format'
import { isDemo } from '../../lib/data'
import { canShowAccountData } from '../../lib/loadState'
import HoldingDetail, { PnlArrow } from './HoldingDetail'

/** Quotes for the open trades (long holdings and open shorts), as the portfolio screen loads them (cache first, forced on refresh). */
export interface HoldingQuotes {
  quotes: Record<string, Quote>
  /** Clock the 15-minute validity is measured against; ticks every minute. */
  now: number
  busy: boolean
  /** The last quote request failed. */
  failed: boolean
  /** Epoch ms of the last successful quote request, or null. */
  fetchedAt: number | null
  refresh(): Promise<void>
}

/**
 * Loads the quotes for every open symbol (same request and cache as the previous holdings table). Open shorts are
 * included so their recorded stop / target can be checked and their expiry shows in the source line.
 * The portfolio screen can call this once and pass the result to HoldingsList and the source line, so
 * one "refresh prices" updates both; HoldingsList calls it itself when no quotes are passed.
 */
export function useHoldingQuotes(enabled = true): HoldingQuotes {
  const { trades } = useStore()
  const symbols = useMemo(() => [...new Set(trades.filter(tr => tr.status === 'OPEN').map(tr => tr.symbol))].sort().join(','), [trades])
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [fetchedAt, setFetchedAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  // The symbol set the last request finished for (success or failure). Until a request has finished for the current
  // set, the screen is loading: otherwise the first paint (before the effect starts the request) and the paint after
  // the open trades change would report "no price for …" instead of "loading prices…".
  const [settledFor, setSettledFor] = useState<string | null>(null)
  const seq = useRef(0)
  const load = useCallback(async (force: boolean) => {
    const id = ++seq.current
    setBusy(true); setFailed(false)
    try {
      const q = await fetchQuotes(symbols ? symbols.split(',') : [], force)
      if (id !== seq.current) return
      setQuotes(q); setFetchedAt(Date.now()); setNow(Date.now())
    } catch {
      if (id === seq.current) setFailed(true)
    } finally {
      if (id === seq.current) { setBusy(false); setSettledFor(symbols) }
    }
  }, [symbols])
  useEffect(() => { if (enabled) load(false) }, [enabled, load])
  useEffect(() => { const h = window.setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(h) }, [])
  const refresh = useCallback(() => load(true), [load])
  const pending = enabled && symbols !== '' && settledFor !== symbols
  return { quotes, now, busy: busy || pending, failed, fetchedAt, refresh }
}

const hhmm = (at: number, lang: string) =>
  new Date(at).toLocaleTimeString(lang === 'he' ? 'he-IL' : 'en-US', { hour: '2-digit', minute: '2-digit', hour12: false })

/** Plain-language reason for a missing price. Never a bare "—". */
function missingReason(g: HoldingGroup, prices: HoldingQuotes, t: T, lang: string): string {
  if (prices.busy && g.priceState !== 'short' && g.priceState !== 'demo') return t('Loading price…')
  switch (g.priceState) {
    case 'expired': {
      const at = prices.quotes[g.symbol]?.at
      return at != null ? t('Price expired · retrieved {time}, valid 15 min', { time: hhmm(at, lang) }) : t('Price expired · valid 15 min')
    }
    case 'future': return t('Price time is later than this device clock')
    case 'error': return t('The price request failed')
    case 'demo': return t('Demo mode: no market prices')
    case 'short': return t('Short sales are not valued on this screen')
    case 'missing': return g.quoteError ? t('No quote for this symbol ({e})', { e: g.quoteError }) : t('No quote for this symbol')
    default: return ''
  }
}

/**
 * "My holdings": one row per symbol and side (open lots summed for display only). A row opens its
 * detail with every lot, its stop, target, horizon and the close / edit actions.
 */
export default function HoldingsList({ prices }: { prices?: HoldingQuotes }) {
  const store = useStore()
  if (!canShowAccountData(store)) return null
  return prices ? <HoldingsListLoaded prices={prices} /> : <HoldingsListOwnQuotes />
}

function HoldingsListOwnQuotes() {
  const prices = useHoldingQuotes()
  return <HoldingsListLoaded prices={prices} />
}

function HoldingsListLoaded({ prices }: { prices: HoldingQuotes }) {
  const { trades, capital } = useStore()
  const { t, lang } = useLang()
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const snapshot = useMemo(() => portfolioSnapshot(trades, capital, prices.quotes, prices.now), [trades, capital, prices.quotes, prices.now])
  const groups = useMemo(() => holdingsView(trades, snapshot, { quotes: prices.quotes, quoteFailed: prices.failed, demo: isDemo, now: prices.now }), [trades, snapshot, prices.quotes, prices.failed, prices.now])

  const toggle = (key: string) => setOpen(s => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })
  const costBasis = groups.some(g => g.direction === 'LONG') && snapshot.basis === 'cost'

  return (
    <section className="card hl-card" id="holdings" aria-labelledby="holdings-title">
      <div className="card-head">
        <h2 className="card-title" id="holdings-title">{t('My holdings')}</h2>
        <span className="subtle">{groups.length === 1 ? t('1 holding') : t('{n} holdings', { n: groups.length })}</span>
      </div>
      {groups.length === 0 ? (
        <div className="empty">{t('No open holdings. Planned trades do not count as investments.')}</div>
      ) : (
        <table className="hl-table">
          <thead>
            <tr>
              <th scope="col">{t('Instrument')}</th>
              <th scope="col" className="num">{t('Last price')}</th>
              <th scope="col" className="num">{t('Value')}</th>
              <th scope="col" className="num">{t('P&L since entry')}</th>
              <th scope="col" className="num">{t('Weight of holdings')}</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(g => {
              const expanded = open.has(g.key)
              const detailId = `holding-${g.key.replace(/[^A-Za-z0-9_-]/g, '-')}`
              const reason = g.priceState === 'ok' ? null : missingReason(g, prices, t, lang)
              // Shorts and demo rows are not valued on this screen at all, so a price would not change them: their reason
              // is the row's reason, not "needs a valid price". A short still shows the symbol's valid quote when there is one.
              const notValued = g.priceState === 'short' || g.priceState === 'demo'
              const shortQuote = g.priceState === 'short' ? checkQuote(prices.quotes[g.symbol], prices.now) : { price: null, at: null }
              return (
                <Fragment key={g.key}>
                  <tr className={`hl-row${expanded ? ' open' : ''}`} onClick={() => toggle(g.key)}>
                    <td className="hl-name" data-label={t('Instrument')}>
                      <button type="button" className="hl-toggle" aria-expanded={expanded} aria-controls={detailId}>
                        <span className="hl-chevron" aria-hidden="true">{expanded ? '▾' : '◂'}</span>
                        <span className="hl-id">
                          <span className="ticker"><bdi dir="ltr">{g.symbol}</bdi></span>
                          {g.direction === 'SHORT' && <span className="hl-tag">{t('SHORT')}</span>}
                          {g.lots.length > 1 && <span className="hl-tag">{g.direction === 'SHORT' ? t('{n} short sales', { n: g.lots.length }) : t('{n} purchases', { n: g.lots.length })}</span>}
                          <span className="hl-company">{g.company ?? t('{q} shares', { q: qty(g.quantity) })}</span>
                        </span>
                      </button>
                    </td>
                    <td className="num" data-label={t('Last price')}>
                      <span className="hl-val">
                        {g.price != null ? <>{px(g.price)}<span className="hl-sub">{t('Retrieved {time}', { time: hhmm(g.at!, lang) })}</span></>
                          : notValued && shortQuote.price != null ? <>{px(shortQuote.price)}<span className="hl-sub">{t('Retrieved {time}', { time: hhmm(shortQuote.at!, lang) })}</span></>
                            : <span className="hl-missing"><b>{t('No price')}</b><span className="hl-sub">{reason}</span></span>}
                      </span>
                    </td>
                    <td className="num" data-label={t('Value')}>
                      <span className="hl-val">
                        {g.value != null ? money(g.value)
                          : notValued ? <span className="hl-missing"><b>{t(g.priceState === 'short' ? 'Not valued' : 'Unknown')}</b><span className="hl-sub">{reason}</span></span>
                            : <span className="hl-missing"><b>{t('Unknown')}</b><span className="hl-sub">{t('Cost {v}', { v: money(g.cost) })}</span></span>}
                      </span>
                    </td>
                    <td className={`num ${g.gain == null ? '' : tone(g.gain)}`} data-label={t('P&L since entry')}>
                      <span className="hl-val">
                        {g.gain != null ? <><PnlArrow n={g.gain} />{signedMoney(g.gain)}<span className="hl-sub">{signedPct(g.gainPct)}</span></>
                          : <span className="hl-missing"><b>{t(g.priceState === 'short' ? 'Not valued' : 'Unknown')}</b><span className="hl-sub">{notValued ? reason : t('Needs a valid price')}</span></span>}
                      </span>
                    </td>
                    <td className="num" data-label={t('Weight of holdings')}>
                      <span className="hl-val">
                        {g.weight != null ? <>{pct(g.weight, 1)}{g.weightBasis === 'cost' && <span className="hl-sub">{t('by cost')}</span>}</> : <span className="hl-missing"><span className="hl-sub">{t('Not included')}</span></span>}
                      </span>
                    </td>
                  </tr>
                  {expanded && (
                    <tr className="hl-detail-row">
                      <td colSpan={5}><HoldingDetail group={g} id={detailId} /></td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
      {costBasis && <p className="hl-note">{t('Some prices are missing, so weights use entry cost for every holding.')}</p>}
      {groups.some(g => g.direction === 'SHORT') && <p className="hl-note">{t('Open short sales are listed for their details and actions; they are not part of value, P&L or weight here.')}</p>}
      <p className="hl-note">{t('P&L since entry is after the recorded fees. Retrieval time is not the exchange timestamp.')}</p>
    </section>
  )
}
