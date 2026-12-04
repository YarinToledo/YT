import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { px, signedPct } from '../../lib/format'
import { checkQuote } from '../../lib/portfolioView'
import { useStore } from '../../lib/store'
import { useWatchQuotes } from '../../pages/MarketWatch'
import type { HoldingQuotes } from './HoldingsList'

export interface ResearchSymbol {
  symbol: string
  company: string | null
}

export default function PortfolioResearch({ selected, onSelect, holdings }: {
  selected: ResearchSymbol | null
  onSelect(item: ResearchSymbol): void
  holdings: HoldingQuotes
}) {
  const t = useT()
  const { watchlist, trades } = useStore()
  const preview = watchlist.slice(0, 6)
  const item = selected ?? preview[0] ?? trades.find(trade => trade.status === 'OPEN')
  const watch = useWatchQuotes(preview.map(entry => entry.symbol).join(','))
  const quoteFor = (symbol: string) => {
    const holding = holdings.quotes[symbol]
    const watched = watch.quotes[symbol]
    return (holding?.at ?? 0) > (watched?.at ?? 0) ? holding : watched ?? holding
  }
  const priceFor = (symbol: string) => checkQuote(quoteFor(symbol), Math.max(holdings.now, watch.now)).price
  const price = item && priceFor(item.symbol)
  const change = item && price != null ? quoteFor(item.symbol)?.changePct : null

  return (
    <aside className="portfolio-rail" aria-label={t('Company Research')}>
      <section className="card portfolio-research">
        <h2 className="card-title">{t('Company Research')}</h2>
        {item ? <>
          <div className="portfolio-stock" aria-live="polite">
            <strong><bdi>{item.symbol}</bdi></strong>
            {item.company && <span className="subtle"><bdi>{item.company}</bdi></span>}
            <div className="portfolio-stock-price">
              <bdi>{price != null ? px(price) : t('Not available')}</bdi>
              {change != null && <bdi className={change < 0 ? 'negative' : 'positive'}>{signedPct(change / 100)}</bdi>}
            </div>
          </div>
          <Link className="btn secondary" to={{ pathname: '/analyze', search: new URLSearchParams({ s: item.symbol }).toString() }}>{t('Stock Analysis')}</Link>
        </> : <Link className="btn secondary" to="/analyze">{t('Stock Analysis')}</Link>}
      </section>
      <section className="card portfolio-watch">
        <div className="card-head">
          <h2 className="card-title">{t('Watchlist')}</h2>
          <Link className="pf-link-btn" to="/opportunities">{t('Opportunities & watch')}</Link>
        </div>
        <ul>
          {preview.map(entry => {
            const latest = priceFor(entry.symbol)
            return <li key={entry.symbol}>
              <button type="button" aria-pressed={item?.symbol === entry.symbol} onClick={() => onSelect(entry)}>
                <bdi>{entry.symbol}</bdi><bdi>{latest != null ? px(latest) : t('Not available')}</bdi>
              </button>
            </li>
          })}
        </ul>
      </section>
    </aside>
  )
}
