import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { usePref } from '../../lib/prefs'
import { compact, money } from '../../lib/format'
import type { MarketData } from '../../lib/market'
import { emptyPins, isLtPins, LT_PINS_MAX, type LtPins } from '../../lib/ltTypes'
import { isIncluded, toggleInclude, type SavedLoad } from '../../lib/analyzeView'
import { useWhen } from './PriceSection'
import { Missing } from './Section'

const NO_PINS: LtPins = emptyPins()
export type { SavedLoad }

function Saved({ label, load, pick }: { label: string; load: SavedLoad; pick: 'thesis' | 'risks' }) {
  const t = useT()
  const when = useWhen()
  let body
  if (load.state === 'loading') body = <p className="subtle" role="status">{t('Loading…')}</p>
  else if (load.state === 'error') body = <p className="az-reason"><span aria-hidden="true">! </span>{t('Your saved notes could not be loaded.')} {t('Reason')}: {t(load.reason)}</p>
  else {
    const v = load[pick]
    const part = load.partialError
    const partText = part && t(part.source === 'research' ? 'Your research notes and decisions could not be loaded.' : 'Your long-term calculator notes could not be loaded.')
    body = !v && part ? (
      // Not found in the source that loaded, but the other one failed: the note may be there.
      <p className="az-reason" role="alert"><span aria-hidden="true">! </span>{partText} {t('Reason')}: {t(part.reason)}</p>
    ) : v ? (
      <>
        <p className="az-user-text" dir="auto">{v.text}</p>
        <small className="az-src">{v.from === 'longterm' ? t('Saved with the long-term calculator inputs · {d}', { d: when(v.at, false) })
          : v.from === 'decision' ? t('From the decision you recorded · {d}', { d: when(v.at, false) })
            : t('From the open research draft (not saved as a decision)')}</small>
        {/* The long-term notes take precedence over decisions and the draft (savedThesis), so say when they failed. */}
        {part?.source === 'longterm' && <small className="az-src"><span aria-hidden="true">! </span>{partText} {t('A note saved there would be shown instead.')}</small>}
      </>
    ) : <p className="az-not-entered"><b>{t('Not entered')}</b> <span className="subtle">{t('Write it in section 5 (my assumptions) or when recording a decision.')}</span></p>
  }
  return <div className="az-saved"><h3 className="az-sub-title">{t(label)}</h3>{body}</div>
}

