import { isPortfolioView } from '../lib/navSection'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { AccountDataUnavailable } from '../components/PortfolioSummary'
import LivingHome from '../components/living/LivingHome'
import '../components/portfolio/livingGlobe.css'
import PortfolioResearch, { type ResearchSymbol } from '../components/portfolio/PortfolioResearch'
import PortfolioHeader from '../components/portfolio/PortfolioHeader'
import AttentionStrip from '../components/portfolio/AttentionStrip'
import AllocationSplit from '../components/portfolio/AllocationSplit'
import HoldingsList, { useHoldingQuotes } from '../components/portfolio/HoldingsList'
import Top10Card from '../components/Top10Card'
import CashFlowsCard from '../components/CashFlowsCard'
import EquityChart from '../components/EquityChart'
import RiskPanel from '../components/RiskPanel'
import PositionsTable from '../components/PositionsTable'
import TradePlanner from '../components/TradePlanner'
import LongTermEntry, { type LongTermPrefill } from '../components/portfolio/LongTermEntry'
import ActivityFeed from '../components/ActivityFeed'
import { useSystemBeat } from '../components/SystemStatus'
import { useT } from '../lib/i18n'
import { money, pct, signedMoney, tone, dateTime } from '../lib/format'
import { tradeStats } from '../lib/calc'
import { useStore } from '../lib/store'
import { usePref } from '../lib/prefs'
import { isDemo } from '../lib/data'
import { isAllocModel, type AllocModel } from '../lib/allocation'
import { systemStatus } from '../lib/systemStatus'
import { buildPortfolioView } from '../lib/portfolioView'
import { canShowAccountData, loadErrorReason } from '../lib/loadState'

/** Unused on screen (dead code per the UX review §4.14); kept exported so nothing that imports it breaks. */
export function MetricCards() {
  const store = useStore()
  if (!canShowAccountData(store)) return <AccountDataUnavailable />
  return <MetricCardsLoaded />
}

function MetricCardsLoaded() {
  const { settings, trades, usage, capital } = useStore()
  const t = useT()
  const s = tradeStats(trades)
  const ret = s.net / capital
  return (
    <section className="grid metrics">
      <article className="card"><div className="metric-label">{t('Portfolio equity')}</div><div className="metric-value">{money(usage.equity)}</div><div className="metric-foot">{t('Started at {v}', { v: money(settings.starting_capital) })}</div></article>
      <article className="card"><div className="metric-label">{t('Total P&L')}</div><div className={`metric-value ${tone(s.net)}`}>{signedMoney(s.net)}</div><div className="metric-foot">{t('{v} return · realized', { v: pct(ret) })}</div></article>
      <article className="card"><div className="metric-label">{t('Win rate')}</div><div className="metric-value">{pct(s.winRate, 0)}</div><div className="metric-foot">{t('{w}W · {l}L · {c} closed', { w: s.wins, l: s.losses, c: s.closed })}</div></article>
      <article className="card"><div className="metric-label">{t('Open positions')}</div><div className={`metric-value ${usage.positionsFull ? 'warn' : ''}`}>{String(usage.openCount).padStart(2, '0')}</div><div className="metric-foot">{t('Maximum {n} positions', { n: settings.max_open_positions })}</div></article>
    </section>
  )
}

export default function Overview() {
  const store = useStore()
  // Before a successful load the store holds placeholders (starting capital 1,000, no trades):
  // show the "not loaded" card instead of any account total, list, chart, risk panel or cash-flow card.
  if (!canShowAccountData(store)) return <><AccountDataUnavailable /><Top10Card /></>
  return <OverviewLoaded />
}

/** A failed refresh after a successful load: the numbers on screen are the last loaded ones (step 1 behaviour). */
function StaleDataNote() {
  const { status, error, loadedAt, retry } = useStore()
  const t = useT()
  if (status !== 'error' || loadedAt == null) return null
  return (
    <div className="risk-note" role="status">
      {t('The last refresh failed. Showing data loaded at {time}.', { time: dateTime(new Date(loadedAt).toISOString()) })} {t(loadErrorReason(error))}{' '}
      <button className="btn secondary sm" onClick={() => { retry() }}>{t('Try again')}</button>
      {error && <details className="load-error-details"><summary className="subtle">{t('Details')}</summary><code dir="ltr" style={{ overflowWrap: 'anywhere' }}>{error}</code></details>}
    </div>
  )
}

