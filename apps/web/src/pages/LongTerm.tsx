import {useCompute51} from '../lib/useCompute51'
import WorkspaceTabs from '../components/living/WorkspaceTabs'
import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import FreshnessBar from '../components/longterm/FreshnessBar'
import PlanTab from '../components/longterm/PlanTab'
import ShortlistTab from '../components/longterm/ShortlistTab'
import StockTab from '../components/longterm/StockTab'
import Top10Tab from '../components/longterm/Top10Tab'
import TrackingTab from '../components/longterm/TrackingTab'
import RulesTab from '../components/longterm/RulesTab'
import SavedScansTab from '../components/longterm/SavedScansTab'
import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { isDemo } from '../lib/data'
import { etDay } from '../lib/marketClock'
import { activeCriteria, type LtCriteria } from '../lib/ltCriteria'
import type { ScreenRow } from '../lib/ltTypes'
import { freshness, latestInputs, loadLt, screenUniverse, type Freshness, type LtData, type LtInputsRow, type LtScreen, type SnapFacts } from '../lib/ltApi'
import { demoScreen, demoTrades } from '../lib/ltDemo'
import type { Trade } from '../lib/types'

export const LT_TABS = ['plan', 'shortlist', 'stock', 'top10', 'scans', 'tracking', 'rules'] as const
export type LtTab = typeof LT_TABS[number]
const TAB_TEXT: Record<LtTab, string> = {
  plan: 'Plan',
  shortlist: 'Shortlist',
  stock: 'Stock',
  top10: 'Top 10',
  scans: 'Saved scans',
  tracking: 'Tracking',
  rules: 'Rules',
}
const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/
/** Re-read while the data build is below 80% (spec §5), only while the page is visible. */
const POLL_MS = 60_000

/** What every tab reads. Built once per load in the page. */
export interface LtCtx {
  /** Today's New York date. */
  today: string
  demo: boolean
  data: LtData
  fresh: Freshness
  /** Newest saved inputs per company (companyKey). */
  inputs: Record<string, LtInputsRow>
  criteria: LtCriteria
  /** Active lt_criteria version; null = the built-in version 2. */
  criteriaVersion: number | null
  criteriaSkipped: number[]
  /** Screen results (screenFull.rows): every tab reads the same rows. null while no lt_metrics are loaded. */
  screen: ScreenRow[] | null
  /** The rule screen of every loaded lt_metrics row with the active rules and saved inputs (with its sector stats). */
  screenFull: LtScreen | null
  /** The store's trades (plus fictional long-term lots in demo mode). */
  trades: Trade[]
  /** Price, EPS, sector and size from the market-data snapshot, loaded on request (until lt_metrics is built). */
  facts: Record<string, SnapFacts>
  addFacts(f: Record<string, SnapFacts>): void
  reload(): Promise<void>
  openStock(s: string): void
  setTab(tab: LtTab): void
}

/** Long-term portfolio planner (spec §5): /long-term?tab=plan|shortlist|stock|top10|scans|tracking|rules&s=SYM.
 * Every tab is a rule check from the course lessons, not a recommendation. */
