import { useCallback, useState, type ReactNode } from 'react'
import { useT } from '../lib/i18n'
import Modal from './Modal'
import { useStore } from '../lib/store'
import type { Trade, TradeInput } from '../lib/types'
import { normalizeSymbol, parseNum, validateTrade } from '../lib/validate'
import { money, signedMoney, toLocalInput, tone } from '../lib/format'
import { tradePnl } from '../lib/calc'
import { canonicalSetup } from '../lib/strategies'
import SetupInput from './SetupInput'
import TradeReviewFields, { type ReviewValue } from './TradeReviewFields'

export type DialogMode = 'open' | 'close' | 'edit'

const fromInput = (s: string) => (s ? new Date(s).toISOString() : null)
const toInput = (iso: string | null) => (iso ? toLocalInput(new Date(iso)) : '')

function strip(t: Trade): TradeInput {
  const { id: _id, created_at: _c, ...rest } = t
  return rest
}

/** validateTrade errors about the fields the close form shows; any other error is about the trade's own fields. */
const CLOSE_FIELD_ERRORS: ReadonlySet<string> = new Set([
  'Enter the exit price.', 'Close time is before open time.', 'Fees cannot be negative.',
  'Best price must be positive.', 'For a LONG, the best price reached is at or above entry.', 'For a SHORT, the best price reached is at or below entry.',
  'End-of-day price must be positive.',
])