/** The long-term model pref, or null when the user never saved one (the view then labels 75/25 as the default). */
const isModelOrNull = (v: unknown): v is AllocModel | null => v === null || isAllocModel(v)

function OverviewLoaded() {
  const { trades, capital, settings, flowsAvailable, cashFlows } = useStore()
  const t = useT()
  const { hash, search } = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const portfolio = isPortfolioView(hash, search)

  // ---- data for the view model (composed from existing functions; no formula lives in this page)
  // One quote source for the whole screen (header, split, attention strip and the holdings list), so a single
  // "Refresh prices" updates every number. The hook is request-order guarded and fetches every open symbol.
  const q = useHoldingQuotes()
  const [research, setResearch] = useState<ResearchSymbol | null>(null)
  const researchPanel = useRef<HTMLDetailsElement>(null)
  const [model] = usePref<AllocModel | null>('allocModel', null, isModelOrNull)
  const beat = useSystemBeat()
  const system = useMemo(() => systemStatus({ beat: beat.beat, loaded: beat.loaded, now: beat.now, demo: isDemo, checkFailed: beat.checkFailed, lastCheck: beat.lastCheck }), [beat])
  const vm = useMemo(() => buildPortfolioView({
    trades,
    capital,
    startingCapital: settings.starting_capital,
    flowsAvailable,
    flowCount: cashFlows.length,
    quotes: q.quotes,
    now: q.now,
    fetchedAt: q.fetchedAt,
    quotesFailed: q.failed,
    refreshing: q.busy,
    targetLongPct: model?.basePct ?? null,
    system,
    demo: isDemo,
  }), [trades, capital, settings.starting_capital, flowsAvailable, cashFlows.length, q.quotes, q.now, q.fetchedAt, q.failed, q.busy, model, system])

  // ---- primary action: the existing new-trade flow (TradePlanner), opened in place under the header.
  // A trade sent from the scanner / day plan (?symbol=…) must land on an open planner.
  const planner = useRef<HTMLElement>(null)
  const [planning, setPlanning] = useState(() => params.has('symbol'))
  const [longTerm, setLongTerm] = useState(() => params.has('buy'))
  const handoff = params.get('symbol')
  // ?buy=SYM[&price=…&shares=…] (research decision, stock analysis): the long-term purchase form, prefilled. Read once;
  // the form keeps its own state after that.
  const buy = params.get('buy')
  const buyPrice = params.get('price')
  const buyShares = params.get('shares')
  const [prefill, setPrefill] = useState<LongTermPrefill | undefined>(undefined)
  useEffect(() => {
    if (!buy) return
    const num = (v: string | null) => (v && Number(v) > 0 ? v : undefined)
    setPrefill({ symbol: /^[A-Z0-9.\-]{1,12}$/i.test(buy) ? buy.toUpperCase() : undefined, price: num(buyPrice), shares: num(buyShares) })
    setPlanning(false)
    setLongTerm(true)
    // A copy: mutating the router's params in place would hide the values from a second effect run.
    const next = new URLSearchParams(params)
    for (const k of ['buy', 'price', 'shares']) next.delete(k)
    navigate({ pathname: '/', hash: '#portfolio-detail', search: next.toString() }, { replace: true })
  }, [buy, buyPrice, buyShares, params, navigate])
  // Scroll once the prefilled form has rendered (it remounts on a new symbol).
  useEffect(() => {
    if (!prefill) return
    const frame = requestAnimationFrame(() => document.getElementById('new-long-term')?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [prefill])
  useEffect(() => {
    if (!handoff) return
    setLongTerm(false)
    setPlanning(true)
    const frame = requestAnimationFrame(() => document.getElementById('new-trade')?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [handoff, params])
  const openPlanner = () => {
    setLongTerm(false)
    setPlanning(true)
    requestAnimationFrame(() => planner.current?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }))
  }
  // ---- second action: a long-term purchase (LongTermEntry: shares or amount, no risk sizing, stop optional).
  const openLongTerm = () => {
    setPlanning(false)
    setLongTerm(true)
    requestAnimationFrame(() => document.getElementById('new-long-term')?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }))
  }

  // ---- /#open-positions (where /positions and More → Open Positions go) opens "More in the portfolio", where the open
  // and planned trades with their actions are, and scrolls to it.
  const [moreOpen, setMoreOpen] = useState(hash === '#open-positions')
  useEffect(() => { if (hash === '#open-positions') setMoreOpen(true) }, [hash])

  // ---- /#holdings scrolls to the list once the page has rendered.
  useEffect(() => {
    if (hash !== '#holdings' && hash !== '#open-positions') return
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(frame)
  }, [hash])

  // Open and planned trades with their close / edit / open / delete actions (PositionsTable). Kept under "More in the
  // portfolio" because planned trades and their actions are not part of the holdings list.
  const active = trades
    .filter(x => x.status === 'OPEN' || x.status === 'PLANNED')
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'OPEN' ? -1 : 1))

  if (!portfolio) return <div className="overview"><StaleDataNote /><LivingHome view={vm} /></div>

  return (
    <div className="overview">
      <StaleDataNote />
      <div id="portfolio-detail" tabIndex={-1} className="ttt-home-portfolio-detail">
        <PortfolioHeader
          view={vm}
          onRefresh={() => { void q.refresh() }}
          action={<>
            <button type="button" className="btn overview-primary" aria-expanded={planning} aria-controls="new-trade" onClick={openPlanner}>{t('Record trade')}</button>
            <button type="button" className="btn secondary overview-primary" aria-expanded={longTerm} aria-controls="new-long-term" onClick={openLongTerm}>{t('Long-term purchase')}</button>
          </>}
        />
      </div>
      {vm.attention.length > 0 && <AttentionStrip items={vm.attention} />}

      {planning && (
        <section id="new-trade" className="overview-planner" aria-label={t('Record trade')}>
          <div className="overview-planner-bar">
            <button type="button" className="btn secondary sm" onClick={() => {
              setPlanning(false)
              if (handoff) {
                const next = new URLSearchParams(params)
                for (const key of ['symbol', 'entry', 'stop', 'target', 'setup', 'direction']) next.delete(key)
                navigate({ pathname: '/', hash: '#portfolio-detail', search: next.toString() }, { replace: true })
              }
            }}>{t('Close')}</button>
          </div>
          <TradePlanner ref={planner} />
        </section>
      )}
      {longTerm && (
        <section id="new-long-term" className="overview-planner" aria-label={t('Long-term purchase')}>
          <div className="overview-planner-bar">
            <button type="button" className="btn secondary sm" onClick={() => setLongTerm(false)}>{t('Close')}</button>
          </div>
          <LongTermEntry key={prefill?.symbol ?? ''} prefill={prefill} onDone={() => setLongTerm(false)} />
        </section>
      )}

      <div className="portfolio-dashboard portfolio-focused">
        <HoldingsList prices={q} onResearch={item => {
          setResearch(item)
          if (researchPanel.current) {
            researchPanel.current.open = true
            researchPanel.current.querySelector('summary')?.focus({ preventScroll: true })
            researchPanel.current.scrollIntoView({ block: 'nearest' })
          }
        }} />
        <details className="deep-analysis portfolio-research-tools" ref={researchPanel}>
          <summary>{t('Company Research')}</summary>
          <PortfolioResearch selected={research} onSelect={setResearch} holdings={q} />
        </details>
      </div>
      <details className="deep-analysis portfolio-performance">
        <summary>{t('Performance and allocation')}</summary>
        <div className="portfolio-insights">
          <EquityChart adjustable />
          <AllocationSplit view={vm} />
        </div>
      </details>
      {/* CashFlowsCard is its own <details>, collapsed by default. */}
      <CashFlowsCard />

      <details id="open-positions" className="deep-analysis overview-more" open={moreOpen} onToggle={e => setMoreOpen((e.currentTarget as HTMLDetailsElement).open)}>
        <summary>{t('More in the portfolio')}</summary>
        <div className="overview-more-body">
          <PositionsTable title={t('Open Positions')} subtitle={t('Open and planned trades · manual entry')} trades={active} />
          <RiskPanel />
          <ActivityFeed />
          <Top10Card />
        </div>
      </details>
    </div>
  )
}

function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}
