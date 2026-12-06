import { useState } from 'react'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { money, qty, toLocalInput } from '../../lib/format'
import { normalizeSymbol, parseNum, validateTrade } from '../../lib/validate'
import type { TradeInput } from '../../lib/types'

type SizeBy = 'shares' | 'amount'

/** Shares bought for `amount` dollars at `price`: whole shares unless the account allows fractional shares. */
export function sharesFor(amount: number, price: number, fractional: boolean): number {
  if (!(amount > 0) || !(price > 0)) return 0
  const n = amount / price
  // A small epsilon: 3.3 / 1.1 is 2.9999999999999996 in floating point, which must still buy 3 shares.
  return fractional ? Math.floor(n * 1e6 + 1e-6) / 1e6 : Math.floor(n + 1e-9)
}

/**
 * Records a long-term purchase (a stock or an ETF) as an open LONG holding marked LONG_TERM. Unlike the Trade Planner
 * there is no risk-based sizing: the size is the number of shares bought, or the amount invested. The stop is optional;
 * without one the holding has no defined risk or R. Long-term holdings take no slot of the open-position limit, and the
 * daily / weekly loss locks do not block recording them (they are investments, not day trades).
 */
/** Values a link may prefill (/?buy=SYM&price=…&shares=…, from a research decision or the stock analysis). */
export interface LongTermPrefill { symbol?: string; price?: string; shares?: string }

export default function LongTermEntry({ onDone, prefill }: { onDone?(): void; prefill?: LongTermPrefill }) {
  const { settings, watchlist, createTrade } = useStore()
  const t = useT()
  const [symbol, setSymbol] = useState(prefill?.symbol ?? '')
  const [price, setPrice] = useState(prefill?.price ?? '')
  const [sizeBy, setSizeBy] = useState<SizeBy>('shares')
  const [size, setSize] = useState(prefill?.shares ?? '')
  const [bought, setBought] = useState(() => toLocalInput(new Date()))
  const [fees, setFees] = useState('')
  const [stop, setStop] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const sym = normalizeSymbol(symbol)
  const priceNum = parseNum(price)
  const sizeNum = parseNum(size)
  const quantity = sizeBy === 'shares' ? sizeNum ?? 0 : sharesFor(sizeNum ?? 0, priceNum ?? 0, settings.fractional_shares)
  const boughtAt = bought ? new Date(bought) : null
  const input: TradeInput = {
    symbol: sym,
    company: watchlist.find(w => w.symbol === sym)?.company ?? null,
    investment_horizon: 'LONG_TERM',
    direction: 'LONG',
    status: 'OPEN',
    entry_price: priceNum ?? NaN,
    stop_loss: stop.trim() === '' ? null : parseNum(stop) ?? NaN,
    take_profit: null,
    quantity,
    exit_price: null,
    fees: fees.trim() === '' ? 0 : parseNum(fees) ?? NaN,
    opened_at: boughtAt && Number.isFinite(boughtAt.getTime()) ? boughtAt.toISOString() : null,
    closed_at: null,
    setup: null,
    notes: notes.trim() || null,
  }
  const wholeShareMissing = sizeBy === 'amount' && (sizeNum ?? 0) > 0 && (priceNum ?? 0) > 0 && quantity === 0
  const future = boughtAt != null && boughtAt.getTime() > Date.now() + 60_000

  async function save() {
    const problem = !sym ? 'Enter a symbol.'
      : wholeShareMissing ? 'The amount is less than the price of one share.'
        : future ? 'The purchase time cannot be in the future.'
          : validateTrade(input)
    if (problem) { setError(t(problem)); return }
    setError(null)
    setBusy(true)
    try {
      await createTrade(input)
      onDone?.()
    } catch { /* the store shows the error */ } finally { setBusy(false) }
  }

  return (
    <article className="card">
      <div className="card-head">
        <div>
          <div className="card-title">{t('Long-term purchase')}</div>
          <div className="subtle">{t('A stock or ETF bought to hold. No risk-based sizing and no stop required.')}</div>
        </div>
      </div>
      <form className="trade-form" onSubmit={e => { e.preventDefault(); void save() }}>
        <div className="field"><label htmlFor="lt-symbol">{t('Symbol')}</label><input id="lt-symbol" value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} maxLength={12} autoCapitalize="characters" list="lt-watch-symbols" required /></div>
        <datalist id="lt-watch-symbols">{watchlist.map(w => <option key={w.symbol} value={w.symbol}>{w.company}</option>)}</datalist>
        <div className="field"><label htmlFor="lt-price">{t('Purchase price ($)')}</label><input id="lt-price" type="number" inputMode="decimal" min="0" step="any" value={price} onChange={e => setPrice(e.target.value)} required /></div>
        <div className="field">
          <label htmlFor="lt-size">{sizeBy === 'shares' ? t('Shares') : t('Amount invested ($)')}</label>
          <div className="input-unit">
            <input id="lt-size" type="number" inputMode="decimal" min="0" step="any" value={size} onChange={e => setSize(e.target.value)} required />
            <div className="unit-toggle" role="group" aria-label={t('Size by')}>
              <button type="button" aria-pressed={sizeBy === 'shares'} className={sizeBy === 'shares' ? 'active' : ''} onClick={() => setSizeBy('shares')}>{t('Shares')}</button>
              <button type="button" aria-pressed={sizeBy === 'amount'} className={sizeBy === 'amount' ? 'active' : ''} onClick={() => setSizeBy('amount')}>$</button>
            </div>
          </div>
        </div>
        <div className="field"><label htmlFor="lt-bought">{t('Bought at')}</label><input id="lt-bought" type="datetime-local" value={bought} onChange={e => setBought(e.target.value)} required /></div>
        <div className="field"><label htmlFor="lt-fees">{t('Fees ($)')}</label><input id="lt-fees" type="number" inputMode="decimal" min="0" step="any" value={fees} onChange={e => setFees(e.target.value)} placeholder="0" /></div>
        <div className="field"><label htmlFor="lt-stop">{t('Stop loss ($)')}</label><input id="lt-stop" type="number" inputMode="decimal" min="0" step="any" value={stop} onChange={e => setStop(e.target.value)} placeholder={t('Optional')} /></div>
        <div className="field"><label htmlFor="lt-notes">{t('Notes')}</label><input id="lt-notes" value={notes} onChange={e => setNotes(e.target.value)} placeholder={t('Optional')} /></div>

        <div className="form-result" aria-live="polite">
          <span>{t('Shares:')} <b>{quantity > 0 ? qty(quantity) : '—'}</b></span>
          <span>{t('Value:')} <b>{quantity > 0 && (priceNum ?? 0) > 0 ? money(quantity * priceNum!) : '—'}</b></span>
          {sizeBy === 'amount' && !settings.fractional_shares && <span className="subtle">{t('Whole shares only (Settings).')}</span>}
        </div>
        {error && <div className="form-result error" role="alert">{error}</div>}

        <div className="form-actions">
          <button type="submit" className="btn" disabled={busy}>{t('Record long-term holding')}</button>
        </div>
      </form>
    </article>
  )
}
