import { useT } from '../lib/i18n'
import type { Trade } from '../lib/types'
import { useTradeDialog } from './TradeDialog'

/** Keys this note emits (Hebrew in portfolio-he.ts). */
export const MISSING_EXIT_KEYS = Object.freeze({
  one: '1 closed trade: missing exit price. It is not included in the realized P&L or the statistics.',
  many: '{n} closed trades: missing exit price. They are not included in the realized P&L or the statistics.',
  fix: 'Add exit price: {s}',
  /** Cash and value: the trade's cost is counted as returned with no gain or loss (the formula is unchanged). */
  cash: 'The account value and the available cash assume these trades closed at break-even (their cost came back with no gain or loss).',
  /** Equity, the risk base, makes the same assumption. */
  equity: 'The equity and the risk limits assume these trades closed at break-even (their cost came back with no gain or loss).',
})

/** Closed trades without an exit price have an unknown result (UX review §4.6): they are left out of realized totals and
 * statistics. This says so wherever those totals are shown, with a way to open each trade in the existing edit dialog
 * (TradeDialog) to record the exit. Renders nothing when there are none. */
export default function MissingExitNote({ trades, assumes }: { trades: Trade[]; assumes?: 'cash' | 'equity' }) {
  const t = useT()
  const [dialog, openDialog] = useTradeDialog()
  // The edit dialog is rendered outside the live region (it is a form, not a status) and stays mounted when the list
  // empties, so a save that fixes the last trade does not unmount it mid-submit.
  if (trades.length === 0) return <>{dialog}</>
  return <>
    <div className="risk-note missing-exit" role="status">
      <span className="warn"><span aria-hidden="true">! </span>{trades.length === 1 ? t(MISSING_EXIT_KEYS.one) : t(MISSING_EXIT_KEYS.many, { n: trades.length })}</span>
      {assumes && <span className="missing-exit-assumes"> {t(MISSING_EXIT_KEYS[assumes])}</span>}
      <div className="btn-row" style={{ marginTop: 8 }}>
        {trades.map(tr => (
          <button type="button" key={tr.id} className="btn secondary sm" onClick={() => openDialog(tr, 'edit')}>
            {t(MISSING_EXIT_KEYS.fix, { s: `⁦${tr.symbol}⁩` })}
          </button>
        ))}
      </div>
    </div>
    {dialog}
  </>
}
