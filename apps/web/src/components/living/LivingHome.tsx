import { lazy, Suspense } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { money, px, signedPct, tone } from '../../lib/format'
import { REASON_KEYS, type PortfolioView } from '../../lib/portfolioView'
import { clockLabel, watchRows } from '../../lib/watchView'
import { ibkrLabelText } from '../../lib/ibkrPrices'
import { useWatchQuotes } from '../../pages/MarketWatch'
import EquityChart from '../EquityChart'
import Icon from '../Icon'
import GlassSurface from './GlassSurface'
import TradingWordmark from './TradingWordmark'

const Globe = lazy(() => import('../portfolio/LivingGlobe'))

const ROOMS = [
  ['#portfolio-detail', 'My portfolio', 'Holdings and performance', 'positions'],
  ['/analyze', 'Stock Analysis', 'Company data and valuation', 'analyze'],
  ['/research', 'Research', 'Decisions and investment policy', 'research'],
  ['/scanner', 'Strategy Scanner', 'Strategy checks and results', 'hot'],
  ['/plan', 'Today', 'Trading plan and risk', 'plan'],
  ['/research?tab=principles', 'Principles', 'Research and investing principles', 'longterm'],
] as const

/** The source prototype's three-column composition. All cards use the app's existing data and links. */
export default function LivingHome({ view, onPortfolio }: { view: PortfolioView; onPortfolio: () => void }) {
  const { t, lang } = useLang()
  const dir = lang === 'he' ? 'rtl' : 'ltr'
  const { watchlist, trades } = useStore()
  const shortlist = watchlist.slice(0, 5)
  const watch = useWatchQuotes(shortlist.map(x => x.symbol).join(','))
  const rows = watchRows(shortlist, trades, watch.quotes, watch)
  const missing = view.value.reason
  const quoteAge = view.quotes.fetchedAt
  return (
    <section className="ttt-home" aria-label={t('Home')}>
      <div className="ttt-home-scene">
        <div className="ttt-home-center" dir={dir}>
          <TradingWordmark eager />
          <Suspense fallback={<div className="ttt-home-globe-placeholder" aria-hidden="true" />}><Globe showWordmark={false} /></Suspense>
          <Link className="btn ttt-home-cta" to="/analyze">{t('Start researching a stock')}<Icon name="analyze" size={19} /></Link>
        </div>
        <GlassSurface className="ttt-home-watch" dir={dir} aria-labelledby="ttt-home-watch-heading">
          <h2 id="ttt-home-watch-heading"><Icon name="watch" size={20} />{t('Watchlist')}</h2>
          {watch.demo && <p className="ttt-home-source">{t('Prices are not available in demo mode')}</p>}
          {rows.length === 0 ? <p className="ttt-home-source">{t('Your watchlist is empty. Add a symbol below, or from Stock Analysis and the scan results.')}</p> : (
            <ul className="ttt-home-watchlist">
              {rows.map(row => {
                const price = row.state === 'ok' ? row.price : null
                const source = row.ibkr ? <><bdi>IBKR</bdi> · {ibkrLabelText(row.ibkr, watch.now, t, lang)}</>
                  : row.quoteTime != null ? <><bdi>{row.source ?? 'FMP'}</bdi> · {t('Quote')} <bdi>{clockLabel(row.quoteTime, watch.now)}</bdi></>
                    : row.fetchedAt != null ? <><bdi>{row.source ?? 'FMP'}</bdi> · {t('Retrieved')} <bdi>{clockLabel(row.fetchedAt, watch.now)}</bdi></> : t('Retrieval time unknown')
                return <li key={row.symbol}>
                  <Link to={`/analyze?s=${encodeURIComponent(row.symbol)}`}>
                    <div className="ttt-home-instrument"><bdi dir="ltr">{row.symbol}</bdi>{row.company && <small>{row.company}</small>}</div>
                    <div className="ttt-home-price">
                      <bdi>{price != null ? px(price) : t(row.state === 'loading' ? 'Loading price…' : 'No price')}</bdi>
                      {price != null && <small>{source}{!row.ibkr && row.old && <> · {t('Earlier quote')}</>}</small>}
                    </div>
                    {price != null && row.changePct != null && !row.old && !row.ibkr && <bdi className={`ttt-home-change ${tone(row.changePct)}`}>{signedPct(row.changePct / 100)}</bdi>}
                  </Link>
                </li>
              })}
            </ul>
          )}
          <Link className="ttt-home-panel-link" to="/watch">{t('Open watchlist')}<Icon name="watch" size={15} /></Link>
        </GlassSurface>
        <GlassSurface className="ttt-home-portfolio" dir={dir} aria-labelledby="ttt-home-portfolio-heading">
          <h2 id="ttt-home-portfolio-heading"><Icon name="positions" size={20} />{t('My portfolio')}</h2>
          <div className="ttt-home-value-label">{t('Estimated portfolio value')}</div>
          <div className="ttt-home-value">{view.value.value == null ? t('Not available') : <bdi>{money(view.value.value)}</bdi>}</div>
          {missing ? <p className="ttt-home-source">{t(REASON_KEYS[missing.code], { symbols: missing.symbols?.join(', ') ?? '' })}</p>
            : <p className="ttt-home-source">{t('See price sources below')}{quoteAge != null && <> · {t('Retrieved')} <bdi>{clockLabel(quoteAge, view.quotes.now)}</bdi></>}</p>}
          <EquityChart compact days={90} />
          <Link className="ttt-home-panel-link" to="/#portfolio-detail" onClick={onPortfolio}>{t('Open my portfolio')}<Icon name="positions" size={16} /></Link>
        </GlassSurface>
      </div>
      <nav className="ttt-home-tiles" aria-label={t('Trading shortcuts')}>
        {ROOMS.map(([to, label, description, icon]) => (
          <Link to={to} key={to} onClick={to.startsWith('#') ? onPortfolio : undefined}>
            <span className="ttt-home-tile-icon"><Icon name={icon} size={29} /></span>
            <b>{t(label)}</b><small>{t(description)}</small>
          </Link>
        ))}
      </nav>
    </section>
  )
}
