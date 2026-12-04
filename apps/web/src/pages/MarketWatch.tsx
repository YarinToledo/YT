import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLang } from '../lib/i18n'
import { useStore } from '../lib/store'
import { normalizeSymbol } from '../lib/validate'
import { fetchQuotes, type Quote } from '../lib/market'
import { isDemo } from '../lib/data'
import { withIbkrFallback } from '../lib/ibkrPrices'
import { canShowAccountData, loadErrorReason } from '../lib/loadState'
import { clockLabel, requestTimeAfter, watchRows, watchSource, type WatchRequest, type WatchRow as Row } from '../lib/watchView'
import WatchRow from '../components/opportunities/WatchRow'
import WatchRemoveDialog from '../components/opportunities/WatchRemoveDialog'

/**
 * Prices for the watchlist: loaded when the section opens (browser cache first, 10 min) and on demand with a forced
 * request (the free FMP plan allows 250 requests a day). Earlier prices stay on screen when a refresh fails; each row
 * says when its price was retrieved. Request-order guarded: a slow older request never overwrites a newer one.
 */
export function useWatchQuotes(symbolsKey: string): WatchRequest & { quotes: Record<string, Quote>; error: string | null; refresh(): void } {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [requestedAt, setRequestedAt] = useState<number | null>(null)
  const [settledFor, setSettledFor] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now())
  const seq = useRef(0)
  const held = useRef(quotes)
  held.current = quotes
  const load = useCallback(async (force: boolean) => {
    if (isDemo || !symbolsKey) return
    const id = ++seq.current
    const startedAt = Date.now()
    const list = symbolsKey.split(',')
    let base: Record<string, Quote>
    setBusy(true); setFailed(false); setError(null)
    try {
      const q = await fetchQuotes(list, force)
      if (id !== seq.current) return
      base = q
      // Only a call that reached the price service counts as a request (a cache answer keeps the earlier time).
      setQuotes(q); setRequestedAt(prev => requestTimeAfter(prev, startedAt, q))
    } catch (e) {
      if (id !== seq.current) return
      setFailed(true); setError((e as Error).message || null)
      base = held.current
    } finally {
      if (id === seq.current) { setBusy(false); setSettledFor(symbolsKey); setNow(Date.now()) }
    }
    // As on the holdings list: a symbol neither FMP nor Finnhub priced falls back, in the background, to the latest IBKR
    // price from market_signals, labelled with its own data time (ibkrPrices.ts).
    const q = await withIbkrFallback(base, list).catch(() => base)
    if (id === seq.current && q !== base) { setQuotes(q); setNow(Date.now()) }
  }, [symbolsKey])
  useEffect(() => { load(false) }, [load])
  useEffect(() => { const h = window.setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(h) }, [])
  const refresh = useCallback(() => { load(true) }, [load])
  return { quotes, busy, failed, error, requestedAt, now, demo: isDemo, settled: settledFor === symbolsKey, refresh }
}

/**
 * The watchlist. On /watch it is the page; inside /opportunities (`embedded`) it sits under the screen's "מעקב"
 * heading, so its own title is one level lower and the add form starts closed.
 */
