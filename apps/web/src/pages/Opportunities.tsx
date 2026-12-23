import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useT } from '../lib/i18n'
import Icon from '../components/Icon'
import GlassSurface from '../components/living/GlassSurface'
import { WatchSection } from './MarketWatch'
import { ScannerResults } from './Scanner'

/**
 * "הזדמנויות ומעקב" (/opportunities): one screen, two sections.
 *  1. מעקב: the watchlist (WatchSection from MarketWatch.tsx).
 *  2. תוצאות, filtered by horizon:
 *     - יומי וסווינג: a link to Today's plan (/plan keeps its own results) and the two stock sources, Strategy Scanner
 *       and Hot Stocks, one at a time. They are different strategies, not duplicates, and keep their own order.
 *     - טווח ארוך: links to the Shortlist and Top 10 tabs of /long-term (they stay there).
 * /watch and /hot keep working on their own; /scanner redirects to ?src=scan.
 *
 * URL: ?h=short|long and ?src=scan|hot. Old links keep working: ?tab=watch|scan|hot (the tabs of the previous version)
 * and ?tab=shortlist|top10 map onto the same state.
 */
export type Horizon = 'short' | 'long'
export type Source = 'scan' | 'hot'
export interface OppView { horizon: Horizon; source: Source; focus: 'watch' | 'results' | null }

const SHORT_ALIASES = new Set(['short', 'day', 'daily', 'swing', 'intraday'])
const LONG_ALIASES = new Set(['long', 'lt', 'long-term', 'longterm'])

/** Reads the screen state from the URL. ?h and ?src win over the legacy ?tab. Unknown values fall back to the defaults. */
export function readOppParams(params: URLSearchParams): OppView {
  const tab = (params.get('tab') ?? '').toLowerCase()
  const h = (params.get('h') ?? '').toLowerCase()
  const src = (params.get('src') ?? '').toLowerCase()
  let horizon: Horizon = 'short'
  let source: Source = 'scan'
  let focus: OppView['focus'] = null
  if (tab === 'watch') focus = 'watch'
  else if (tab === 'scan' || tab === 'scanner') { source = 'scan'; focus = 'results' }
  else if (tab === 'hot') { source = 'hot'; focus = 'results' }
  else if (tab === 'shortlist' || tab === 'top10' || LONG_ALIASES.has(tab)) { horizon = 'long'; focus = 'results' }
  else if (tab === 'results') focus = 'results'
  if (SHORT_ALIASES.has(h)) { horizon = 'short'; focus = 'results' }
  else if (LONG_ALIASES.has(h)) { horizon = 'long'; focus = 'results' }
  if (src === 'scan' || src === 'scanner') source = 'scan'
  else if (src === 'hot') source = 'hot'
  return { horizon, source, focus }
}

/** The new URL params after a filter change: drops the legacy ?tab and keeps anything else on the URL. */
export function writeOppParams(params: URLSearchParams, next: { horizon: Horizon; source: Source }): URLSearchParams {
  const p = new URLSearchParams(params)
  p.delete('tab')
  p.set('h', next.horizon)
  if (next.horizon === 'short') p.set('src', next.source); else p.delete('src')
  return p
}

function LinkCard({ to, ico, label, desc }: { to: string; ico: string; label: string; desc: string }) {
  return (
    <Link to={to} className="more-link opp-link">
      <span className="more-ico"><Icon name={ico} /></span>
      <span className="more-copy"><b>{label}</b><small>{desc}</small></span>
      <span className="more-chev" aria-hidden="true">›</span>
    </Link>
  )
}

