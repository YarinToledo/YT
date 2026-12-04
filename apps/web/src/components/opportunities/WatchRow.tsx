import { Link } from 'react-router-dom'
import { useLang, type T } from '../../lib/i18n'
import { ibkrLabelText } from '../../lib/ibkrPrices'
import { px, shortDate, signedMoney, signedPct } from '../../lib/format'
import { clockLabel, WATCH_RECENT_MIN, WATCH_REASON_KEYS, type WatchRow as Row } from '../../lib/watchView'

const Clock = ({ at, now }: { at: number; now: number }) => <bdi dir="ltr">{clockLabel(at, now)}</bdi>

/** Price cell: the price with the time it belongs to and where it came from, or the reason there is none. */
function PriceCell({ row, now, t }: { row: Row; now: number; t: T }) {
  if (row.state !== 'ok' || row.price == null) {
    const reason = row.state === 'missing' && row.quoteError
      ? t('No quote for this symbol ({e})', { e: row.quoteError })
      : t(WATCH_REASON_KEYS[row.state === 'ok' ? 'missing' : row.state])
    return (
      <span className="wl-missing">
        <b>{row.state === 'loading' ? t('Loading price…') : t('No price')}</b>
        {row.state !== 'loading' && <span className="wl-sub">{reason}</span>}
      </span>
    )
  }
  // An IBKR fallback is a close or a delayed bar: its own data time is the label, not the retrieval freshness.
  if (row.source === 'IBKR' && row.ibkr) return <IbkrPrice row={row} ibkr={row.ibkr} now={now} t={t} />
  const freshness = row.old ? 'old' : row.origin === 'fresh' ? 'fresh' : 'cached'
  return (
    <span className="wl-val">
      <span className="wl-price-num">{px(row.price)}</span>
      <span className="wl-sub">
        {row.source === 'Finnhub' && <>Finnhub · </>}
        {row.quoteTime != null
          ? <>{t('Quote')} <Clock at={row.quoteTime} now={now} /></>
          : row.fetchedAt != null ? <>{t('Retrieved')} <Clock at={row.fetchedAt} now={now} /></> : t('Retrieval time unknown')}
      </span>
      <span className={`wl-fresh ${freshness}`}>
        <i aria-hidden="true" />
        {freshness === 'old' ? t('Older than {min} min · refresh to update', { min: WATCH_RECENT_MIN })
          : freshness === 'fresh' ? t('From the last refresh') : t('From this browser’s cache')}
        {row.quoteTime != null && row.fetchedAt != null && <> · {t('retrieved')} <Clock at={row.fetchedAt} now={now} /></>}
      </span>
    </span>
  )
}

function IbkrPrice({ row, ibkr, now, t }: { row: Row; ibkr: NonNullable<Row['ibkr']>; now: number; t: T }) {
  const { lang } = useLang()
  return (
    <span className="wl-val">
      <span className="wl-price-num">{px(row.price)}</span>
      <span className="wl-sub"><bdi dir="ltr">IBKR</bdi> · {ibkrLabelText(ibkr, now, t, lang)}</span>
    </span>
  )
}

function ChangeCell({ row, t }: { row: Row; t: T }) {
  if (row.state !== 'ok') return <span className="wl-sub">{t('Needs a price')}</span>
  if (row.direction == null) return <span className="wl-sub">{t('Daily change not received')}</span>
  const tone = row.direction === 'up' ? 'positive' : row.direction === 'down' ? 'negative' : ''
  const arrow = row.direction === 'up' ? '▲' : row.direction === 'down' ? '▼' : '■'
  const label = row.direction === 'up' ? t('Up today') : row.direction === 'down' ? t('Down today') : t('Unchanged today')
  return (
    <span className={`wl-val ${tone}`}>
      <span className="wl-arrow" aria-hidden="true">{arrow}</span>
      <span className="wl-sr">{label} </span>
      {row.changePct != null ? signedPct(row.changePct / 100) : signedMoney(row.change!)}
      {row.changePct != null && row.change != null && <span className="wl-sub">{signedMoney(row.change)}</span>}
    </span>
  )
}

/** One watchlist row: a grid on desktop, stacked on phones (≤760px). */
export default function WatchRow({ row, now, t, onRemove }: { row: Row; now: number; t: T; onRemove(row: Row): void }) {
  return (
    <li className="wl-row">
      <div className="wl-id">
        <span className="ticker"><bdi dir="ltr">{row.symbol}</bdi></span>
        {row.company && <span className="wl-company">{row.company}</span>}
        {row.note && <span className="wl-note">{row.note}</span>}
        <span className="wl-meta">
          {t('Added {d}', { d: shortDate(row.createdAt) })} · {row.trades === 0 ? t('No recorded trades') : row.trades === 1 ? t('1 recorded trade') : t('{n} recorded trades', { n: row.trades })}
        </span>
      </div>
      <div className="wl-cell wl-price">
        <span className="wl-label">{t('Price')}</span>
        <PriceCell row={row} now={now} t={t} />
      </div>
      <div className="wl-cell wl-change">
        <span className="wl-label">{t('Today')}</span>
        <ChangeCell row={row} t={t} />
      </div>
      <div className="wl-actions">
        <Link className="btn sm secondary" to={`/analyze?s=${encodeURIComponent(row.symbol)}`}>{t('Analyze')}</Link>
        <Link className="btn sm secondary" to={`/?symbol=${encodeURIComponent(row.symbol)}`}>{t('Plan trade')}</Link>
        <button type="button" className="btn sm danger" onClick={() => onRemove(row)} aria-label={t('Remove {s} from the watchlist', { s: row.symbol })}>{t('Remove')}</button>
      </div>
    </li>
  )
}
