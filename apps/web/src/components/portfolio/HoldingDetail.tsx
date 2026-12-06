import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../../lib/store'
import { useT, type T } from '../../lib/i18n'
import { money, pct, px, qty, shortDate, signedMoney, signedPct, tone } from '../../lib/format'
import { recordedStop, recordedTarget, type HoldingGroup, type SharedField } from '../../lib/holdingsView'
import type { Horizon } from '../../lib/portfolio'
import { useTradeDialog } from '../TradeDialog'
import { horizonLocked, NO_STOP_HORIZON } from '../../lib/validate'

const HORIZON_LABEL: Record<string, string> = { LONG_TERM: 'Long term', SHORT_TERM: 'Short term' }
export const horizonLabel = (h: Horizon | undefined) => (h ? HORIZON_LABEL[h] : 'Unclassified')

/** Sign arrow next to a P&L figure, so colour is never the only signal. */
export function PnlArrow({ n }: { n: number | null }) {
  if (n == null || n === 0) return null
  return <span className="hl-arrow" aria-hidden="true">{n > 0 ? '▲' : '▼'}</span>
}

function shared(f: SharedField<number>, t: T) {
  if (f.kind === 'none') return <span className="subtle">{t('Not recorded')}</span>
  if (f.kind === 'mixed') return <span className="subtle">{t('Differs by purchase · see below')}</span>
  return <span className="num">{px(f.value)}</span>
}

/**
 * Detail of one holding (all open lots of one symbol and side): totals, then each lot with its own
 * stop, target, horizon and the existing close / edit dialogs (TradeDialog, as on the positions table).
 */
export default function HoldingDetail({ group, id }: { group: HoldingGroup; id?: string }) {
  const { updateTrade } = useStore()
  const t = useT()
  const [dialog, openDialog] = useTradeDialog()
  const [saving, setSaving] = useState<string | null>(null)
  const isLong = group.direction === 'LONG'

  // Same call the holdings table used before (PortfolioSummary): one lot at a time.
  async function classify(tradeId: string, value: string) {
    const lot = group.lots.find(l => l.trade.id === tradeId)?.trade
    if (lot && horizonLocked(lot) && value !== 'LONG_TERM') return
    setSaving(tradeId)
    try { await updateTrade(tradeId, { investment_horizon: (value || null) as Horizon }) } catch { /* the store shows the error */ }
    finally { setSaving(null) }
  }

  const horizonText = group.horizon.kind === 'mixed' ? t('Differs by purchase · see below') : t(horizonLabel(group.horizon.kind === 'same' ? group.horizon.value : null))

  return (
    <div className="hl-detail" id={id}>
      <dl className="hl-facts">
        <div><dt>{t('Quantity')}</dt><dd className="num">{qty(group.quantity)}</dd></div>
        <div><dt>{group.lots.length > 1 ? t('Average entry (by quantity)') : t('Entry')}</dt><dd className="num">{px(group.avgEntry)}</dd></div>
        <div><dt>{t('Cost')}</dt><dd className="num">{money(group.cost)}</dd></div>
        <div><dt>{t('Fees (recorded)')}</dt><dd className="num">{money(group.fees)}</dd></div>
        <div><dt>{t('Stop loss')}</dt><dd>{shared(group.stop, t)}</dd></div>
        <div><dt>{t('Target')}</dt><dd>{shared(group.target, t)}</dd></div>
        {isLong && <div><dt>{t('Investment horizon')}</dt><dd>{horizonText}</dd></div>}
        <div><dt>{t('Direction')}</dt><dd>{t(group.direction)}</dd></div>
      </dl>
      {isLong && group.horizon.kind === 'same' && group.horizon.value == null && <p className="hl-note">{t('No investment horizon is set. Choose one per purchase below so the long / short split counts it.')}</p>}
      <div className="hl-detail-links"><Link className="btn secondary sm" to={`/analyze?s=${encodeURIComponent(group.symbol)}`}>{t('Analyze {s}', { s: group.symbol })}</Link></div>

      <h3 className="hl-lots-title">{isLong
        ? (group.lots.length === 1 ? t('Purchase') : t('Purchases ({n})', { n: group.lots.length }))
        : (group.lots.length === 1 ? t('Short sale') : t('Short sales ({n})', { n: group.lots.length }))}</h3>
      <ul className="hl-lots">
        {group.lots.map(({ trade: lot, row, weight }, i) => {
          const stop = recordedStop(lot)
          const target = recordedTarget(lot)
          return (
            <li key={lot.id} className="hl-lot">
              <div className="hl-lot-head">
                <strong>{isLong ? t('Purchase {n}', { n: i + 1 }) : t('Short sale {n}', { n: i + 1 })}</strong>
                <span className="subtle">{lot.opened_at ? t('Opened {d}', { d: shortDate(lot.opened_at) }) : t('No open date recorded')}</span>
              </div>
              <dl className="hl-facts hl-lot-facts">
                <div><dt>{t('Quantity')}</dt><dd className="num">{qty(lot.quantity)}</dd></div>
                <div><dt>{t('Entry')}</dt><dd className="num">{px(lot.entry_price)}</dd></div>
                <div><dt>{t('Fees (recorded)')}</dt><dd className="num">{money(lot.fees)}</dd></div>
                <div><dt>{t('Stop loss')}</dt><dd>{stop == null ? <span className="subtle">{t('Not recorded')}</span> : <span className="num">{px(stop)}</span>}</dd></div>
                <div><dt>{t('Target')}</dt><dd>{target == null ? <span className="subtle">{t('Not recorded')}</span> : <span className="num">{px(target)}</span>}</dd></div>
                {isLong && <div><dt>{t('Value')}</dt><dd className="num">{row?.value == null ? <span className="subtle">{t('No price')}</span> : money(row.value)}</dd></div>}
                {isLong && <div><dt>{t('P&L since entry')}</dt><dd className={`num ${row?.gain == null ? '' : tone(row.gain)}`}>{row?.gain == null ? <span className="subtle">{t('No price')}</span> : <><PnlArrow n={row.gain} />{signedMoney(row.gain)} <small>{signedPct(row.gainPct)}</small></>}</dd></div>}
                {isLong && weight != null && <div><dt>{t('Weight of holdings')}</dt><dd className="num">{pct(weight, 1)}{group.weightBasis === 'cost' && <small className="subtle"> {t('by cost')}</small>}</dd></div>}
              </dl>
              <div className="hl-lot-actions">
                {isLong && (
                  <label className="hl-horizon">
                    <span>{t('Investment horizon')}</span>
                    <select aria-label={t('Horizon for {s}', { s: lot.symbol })} value={lot.investment_horizon ?? ''} disabled={saving != null} onChange={e => classify(lot.id, e.target.value)} title={horizonLocked(lot) ? t(NO_STOP_HORIZON) : undefined}>
                      <option value="" disabled={horizonLocked(lot)}>{t('Unclassified')}</option>
                      <option value="LONG_TERM">{t('Long term')}</option>
                      <option value="SHORT_TERM" disabled={horizonLocked(lot)}>{t('Short term')}</option>
                    </select>
                    {horizonLocked(lot) && <small className="subtle">{t(NO_STOP_HORIZON)}</small>}
                  </label>
                )}
                <div className="row-actions">
                  <button type="button" className="btn sm" onClick={() => openDialog(lot, 'close')}>{t('Close')}</button>
                  <button type="button" className="btn sm secondary" onClick={() => openDialog(lot, 'edit')}>{t('Edit')}</button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {dialog}
    </div>
  )
}
