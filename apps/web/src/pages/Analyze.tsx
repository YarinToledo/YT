import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { fetchMarketData, type CacheInfo, type MarketData } from '../lib/market'
import { isDemo } from '../lib/data'
import { ANALYSIS_DEMO } from '../lib/analysis-demo'
import { researchApi, type CompanyHit, type Decision } from '../lib/research/api'
import type { Draft, Policy } from '../lib/research/engine'
import type { LtInputsRow } from '../lib/ltApi'
import { companyKey } from '../lib/shareClass'
import {
  COLLAPSED, draftFor, lensTarget, marketState, parseLens, projectionsView, savedNotesLoad,
  type Lens, type SavedLoad, type SearchChoice, type SectionId,
} from '../lib/analyzeView'
import AnalysisMap from '../components/AnalysisMap'
import Icon from '../components/Icon'
import CompanySearch from '../components/analyze/CompanySearch'
import { Section } from '../components/analyze/Section'
import SummarySection from '../components/analyze/SummarySection'
import PriceSection from '../components/analyze/PriceSection'
import ReportedData from '../components/analyze/ReportedData'
import Projections, { type ProjectionsLoad } from '../components/analyze/Projections'
import StockOutlook from '../components/analyze/StockOutlook'
import TechnicalSection from '../components/analyze/TechnicalSection'

// The calculators and rule checks carry the long-term rule engine: load them on first use (as the plan pages are).
const LongTermSections = lazy(() => import('../components/analyze/LongTermSections'))

const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/
type Market = { loading: boolean; error: string | null; data: (MarketData & { cache?: CacheInfo }) | null }
type ResearchLoad = { state: 'loading' | 'ready' | 'error'; reason?: string; draft: Draft | null; policy: Policy | null; decisions: Decision[] }

/** What the research desk (/agents) still embeds: only some sections. */
const FOCUS_SECTIONS: Record<'technical' | 'news', readonly SectionId[]> = {
  technical: ['price', 'technical'],
  news: ['summary', 'reported'],
}

/**
 * Stock analysis (/analyze, UX review §5 ג): search by name or symbol, then one page in seven sections:
 * 1 summary · 2 price and chart · 3 reported data · 4 projections · 5 my assumptions and value · 6 rule checks ·
 * 7 technical. ?s=SYMBOL picks the stock, ?lens=summary|reported|value|rules|technical|news opens and scrolls to one.
 * `focus` keeps the research desk's embedded technical and news views working.
 */