export function WatchSection({ embedded = false, onBusy }: { embedded?: boolean; onBusy?(busy: boolean): void }) {
  const store = useStore()
  const { watchlist, trades, addWatch, removeWatch } = store
  const { t } = useLang()
  const symbolsKey = watchlist.map(w => w.symbol).join(',')
  const prices = useWatchQuotes(canShowAccountData(store) ? symbolsKey : '')
  const rows = useMemo(() => watchRows(watchlist, trades, prices.quotes, prices), [watchlist, trades, prices])
  const source = watchSource(rows, prices)
  const [removing, setRemoving] = useState<Row | null>(null)
  // Focus goes back where the dialog was opened from: the row's "Remove" button, or the list heading when the row is
  // gone (a confirmed removal).
  const removeTrigger = useRef<HTMLElement | null>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const openRemove = useCallback((r: Row) => {
    removeTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setRemoving(r)
  }, [])
  const closeRemove = useCallback(() => {
    setRemoving(null)
    requestAnimationFrame(() => {
      const el = removeTrigger.current
      if (el && el.isConnected) el.focus()
      else titleRef.current?.focus()
      removeTrigger.current = null
    })
  }, [])
  useEffect(() => { onBusy?.(prices.busy) }, [prices.busy, onBusy])
  useEffect(() => () => onBusy?.(false), [onBusy])
  const Title = embedded ? 'h3' : 'h2'

  if (!canShowAccountData(store)) {
    const failed = store.status === 'error'
    return (
      <section className="card wl-card" aria-labelledby="wl-title">
        <div className="card-head"><Title className="card-title" id="wl-title">{t('Watchlist')}</Title></div>
        <div className="wl-state" role={failed ? 'alert' : 'status'}>
          {failed ? (
            <>
              <b>{t('The watchlist could not be loaded.')}</b>
              <span>{t(loadErrorReason(store.error))}</span>
              <button type="button" className="btn secondary" onClick={() => store.retry().catch(() => {})}>{t('Try again')}</button>
            </>
          ) : t('Loading the watchlist…')}
        </div>
      </section>
    )
  }

  const sourceLine = source.state === 'demo' ? t('Prices are not available in demo mode')
    : source.state === 'none' ? null
      : source.state === 'loading' ? t('Loading prices…')
        : source.state === 'failed'
          ? (source.shown > 0 ? t('The price refresh failed. Prices retrieved earlier are shown, each with its time.') : t('The price refresh failed. Refresh to try again.'))
          : source.requestedAt != null ? t('Prices from Financial Modeling Prep · last request {time}', { time: clockLabel(source.requestedAt, prices.now) })
            : source.newestAt != null ? t('Prices from Financial Modeling Prep, kept in this browser · newest retrieval {time}', { time: clockLabel(source.newestAt, prices.now) })
              : t('Prices from Financial Modeling Prep')

  return (
    <section className="card wl-card" aria-labelledby="wl-title">
      <div className="card-head wl-head">
        <div>
          <Title className="card-title" id="wl-title" ref={titleRef} tabIndex={-1}>{t('Watchlist')}</Title>
          {watchlist.length > 0 && <span className="subtle">{watchlist.length === 1 ? t('1 symbol') : t('{n} symbols', { n: watchlist.length })}</span>}
        </div>
        {!isDemo && watchlist.length > 0 && (
          <button type="button" className="btn secondary wl-refresh" disabled={prices.busy} onClick={prices.refresh}>
            {prices.busy ? t('Refreshing…') : t('Refresh prices')}
          </button>
        )}
      </div>
      {sourceLine && (
        <p className={`wl-source${source.state === 'failed' ? ' failed' : ''}`} role={source.state === 'failed' ? 'alert' : undefined}>
          {sourceLine}
          {source.state === 'failed' && prices.error && <span className="wl-sub"><bdi dir="ltr">{prices.error}</bdi></span>}
        </p>
      )}

      {rows.length === 0 ? (
        <div className="empty wl-empty">{t('Your watchlist is empty. Add a symbol below, or from Stock Analysis and the scan results.')}</div>
      ) : (
        <>
          <div className="wl-cols" aria-hidden="true">
            <span>{t('Instrument')}</span><span>{t('Price')}</span><span>{t('Today')}</span><span>{t('Actions')}</span>
          </div>
          <ul className="wl-list">
            {rows.map(r => <WatchRow key={r.symbol} row={r} now={prices.now} t={t} onRemove={openRemove} />)}
          </ul>
          <details className="res-rules wl-times"><summary>{t('About the data times')}</summary><p className="wl-footnote">{t('"Quote" is the exchange time the price service reports; when it reports none, the retrieval time is shown. The daily change is the service’s own figure.')}</p></details>
        </>
      )}

      <WatchAddForm embedded={embedded} addWatch={addWatch} />

      {removing && <WatchRemoveDialog row={removing} t={t} onRemove={removeWatch} onClose={closeRemove} />}
    </section>
  )
}

function WatchAddForm({ embedded, addWatch }: { embedded: boolean; addWatch: ReturnType<typeof useStore>['addWatch'] }) {
  const { t } = useLang()
  const [open, setOpen] = useState(!embedded)
  const [symbol, setSymbol] = useState('')
  const [company, setCompany] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Opened from the toggle: move focus into the form (the toggle button is gone, so focus would fall to <body>).
  const openedByUser = useRef(false)
  const symbolRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (open && openedByUser.current) { symbolRef.current?.focus(); openedByUser.current = false }
  }, [open])
  const toggleRef = useRef<HTMLButtonElement>(null)
  const closedByUser = useRef(false)
  useEffect(() => {
    if (!open && closedByUser.current) { toggleRef.current?.focus(); closedByUser.current = false }
  }, [open])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const s = normalizeSymbol(symbol)
    if (!/^[A-Z0-9.\-]{1,12}$/.test(s)) return setErr(t('Enter a valid symbol.'))
    setErr(null); setBusy(true)
    try {
      await addWatch({ symbol: s, company: company.trim() || null, note: note.trim() || null })
      setSymbol(''); setCompany(''); setNote('')
    } catch { /* the store shows the error as a toast; the form keeps the values */ } finally { setBusy(false) }
  }

  if (!open) {
    return (
      <div className="wl-add-toggle">
        <button type="button" ref={toggleRef} className="btn secondary" aria-expanded={false} onClick={() => { openedByUser.current = true; setOpen(true) }}>{t('Add to watchlist')}</button>
      </div>
    )
  }
  return (
    <div className="wl-add">
      <h3 className="wl-add-title">{t('Add to watchlist')}</h3>
      <form className="trade-form" onSubmit={add}>
        <div className="field"><label htmlFor="wl-symbol">{t('Symbol')}</label><input id="wl-symbol" ref={symbolRef} value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} maxLength={12} placeholder="AMZN" autoCapitalize="characters" dir="ltr" /></div>
        <div className="field"><label htmlFor="wl-company">{t('Company')}</label><input id="wl-company" value={company} onChange={e => setCompany(e.target.value)} placeholder={t('Optional')} /></div>
        <div className="field"><label htmlFor="wl-note">{t('Note')}</label><input id="wl-note" value={note} onChange={e => setNote(e.target.value)} placeholder={t('What are you waiting for?')} /></div>
        {err && <div className="form-result error" role="alert">{err}</div>}
        <div className="form-actions">
          {embedded && <button type="button" className="btn secondary" onClick={() => { closedByUser.current = true; setOpen(false) }}>{t('Cancel')}</button>}
          <button className="btn" disabled={busy}>{busy ? t('Adding…') : t('Add symbol')}</button>
        </div>
      </form>
    </div>
  )
}

/** /watch: the watchlist as its own page (the shell shows the page title). */
export default function MarketWatch() {
  return <WatchSection />
}
