import { useSearchParams } from 'react-router-dom'
import { useT } from '../lib/i18n'
import MarketWatch from './MarketWatch'
import Scanner from './Scanner'
import HotStocks from './HotStocks'

/**
 * "Opportunities & watch": one home for the watchlist and the two stock sources. Each tab renders the existing page
 * unchanged (/watch, /scanner and /hot keep working on their own). The open tab lives in the URL as ?tab=.
 */
const TABS = ['watch', 'scan', 'hot'] as const
type Tab = typeof TABS[number]
const TAB_TEXT: Record<Tab, string> = { watch: 'Watchlist', scan: 'Scan', hot: 'Hot Stocks' }

export default function Opportunities() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') ?? ''
  const tab: Tab = (TABS as readonly string[]).includes(raw) ? (raw as Tab) : 'watch'
  const select = (x: Tab) => setParams(p => { p.set('tab', x); return p })

  return (
    <div className="opportunities">
      <div className="lt-tabs" role="tablist" aria-label={t('Opportunities & watch sections')}>
        {TABS.map(x => (
          <button key={x} type="button" role="tab" id={`opp-tab-${x}`} aria-controls="opp-panel" aria-selected={tab === x}
            className={tab === x ? 'active' : ''} onClick={() => select(x)}>{t(TAB_TEXT[x])}</button>
        ))}
      </div>
      <div id="opp-panel" role="tabpanel" aria-labelledby={`opp-tab-${tab}`} className="opportunities-panel">
        {tab === 'watch' && <MarketWatch />}
        {tab === 'scan' && <Scanner />}
        {tab === 'hot' && <HotStocks />}
      </div>
    </div>
  )
}