function Dialog({ trade, mode, onClose }: { trade: Trade; mode: DialogMode; onClose(): void }) {
  const { updateTrade } = useStore()
  const t = useT()
  const now = toLocalInput(new Date())
  const [f, setF] = useState({
    symbol: trade.symbol,
    company: trade.company ?? '',
    direction: trade.direction,
    entry: String(trade.entry_price),
    stop: trade.stop_loss == null ? '' : String(trade.stop_loss),
    target: trade.take_profit == null ? '' : String(trade.take_profit),
    quantity: String(trade.quantity),
    exit: trade.exit_price == null ? '' : String(trade.exit_price),
    best: trade.best_price == null ? '' : String(trade.best_price),
    eod: trade.eod_price == null ? '' : String(trade.eod_price),
    fees: String(trade.fees ?? 0),
    opened: mode === 'open' ? now : toInput(trade.opened_at),
    closed: mode === 'close' ? now : toInput(trade.closed_at),
    setup: trade.setup ? t(trade.setup) : '',
    notes: trade.notes ?? '',
  })
  // The review is sent only when it changed: before the trade_review migration the columns do not exist, and an
  // untouched review must not block saving the rest of the trade.
  const initialReview: ReviewValue = { mistakes: trade.mistakes ?? [], emotions: trade.emotions ?? [], checklist: trade.checklist ?? null }
  const [review, setReview] = useState<ReviewValue>(initialReview)
  const reviewChanged = JSON.stringify(review) !== JSON.stringify(initialReview)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Closing shows only the exit fields. When the error is about a field of the trade itself (entry, stop, target,
  // quantity, open time), those fields are shown too, so the error never points at something hidden.
  const [reveal, setReveal] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })

  const status = mode === 'open' ? 'OPEN' : mode === 'close' ? 'CLOSED' : trade.status
  const next: TradeInput = {
    ...strip(trade),
    symbol: normalizeSymbol(f.symbol),
    company: f.company.trim() || null,
    direction: f.direction,
    status,
    entry_price: parseNum(f.entry) ?? NaN,
    // An empty stop is allowed only on a long-term holding (validateTrade says so otherwise).
    stop_loss: f.stop.trim() === '' ? null : parseNum(f.stop) ?? NaN,
    take_profit: parseNum(f.target),
    quantity: parseNum(f.quantity) ?? NaN,
    exit_price: status === 'CLOSED' ? parseNum(f.exit) : null,
    best_price: status === 'CLOSED' ? parseNum(f.best) : trade.best_price ?? null,
    eod_price: status === 'CLOSED' ? parseNum(f.eod) : trade.eod_price ?? null,
    fees: parseNum(f.fees) ?? 0,
    // If the user kept the prefilled "now", store the precise timestamp instead of the minute-rounded one.
    opened_at: status === 'OPEN' || status === 'CLOSED' ? (mode === 'open' && f.opened === now ? new Date().toISOString() : f.opened === toInput(trade.opened_at) ? trade.opened_at : fromInput(f.opened)) : null,
    closed_at: status === 'CLOSED' ? (mode === 'close' && f.closed === now ? new Date().toISOString() : f.closed === toInput(trade.closed_at) ? trade.closed_at : fromInput(f.closed)) : null,
    setup: canonicalSetup(f.setup, t),
    notes: f.notes.trim() || null,
    ...(reviewChanged ? review : {}),
  }
  const preview = status === 'CLOSED' && next.exit_price ? tradePnl({ ...trade, ...next }) : null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const err = validateTrade(next)
    if (err) {
      if (mode === 'close' && !CLOSE_FIELD_ERRORS.has(err)) setReveal(true)
      return setError(t(err))
    }
    setBusy(true)
    try { await updateTrade(trade.id, next); onClose() } catch (x) { setError((x as Error).message) } finally { setBusy(false) }
  }

  const title = t(mode === 'open' ? 'Open {s}' : mode === 'close' ? 'Close {s}' : 'Edit {s}', { s: trade.symbol })
  const subtitle = t(mode === 'open' ? 'Record your actual fill.' : mode === 'close' ? 'Record the exit to realize P&L.' : 'Correct any detail of this trade.')
  const showCore = mode !== 'close' || reveal
  const showOpened = mode === 'open' || reveal || (mode === 'edit' && (status === 'OPEN' || status === 'CLOSED'))
  const showClose = mode === 'close' || (mode === 'edit' && status === 'CLOSED')

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        {mode === 'edit' && <>
          <div className="field"><label htmlFor="dlg-symbol">{t('Symbol')}</label><input id="dlg-symbol" value={f.symbol} onChange={set('symbol')} maxLength={12} /></div>
          <div className="field"><label htmlFor="dlg-company">{t('Company')}</label><input id="dlg-company" value={f.company} onChange={set('company')} /></div>
          <div className="field"><label htmlFor="dlg-direction">{t('Direction')}</label><select id="dlg-direction" value={f.direction} onChange={set('direction')}><option value="LONG">{t('LONG')}</option><option value="SHORT">{t('SHORT')}</option></select></div>
        </>}
        {showCore && <>
          <div className="field"><label htmlFor="dlg-entry">{t(mode === 'open' ? 'Fill price ($)' : 'Entry ($)')}</label><input id="dlg-entry" type="number" inputMode="decimal" step="any" value={f.entry} onChange={set('entry')} /></div>
          <div className="field"><label htmlFor="dlg-quantity">{t('Quantity')}</label><input id="dlg-quantity" type="number" inputMode="decimal" step="any" value={f.quantity} onChange={set('quantity')} /></div>
          <div className="field"><label htmlFor="dlg-stop">{t('Stop loss ($)')}</label><input id="dlg-stop" type="number" inputMode="decimal" step="any" value={f.stop} onChange={set('stop')} /></div>
          <div className="field"><label htmlFor="dlg-target">{t('Target ($)')}</label><input id="dlg-target" type="number" inputMode="decimal" step="any" value={f.target} onChange={set('target')} /></div>
        </>}
        {showOpened && <div className="field"><label htmlFor="dlg-opened">{t('Opened at')}</label><input id="dlg-opened" type="datetime-local" value={f.opened} onChange={set('opened')} /></div>}
        {showClose && <>
          <div className="field"><label htmlFor="dlg-exit">{t('Exit price ($)')}</label><input id="dlg-exit" type="number" inputMode="decimal" step="any" value={f.exit} onChange={set('exit')} autoFocus={mode === 'close'} /></div>
          <div className="field"><label htmlFor="dlg-closed">{t('Closed at')}</label><input id="dlg-closed" type="datetime-local" value={f.closed} onChange={set('closed')} /></div>
          <div className="field"><label htmlFor="dlg-fees">{t('Fees ($)')}</label><input id="dlg-fees" type="number" inputMode="decimal" step="any" min="0" value={f.fees} onChange={set('fees')} /></div>
          <div className="field"><label htmlFor="dlg-best">{t(f.direction === 'SHORT' ? 'Lowest price reached ($)' : 'Highest price reached ($)')}</label><input id="dlg-best" type="number" inputMode="decimal" step="any" min="0" value={f.best} onChange={set('best')} placeholder={t('Optional')} /><div className="hint">{t('Best point after entry, even if you were later stopped out')}</div></div>
          <div className="field"><label htmlFor="dlg-eod">{t('End-of-day price ($)')}</label><input id="dlg-eod" type="number" inputMode="decimal" step="any" min="0" value={f.eod} onChange={set('eod')} placeholder={t('Optional')} /><div className="hint">{t('If you were stopped out, enter the stop price')}</div></div>
        </>}
        <div className="field"><label htmlFor="dlg-setup">{t('Strategy / setup')}</label><SetupInput id="dlg-setup" value={f.setup} onChange={v => setF({ ...f, setup: v })} placeholder={t('Gap, SCR, breakout…')} /></div>
        {(mode !== 'edit' || status === 'OPEN' || status === 'CLOSED') && <TradeReviewFields value={review} onChange={setReview} open={mode === 'close'} />}
        <div className="field full"><label htmlFor="dlg-notes">{t('Notes')}</label><textarea id="dlg-notes" value={f.notes} onChange={set('notes')} placeholder={mode === 'close' ? t('What went right or wrong?') : ''} /></div>
        {preview != null && (
          <div className="form-result"><span>{t('Entry {v} × {q}', { v: money(trade.entry_price), q: trade.quantity })}</span><span>{t('Realized P&L')} <b className={tone(preview)}>{signedMoney(preview)}</b></span></div>
        )}
        {error && <div className="form-result error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn secondary" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn" disabled={busy}>{t(busy ? 'Saving…' : mode === 'open' ? 'Open position' : mode === 'close' ? 'Close trade' : 'Save changes')}</button>
        </div>
      </form>
    </Modal>
  )
}

/** Returns [dialog element, opener]. */
export function useTradeDialog(): [ReactNode, (t: Trade, m: DialogMode) => void] {
  const [state, setState] = useState<{ trade: Trade; mode: DialogMode } | null>(null)
  const close = useCallback(() => setState(null), [])
  const el = state ? <Dialog key={state.trade.id + state.mode} trade={state.trade} mode={state.mode} onClose={close} /> : null
  return [el, (trade, mode) => setState({ trade, mode })]
}
