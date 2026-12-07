import { Link } from 'react-router-dom'
import { px, qty } from '../../lib/format'
import { useLang } from '../../lib/i18n'
import type { Trade } from '../../lib/types'
import CompanyMark from './CompanyMark'
import GlassSurface from './GlassSurface'

export default function ActiveTrades({ trades }: { trades: readonly Trade[] }) {
  const { t, lang } = useLang()
  const open = trades.filter(trade => trade.status === 'OPEN')

  return (
    <GlassSurface className="ttt-home-trades" dir={lang === 'he' ? 'rtl' : 'ltr'} aria-labelledby="ttt-home-trades-heading">
      <div className="ttt-home-card-head">
        <h2 id="ttt-home-trades-heading">
          {t('Active trades')} <bdi className="ttt-home-trade-count">{open.length}</bdi>
        </h2>
        <Link to="/positions" className="ttt-home-panel-link">{t('Manage positions')}</Link>
      </div>
      {open.length ? (
        <table className="ttt-home-trade-table" aria-labelledby="ttt-home-trades-heading">
          <thead>
            <tr>
              <th scope="col">{t('Company')}</th>
              <th scope="col">{t('Direction')}</th>
              <th scope="col">{t('Entry')}</th>
              <th scope="col">{t('Qty')}</th>
            </tr>
          </thead>
          <tbody>
            {open.slice(0, 5).map(trade => (
              <tr key={trade.id}>
                <th scope="row">
                  <div className="ttt-home-company">
                    <CompanyMark symbol={trade.symbol} />
                    <span className="ttt-home-instrument">
                      <bdi dir="ltr">{trade.symbol}</bdi>
                      {trade.company && <small>{trade.company}</small>}
                    </span>
                  </div>
                </th>
                <td><span className={`ttt-home-direction ${trade.direction.toLowerCase()}`}>{t(trade.direction)}</span></td>
                <td><bdi dir="ltr">{px(trade.entry_price)}</bdi></td>
                <td><bdi dir="ltr">{qty(trade.quantity)}</bdi></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="ttt-home-source">{t('No active trades')}</p>}
    </GlassSurface>
  )
}