export default function LongTerm() {
  const t = useT()
  const { trades: storeTrades } = useStore()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab') ?? ''
  const tab: LtTab = (LT_TABS as readonly string[]).includes(raw) ? (raw as LtTab) : 'plan'
  const sParam = (params.get('s') ?? '').trim().toUpperCase()
  const symbol = SYMBOL_RE.test(sParam) ? sParam : ''
  const [today, setToday] = useState(() => etDay(Date.now()))
  const [data, setData] = useState<LtData | null>(null)
  const [facts, setFacts] = useState<Record<string, SnapFacts>>({})

  const reload = useCallback(async () => {
    const day = etDay(Date.now())
    setToday(day)
    try { setData(await loadLt(day)) } catch (e) {
      setData(d => ({ ...(d ?? { demo: isDemo, missing: null, metrics: {}, jobs: [], counts: { universe: null, facts: null }, priceDay: null, nportAsOf: null, criteriaRows: [], inputs: [] }), error: (e as Error).message }))
    }
  }, [])
  useEffect(() => { reload() }, [reload])

  const fresh = useMemo(() => (data ? freshness({ universe: data.counts.universe, facts: data.counts.facts, priceDay: data.priceDay, jobs: data.jobs, nportAsOf: data.nportAsOf, today }) : null), [data, today])

  useEffect(() => {
    if (isDemo || !fresh?.building) return
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') reload() }, POLL_MS)
    return () => window.clearInterval(id)
  }, [fresh?.building, reload])

  const trades = useMemo(() => (isDemo ? [...storeTrades, ...demoTrades(today)] : storeTrades), [storeTrades, today])
  const inputs = useMemo(() => latestInputs(data?.inputs ?? []), [data])
  const active = useMemo(() => activeCriteria(data?.criteriaRows ?? []), [data])
  // One screen for every tab (Plan, Top 10, Shortlist, Stock): lt_metrics with the active rules and the saved inputs,
  // re-run when either changes. Demo mode has fictional metrics, so it runs the same code; demoScreen only without them.
  const request=useMemo(()=>{
    const metrics=Object.values(data?.metrics??{})
    if(metrics.length<40||metrics.length>3000||isDemo)return null
    const values=Object.fromEntries(Object.entries(inputs).map(([key,row])=>[key,{...row.data,urls:{}}]))
    return {mode:'screen' as const,metrics,criteria:active.criteria,inputs:values,today}
  },[data,active.criteria,inputs,today])
  const ranked=useCompute51<'screen'>(request)
  const screenFull = useMemo<LtScreen | null>(() => {
    if(ranked!==null)return ranked??null
    const metrics = data?.metrics ?? {}
    if (Object.keys(metrics).length) return screenUniverse(metrics, active.criteria, inputs, today)
    return isDemo ? { rows: demoScreen(today), stats: { minN: 0, universe: {}, sectors: {} }, ctx: { today } } : null
  }, [data, active.criteria, inputs, today,ranked])
  const screen = screenFull?.rows ?? null
  const addFacts = useCallback((f: Record<string, SnapFacts>) => setFacts(cur => ({ ...cur, ...f })), [])
  const setTab = useCallback((x: LtTab) => setParams(p => { p.set('tab', x); return p }), [setParams])
  const openStock = useCallback((s: string) => setParams(p => { p.set('tab', 'stock'); p.set('s', s); return p }), [setParams])
  const tabsId = useId()

  const ctx: LtCtx | null = data && fresh ? {
    today, demo: isDemo, data, fresh, inputs, criteria: active.criteria, criteriaVersion: active.version, criteriaSkipped: active.skipped,
    screen, screenFull, trades, facts, addFacts, reload, openStock, setTab,
  } : null

  return (
    <div className="stack lt-page">
      <WorkspaceTabs id={tabsId} label={t('Long-term plan sections')} className="lt-tabs"
        tabs={LT_TABS.map(id => ({ id, label: t(TAB_TEXT[id]) }))} selected={tab} onSelect={setTab} />
      {isDemo && <p className="lt-demo-note">{t('Fictional example data · not market prices')} · {t('Eight made-up companies show how the planner works. Nothing here is fetched or sent to AI.')}</p>}
      <FreshnessBar fresh={fresh} data={data} />
      {data?.error && <p className="risk-note danger" role="alert">{t('The long-term data could not be loaded: {msg}', { msg: data.error })}</p>}
      <div role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`} tabIndex={0}>
        {!ctx || ranked===undefined ? <Skeleton /> : <>
          {tab === 'plan' && <PlanTab ctx={ctx} />}
          {tab === 'shortlist' && <ShortlistTab ctx={ctx} />}
          {tab === 'stock' && <StockTab ctx={ctx} symbol={symbol} />}
          {tab === 'top10' && <Top10Tab ctx={ctx} />}
          {tab === 'scans' && <SavedScansTab ctx={ctx} />}
          {tab === 'tracking' && <TrackingTab ctx={ctx} />}
          {tab === 'rules' && <RulesTab ctx={ctx} />}
        </>}
      </div>
      <p className="subtle top10-note lt-footer">{t('Rule check from the lessons, not a recommendation')}</p>
    </div>
  )
}

function Skeleton() {
  const t = useT()
  return (
    <article className="card lt-skeleton" aria-busy="true" aria-label={t('Loading…')}>
      {[0, 1, 2, 3].map(i => <div key={i} className="lt-skel-row" />)}
    </article>
  )
}