export default function Opportunities() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const watchOnly=params.get('tab')==='watch'&&!params.has('h')
  const combined=!watchOnly&&!params.has('src')&&!params.has('tab')&&!params.has('h')
  const nav=useNavigate()
  const view = readOppParams(params)
  const [gen, setGen] = useState(0)
  const [reloaded, setReloaded] = useState(false)
  const watchRef = useRef<HTMLElement>(null)
  const resultsRef = useRef<HTMLElement>(null)

  // Deep links (?tab=hot, ?h=long) open at the section they name. The shell scrolls new pages to the top after this
  // effect runs, so wait one tick.
  useEffect(() => {
    const el = view.focus === 'results' ? resultsRef.current : view.focus === 'watch' ? watchRef.current : null
    if (!el) return
    const id = window.setTimeout(() => el.scrollIntoView({ block: 'start' }), 0)
    return () => window.clearTimeout(id)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const select = (next: Partial<{ horizon: Horizon; source: Source }>) =>
    setParams(p => writeOppParams(p, { horizon: next.horizon ?? view.horizon, source: next.source ?? view.source }), { replace: true })

  // The sections expose no refresh callback, so a refresh remounts them: each one loads again what it loads on open
  // (the watchlist prices, the saved worker scan, the saved Hot Stocks scan). A new scan is started inside a source.
  // While a section has a call in flight (a scan, a paid AI ranking, a price request) a remount would drop its result
  // and re-enable its button, so the refresh waits until every section is idle.
  const [busy, setBusy] = useState<Record<'watch' | 'results', boolean>>({ watch: false, results: false })
  const onWatchBusy = useCallback((b: boolean) => setBusy(cur => (cur.watch === b ? cur : { ...cur, watch: b })), [])
  const onResultsBusy = useCallback((b: boolean) => setBusy(cur => (cur.results === b ? cur : { ...cur, results: b })), [])
  const anyBusy = busy.watch || busy.results
  function refresh() { if (anyBusy) return; setGen(g => g + 1); setReloaded(true) }

  const horizons: [Horizon, string][] = [['short', 'Daily and swing'], ['long', 'Long term']]

  return (
    <div className="opportunities">
      <div className="switch6" dir="rtl" role="group" aria-label="איתור ומעקב">
       <button aria-pressed={!watchOnly&&!combined} disabled={anyBusy} onClick={()=>nav('/opportunities?src=scan')}>סריקות</button>
       <button aria-pressed={watchOnly} disabled={anyBusy} onClick={()=>nav('/opportunities?tab=watch')}>מעקב</button>
       <button aria-pressed={combined} disabled={anyBusy} onClick={()=>nav('/opportunities')}>משולב</button>
      </div>
      <header className="opp-head ttt-glass">
        <p className="opp-intro">{t('Your watchlist and the results of the strategy checks. Check results, not recommendations.')}</p>
        <div className="opp-head-action">
          <button type="button" className="btn opp-refresh" onClick={refresh} disabled={anyBusy} aria-describedby={anyBusy ? 'opp-refresh-wait' : undefined}>{t('Refresh results')}</button>
          {anyBusy && <p className="opp-refresh-note" id="opp-refresh-wait">{t('Available when the running request in a section finishes.')}</p>}
          <p className="opp-refresh-note">{t('Reloads saved results and watchlist prices. A new scan is started inside each source.')}</p>
          <p className="opp-sr" role="status" aria-live="polite">{reloaded ? t('Sections reloaded. Each section shows the time of its own data.') : ''}</p>
        </div>
      </header>

      <details open={watchOnly||view.focus==='watch'||combined}>
      <summary id="opp-watch-title">{t('Watch')}</summary>
      <section ref={watchRef} className="opp-section ttt-glass" aria-labelledby="opp-watch-title">

        <WatchSection key={`watch-${gen}`} embedded={!watchOnly} onBusy={onWatchBusy} />
      </section></details>

      {!watchOnly&&<>
      <section ref={resultsRef} className="opp-section" aria-labelledby="opp-results-title">
        <div className="opp-section-head">
          <h2 className="opp-section-title" id="opp-results-title">{t('Results')}</h2>
          <p className="opp-section-note">{t('Each source keeps its own order. Passing a check is not a probability of profit.')}</p>
        </div>

        <div className="opp-filter" role="group" aria-label={t('Horizon')}>
          {horizons.map(([h, label]) => (
            <button key={h} type="button" aria-pressed={view.horizon === h} className={view.horizon === h ? 'active' : ''}
              onClick={() => select({ horizon: h })}>{t(label)}</button>
          ))}
        </div>

        {view.horizon === 'short' ? (
          <GlassSurface className="opp-results">
            <LinkCard to="/plan" ico="plan" label={t("Today's plan")}
              desc={t("Today's day-trading and swing results are in Today's plan, with the session freshness line.")} />
            <div className="opp-source">
              <ScannerResults key={`scan-${gen}`} embedded onBusy={onResultsBusy} />
            </div>
          </GlassSurface>
        ) : (
          <GlassSurface className="opp-results">
            <p className="opp-section-note">{t('Long-term results stay in the long-term plan.')}</p>
            <ul className="more-list">
              <li><LinkCard to="/long-term?tab=shortlist" ico="longterm" label={t('Shortlist')}
                desc={t('Every stock in the long-term data, checked against the lesson rules. In the long-term plan.')} /></li>
              <li><LinkCard to="/long-term?tab=top10" ico="longterm" label={t('Top 10')}
                desc={t('The yearly Top 10 review and the screen status of each name. In the long-term plan.')} /></li>
            </ul>
          </GlassSurface>
        )}
      </section></>}
    </div>
  )
}