/** Section 1: who the company is, what it does, and what you wrote about it; the secondary actions sit under it. */
export default function SummarySection({ symbol, data, name, saved, failed, onAnalyze }: {
  symbol: string
  data: MarketData | null
  /** Company name from the search pick, when the market data has none. */
  name: string | null
  saved: SavedLoad
  /** Market data failed: say so instead of "no description". */
  failed: boolean
  onAnalyze(s: string): void
}) {
  const t = useT()
  const { watchlist, addWatch } = useStore()
  const [pins, setPins] = usePref<LtPins>('ltPins', NO_PINS, isLtPins)
  const p = data?.profile
  const title = p?.name && p.name !== symbol ? p.name : name
  const watched = watchlist.some(w => w.symbol === symbol)
  const included = isIncluded(pins, symbol)
  const ident = [p?.exchange, p?.sector, p?.industry].filter(Boolean)
  return (
    <div className="az-summary">
      <div className="az-ident">
        {p?.image && <img src={p.image} alt="" className="stock-logo" onError={e => (e.currentTarget.style.display = 'none')} />}
        <div className="az-ident-text">
          <div className="az-name"><span className="ticker" dir="ltr">{symbol}</span>{title && <span className="az-company" dir="auto">{title}</span>}</div>
          {ident.length > 0 ? <div className="subtle" dir="auto">{ident.join(' · ')}</div>
            : <div className="subtle">{t(failed ? 'Sector not shown: market data did not load' : 'Sector not reported by the data source')}</div>}
        </div>
      </div>

      {p?.description
        ? <p className="az-desc" dir="ltr" lang="en">{p.description}</p>
        : <p className="az-empty-line">{t(failed ? 'Business description not shown: market data did not load.' : 'Business description is unavailable from the data source.')}</p>}

      <div className="az-saved-grid">
        <Saved label="My thesis" load={saved} pick="thesis" />
        <Saved label="My risks" load={saved} pick="risks" />
      </div>

      <div className="az-actions" role="group" aria-label={t('Actions')}>
        {watched
          ? <span className="az-done"><span aria-hidden="true">✓ </span>{t('On the watchlist')} · <Link to="/opportunities">{t('Open')}</Link></span>
          : <button type="button" className="btn secondary" onClick={() => addWatch({ symbol, company: title ?? null, note: null }).catch(() => { /* the store shows the error */ })}>{t('Add to watchlist')}</button>}
        <Link className="btn" to={`/?symbol=${encodeURIComponent(symbol)}`}>{t('Plan trade')}</Link>
        <Link className="btn secondary" to={`/?buy=${encodeURIComponent(symbol)}`}>{t('Long-term purchase')}</Link>
        <Link className="btn secondary" to={`/research?s=${encodeURIComponent(symbol)}`}>{t('Record a decision')}</Link>
        <button type="button" className={`btn secondary${included ? ' on' : ''}`} aria-pressed={included} onClick={() => setPins(toggleInclude(pins, symbol, LT_PINS_MAX))}>
          {included ? <><span aria-hidden="true">✓ </span>{t('In the long-term plan · remove')}</> : t('Include in the long-term plan')}
        </button>
      </div>
      <p className="hint">{t('Including a name pins it into the long-term plan first (the same pin as the plan’s Stock tab).')} <Link to={`/long-term?tab=stock&s=${encodeURIComponent(symbol)}`}>{t('Open it in the long-term plan')}</Link></p>

      {(p || (data?.peers.length ?? 0) > 0) && (
        <details className="lt-details">
          <summary>{t('Company details and peers')}</summary>
          {p && (
            <dl className="kv az-kv">
              <dt>{t('Country')}</dt><dd>{p.country ?? <Missing reason="Not reported by the data source" short />}</dd>
              <dt>CEO</dt><dd dir="auto">{p.ceo ?? <Missing reason="Not reported by the data source" short />}</dd>
              <dt>{t('Employees')}</dt><dd className="az-num">{p.employees != null ? <bdi>{p.employees.toLocaleString('en-US')}</bdi> : <Missing reason="Not reported by the data source" short />}</dd>
              <dt>{t('Website')}</dt><dd>{p.website ? <a href={p.website} target="_blank" rel="noopener noreferrer" dir="ltr">{p.website.replace(/^https?:\/\//, '')}</a> : <Missing reason="Not reported by the data source" short />}</dd>
            </dl>
          )}
          {data && data.peers.length > 0 && (
            <>
              <h3 className="az-sub-title">{t('Related stocks')}</h3>
              <ul className="az-peers">
                {data.peers.map(peer => (
                  <li key={peer.symbol}>
                    <span className="az-peer-id"><span className="ticker" dir="ltr">{peer.symbol}</span>{peer.name && <span className="company" dir="auto">{peer.name}</span>}</span>
                    <span className="az-num subtle">{peer.price != null ? <bdi>{money(peer.price)}</bdi> : null}{peer.marketCap != null ? <> · {t('Market cap')} <bdi>${compact(peer.marketCap)}</bdi></> : null}</span>
                    <button type="button" className="btn sm secondary" onClick={() => onAnalyze(peer.symbol)}>{t('Analyze')}</button>
                  </li>
                ))}
              </ul>
              <p className="hint">{t('Peers in the same sector and industry')}</p>
            </>
          )}
        </details>
      )}
    </div>
  )
}