export default function Analyze({ focus = 'all' }: { focus?: 'all' | 'technical' | 'news' }) {
  const t = useT()
  const { watchlist } = useStore()
  const [params, setParams] = useSearchParams()
  const raw = (params.get('s') ?? '').trim().toUpperCase()
  const current = SYMBOL_RE.test(raw) ? raw : null
  const lens = parseLens(params.get('lens'))
  const only = focus === 'all' ? null : FOCUS_SECTIONS[focus]
  const shows = (id: SectionId) => !only || only.includes(id)

  // ---- market data (one provider call per symbol, cached 6 h in the browser; Refresh forces a new call)
  const [market, setMarket] = useState<Market>({ loading: false, error: null, data: null })
  const [reload, setReload] = useState<{ s: string; n: number } | null>(null)
  const force = reload != null && reload.s === current
  useEffect(() => {
    if (!current) { setMarket({ loading: false, error: null, data: null }); return }
    let alive = true
    setMarket(m => ({ loading: true, error: null, data: force && m.data?.symbol === current ? m.data : null }))
    const request = isDemo && current === ANALYSIS_DEMO.symbol ? Promise.resolve(ANALYSIS_DEMO) : fetchMarketData(current, force)
    request
      .then(data => { if (alive) setMarket({ loading: false, error: null, data }) })
      .catch(e => { if (alive) setMarket(m => ({ loading: false, error: (e as Error).message, data: m.data })) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, reload])
  const state = marketState({ symbol: current, loading: market.loading, error: market.error, data: market.data, demo: isDemo && market.data === ANALYSIS_DEMO })
  const refresh = useCallback(() => { if (current) setReload(r => ({ s: current, n: (r?.n ?? 0) + 1 })) }, [current])

  // ---- the user's own notes: research draft and decisions (once), long-term inputs (per save)
  const [research, setResearch] = useState<ResearchLoad>({ state: 'loading', draft: null, policy: null, decisions: [] })
  const researchAsked = useRef(false)
  useEffect(() => {
    if (!current || researchAsked.current || focus === 'technical') return
    researchAsked.current = true
    researchApi.load()
      .then(r => setResearch({ state: 'ready', draft: r.draft, policy: r.policy, decisions: r.decisions }))
      .catch(e => setResearch({ state: 'error', reason: (e as Error).message, draft: null, policy: null, decisions: [] }))
  }, [current, focus])

  const [ltRows, setLtRows] = useState<{ state: 'loading' | 'ready' | 'error'; reason?: string; byCompany: Record<string, LtInputsRow> }>({ state: 'loading', byCompany: {} })
  const loadInputs = useCallback(async () => {
    try {
      // ltApi belongs to the long-term chunk; importing it on demand keeps it out of the main bundle.
      const [{ listInputs, latestInputs }, { etDay }] = await Promise.all([import('../lib/ltApi'), import('../lib/marketClock')])
      setLtRows({ state: 'ready', byCompany: latestInputs(await listInputs(etDay(Date.now()))) })
    } catch (e) { setLtRows({ state: 'error', reason: (e as Error).message, byCompany: {} }) }
  }, [])
  const ltAsked = useRef(false)
  useEffect(() => {
    if (!current || ltAsked.current || focus !== 'all') return
    ltAsked.current = true
    loadInputs()
  }, [current, focus, loadInputs])
  const ltRow = current && ltRows.state === 'ready' ? ltRows.byCompany[companyKey(current)] ?? null : null

  const saved: SavedLoad = useMemo(() => savedNotesLoad({
    symbol: current,
    research,
    lt: { state: ltRows.state, reason: ltRows.reason, row: ltRow },
    ltWanted: focus === 'all',
  }), [current, research, ltRows, ltRow, focus])
  const projections: ProjectionsLoad = ltRows.state === 'error' ? { state: 'error', reason: ltRows.reason ?? 'Error' }
    : ltRows.state === 'loading' ? { state: 'loading' } : { state: 'ready', view: projectionsView(ltRow) }

  // ---- search: a pick sets ?s (and keeps the hit, so SEC filings need no second lookup)
  const [hit, setHit] = useState<CompanyHit | null>(null)
  function choose(c: SearchChoice) {
    const s = c.kind === 'company' ? c.hit.ticker.toUpperCase() : c.symbol
    setHit(c.kind === 'company' ? c.hit : null)
    setParams(p => { p.set('s', s); p.delete('lens'); return p })
    return { status: 'Showing the analysis below.' }
  }
  const selectSymbol = (s: string) => { setHit(null); setParams(p => { p.set('s', s); p.delete('lens'); return p }); window.scrollTo?.({ top: 0 }) }
  const name = market.data?.profile?.name && market.data.profile.name !== current ? market.data.profile.name : hit && hit.ticker.toUpperCase() === current ? hit.name : null

  // ---- collapsed sections and ?lens
  const [open, setOpen] = useState<Record<SectionId, boolean>>(() => initialOpen(lens, focus))
  useEffect(() => { setOpen(initialOpen(parseLens(params.get('lens')), focus)) }, [current]) // eslint-disable-line react-hooks/exhaustive-deps
  const setSection = (id: SectionId, o: boolean) => setOpen(cur => (cur[id] === o ? cur : { ...cur, [id]: o }))
  function goTo(l: Lens, write = true) {
    const { section, anchor } = lensTarget(l)
    if (COLLAPSED.includes(section)) setSection(section, true)
    if (write) setParams(p => { p.set('lens', l); return p }, { replace: true })
    scrollWhenReady(anchor)
  }
  // A link with ?lens= scrolls there once the sections exist (after the market data settles).
  const scrolled = useRef<string>('')
  useEffect(() => {
    if (!current || !lens || state.kind === 'loading') return
    const key = `${current}|${lens}`
    if (scrolled.current === key) return
    scrolled.current = key
    goTo(lens, false)
  }, [current, lens, state.kind]) // eslint-disable-line react-hooks/exhaustive-deps

  const failed = state.kind === 'failed'
  const data = market.data
  const searchLabel = current ? (name ? `${name} · ${current}` : current) : null

  return (
    <div className={`stack stock-analysis az-page${focus === 'all' ? ' ttt-analysis' : ''}`}>
      <article className="card az-search-card">
        {focus === 'all' && (
          <div className="ttt-analysis-identity">
            <span className="ttt-analysis-emblem"><Icon name="analyze" size={22} /></span>
            <span dir="ltr" lang="en">TTT <span aria-hidden="true">/</span> STOCK ANALYSIS</span>
          </div>
        )}
         {!isDemo && focus==='all' && <Link className="r1entry" to={current?'/research-agent?s='+encodeURIComponent(current):'/research-agent'}>TTT Research 1.0 · מחקר אוטומטי</Link>}
        <CompanySearch id="az-company-search"  label="Company name or symbol" placeholder="NVIDIA, MSFT or פלנטיר"
          idleStatus="Search by company name (English or Hebrew) or type a symbol and press Enter."
          loadingStatus="Opening the analysis…" selectedLabel={searchLabel} allowSymbol onChoose={choose} />
        {!current && watchlist.length > 0 && (
          <div className="chips az-quick" aria-label={t('From your watchlist')}>
            {watchlist.slice(0, 12).map(w => <button key={w.symbol} type="button" className="chip" dir="ltr" onClick={() => selectSymbol(w.symbol)}>{w.symbol}</button>)}
          </div>
        )}
        {isDemo && (
          <div className="demo-analysis-note">
            <span>{t('Demo: only the fictional example has data here.')}</span>
            <button className="btn secondary sm" type="button" onClick={() => selectSymbol(ANALYSIS_DEMO.symbol)}>{t('Explore GOOGL example')}</button>
          </div>
        )}
      </article>

      {!current && (
        <div className="analysis-empty">
          <h2>{t('Choose a stock to begin')}</h2>
          <p>{t('Search by company name or symbol to see its summary, price, reported figures, your projections and assumptions, the rule checks and the technical view.')}</p>
        </div>
      )}

      {current && (
        <>
          {focus === 'all' && <AnalysisMap selected={lens} onSelect={id => goTo(id)} />}

          {shows('summary') && (
            <Section id="summary" n={1} title="Summary">
              <SummarySection symbol={current} data={data} name={name} saved={saved} failed={failed} onAnalyze={selectSymbol} />
            </Section>
          )}

          {shows('price') && (
            <Section id="price" n={2} title="Price and chart">
              <PriceSection data={data} state={state} onRefresh={refresh} />
            </Section>
          )}

          {shows('reported') && (
            <Section id="reported" n={3} title="Reported data" note="Grouped, with the source and period beside each figure">
              {state.kind === 'loading' ? <p className="subtle" role="status">{t('Loading market data…')}</p>
                : <ReportedData symbol={current} data={data} failedReason={failed ? state.reason : null} hit={hit && hit.ticker.toUpperCase() === current ? hit : null} />}
            </Section>
          )}

          {shows('projections') && (
            <Section id="projections" n={4} title="Stock outlook and entry assessment">
              <StockOutlook key={current} symbol={current} draft={draftFor(research.draft, current)} policy={research.policy}
                market={data?.symbol === current && !failed ? data : null} />
              <details className="lt-details">
                <summary>{t('Saved valuation assumptions')}</summary>
                <Projections load={projections} onEdit={() => { goTo('value'); requestAnimationFrame(() => document.getElementById('az-inputs')?.scrollIntoView({ block: 'start' })) }} />
              </details>
            </Section>
          )}

          {(shows('value') || shows('rules')) && (
            <Suspense fallback={<p className="subtle">{t('Loading…')}</p>}>
              <LongTermSections symbol={current} openValue={open.value} openRules={open.rules} onToggle={setSection}
                research={{ state: research.state, draft: draftFor(research.draft, current), policy: research.policy }}
                onSaved={loadInputs} snapshotPrice={isDemo ? null : data?.profile?.price ?? null} />
            </Suspense>
          )}

          {shows('technical') && (
            <Section id="technical" n={7} title="Technical" note="Computed from the daily price history" collapsible open={open.technical} onToggle={o => setSection('technical', o)}>
              {data && data.bars.length > 0 ? <TechnicalSection data={data} />
                : <p className="az-empty-line">{state.kind === 'loading' ? t('Loading market data…') : failed ? t('Not shown: market data did not load.') : t('No price history is available, so there is no technical view.')}</p>}
            </Section>
          )}

          {focus === 'all' && (
            <p className="subtle az-foot">
              {t('This screen organizes data and your own inputs. It does not recommend buying or selling.')}{' '}
              <Link to="/research?tab=decisions">{t('Decision log')}</Link> · <Link to="/research?tab=policy">{t('Investment policy')}</Link> · <Link to="/research?tab=principles">{t('Principles')}</Link>
            </p>
          )}
        </>
      )}
    </div>
  )
}

/** Scrolls to an anchor once it exists. Sections 5 and 6 come from a lazy chunk, so on a cold load the anchor may
 * appear a little later: retry each frame for about 3 s, then give up (the section is open either way). */
function scrollWhenReady(anchor: string, framesLeft = 180) {
  requestAnimationFrame(() => {
    const el = document.getElementById(anchor)
    if (el) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
    else if (framesLeft > 0) scrollWhenReady(anchor, framesLeft - 1)
  })
}

function initialOpen(lens: Lens | null, focus: 'all' | 'technical' | 'news'): Record<SectionId, boolean> {
  const o: Record<SectionId, boolean> = { summary: true, price: true, reported: true, projections: true, value: false, rules: false, technical: focus === 'technical' }
  if (lens) o[lensTarget(lens).section] = true
  return o
}
