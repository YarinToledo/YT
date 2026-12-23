import Brief5 from '../pulse/Brief5'
import Ticket from '../pulse/Desk4'
import { useNavigate, useLocation } from 'react-router-dom'
import pages4 from '../pulse/pages.json'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import PlanRiskStrip from '../components/PlanRiskStrip'
import PlanRow, { ROW_DISCLAIMER, Tx, useLocalVars } from '../components/PlanRow'
import PlanSettings, { usePlanSettings } from '../components/PlanSettings'
import SessionBar, { BAR_BANNERS } from '../components/SessionBar'
import { isDemo } from '../lib/data'
import { useT } from '../lib/i18n'
import type { SessionRow } from '../lib/intraday'
import { etDay, etParts, sessionInfo } from '../lib/marketClock'
import { DEMO_NAME, demoRows } from '../lib/planDemo'
import { sessionRowsFromScan } from '../lib/planEngine'
import { riskBudget } from '../lib/planSizing'
import { usePref } from '../lib/prefs'
import { ACT_NOW_MIN, loadPlanView, loadScanInputs, loadSessionBars, PLAN_DISCLAIMER, tradesOpenedOn, type PlanView, type SectionId } from '../lib/sessionData'
import { useStore } from '../lib/store'
import { canShowAccountData } from '../lib/loadState'
import { AccountDataUnavailable } from '../components/PortfolioSummary'

const isUnit = (v: unknown): v is 'pct' | 'usd' => v === 'pct' || v === 'usd'
const isStr = (v: unknown): v is string => typeof v === 'string'
const tk = (key: string) => key

/** Under each section title (spec §5 "Sections"). */
const SECTION_HINT: Readonly<Record<SectionId, string>> = {
  now: tk('Triggered today, or armed in the last {n} minutes of data'),
  preopen: tk('Orders placed before the open (good till cancelled, limits), and rows that wait for the opening candles'),
  open: tk('Rules read from the opening candles: Gap, Day After, Bollinger option 1, IPO day 2'),
  live: tk('Rules found during the session: Spring, SCR, SCM, Reversal'),
  closed: tk('What the rule’s orders did today, not your fills'),
  near: tk('One required check failed: shown for learning, not a plan'),
}

/** Refresh cadence (spec §5 "Refresh"): every 60 s from 09:00 ET to 30 minutes after the close, every 5 minutes at
 * other times of a session day, never on closed days (null). */
function pollEveryMs(now: number): number | null {
  const p = etParts(now)
  const info = sessionInfo(p.day)
  if (!info.open || info.closeMin == null) return null
  return p.min >= 9 * 60 && p.min <= info.closeMin + 30 ? 60_000 : 300_000
}

/** "Today's trading plan" (/plan, spec §5): one column of collapsible sections built from the course rules. Every row
 * is a rule check from the course lessons, not a recommendation; statuses describe what the rule's order would have
 * done on the bars we have, not your fills. Data comes from sessionData.loadPlanView (the backend's day_plan rows, the
 * browser engine on the evening scan, or the fictional demo day). */
/** Amounts here come from the account settings and equity, which are placeholders until the account data loads. */
export default function TodayPlan() {
  if (!canShowAccountData(useStore())) return <AccountDataUnavailable />
  return <TodayPlanPage />
}

function TodayPlanPage() {
  const navigate=useNavigate()
  const {search}=useLocation()
  const direct=/^\?(focus=ticket|desk=)/.test(search)
  const t = useT()
  const lv = useLocalVars()
  const { settings, usage, trades, watchlist } = useStore()
  const planSettings = usePlanSettings()
  const settingsKey = JSON.stringify(planSettings)
  const [riskUnit] = usePref<'pct' | 'usd'>('riskUnit', 'pct', isUnit)
  const [riskUsd] = usePref<string>('riskUsd', '', isStr)
  const budget = riskBudget({ riskUnit, riskUsd }, usage.tradingCapital, settings.risk_per_trade_pct)

  const [wall, setWall] = useState(() => Date.now())          // the clock ticks every 30 s
  const today = etDay(wall)
  // The journal's trades opened today (ET), for the lesson's 2-trades-a-day limit (risk-full@15:38-15:50). They count for
  // today's session only: the next session shown in the evening starts at 0 (sessionData.loadPlanView).
  const dayTrades = useMemo(() => tradesOpenedOn(trades, today), [trades, today])
  const takenKey = dayTrades.taken.join(',')
  const [view, setView] = useState<PlanView | null>(null)
  const [busy, setBusy] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [openSecs, setOpenSecs] = useState<Partial<Record<SectionId, boolean>>>({})
  const viewRef = useRef<PlanView | null>(null)
  const seq = useRef(0)
  const lastLoad = useRef(0)
  const demo = isDemo

  // Settings and the trade count feed the browser engine (scan and demo); a change rebuilds the view from scratch.
  const settingsRef = useRef(planSettings)
  settingsRef.current = planSettings
  const dayTradesRef = useRef(dayTrades)
  dayTradesRef.current = dayTrades
  const load = useCallback(async (incremental: boolean) => {
    const id = ++seq.current
    setBusy(true)
    lastLoad.current = Date.now()
    try {
      const v = await loadPlanView({ now: Date.now(), settings: settingsRef.current, tradesToday: dayTradesRef.current.n, takenToday: dayTradesRef.current.taken, prev: incremental ? viewRef.current : null })
      if (id !== seq.current) return
      viewRef.current = v
      setView(v)
    } finally {
      if (id === seq.current) setBusy(false)
    }
  }, [dayTrades.n, takenKey, settingsKey])

  useEffect(() => { load(false) }, [load])

  // Clock tick and polling while the page is visible (never in demo mode, never on closed days).
  useEffect(() => {
    const id = window.setInterval(() => {
      const n = Date.now()
      setWall(n)
      if (demo || document.visibilityState !== 'visible') return
      const every = pollEveryMs(n)
      if (every != null && n - lastLoad.current >= every - 1_000) load(true)
    }, 30_000)
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const n = Date.now()
      setWall(n)
      if (!demo && pollEveryMs(n) != null && n - lastLoad.current > 15_000) load(true)
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible) }
  }, [load, demo])

  // Bars for a row's chart, loaded when the row opens: the demo's own rows; else the session_bars row; else the
  // evening scan's daily bars and the opening bars (D0), fetched once per day and kept.
  const scanRows = useRef<{ day: string; rows: Promise<SessionRow[] | null> } | null>(null)
  const loadBars = useCallback(async (symbol: string): Promise<SessionRow | null> => {
    const v = viewRef.current
    if (!v) return null
    if (v.source === 'demo') return demoRows(v.day).find(r => r.symbol === symbol) ?? null
    const live = (await loadSessionBars(v.day, [symbol]))?.find(r => r.symbol === symbol) ?? null
    if (live && (live.m5.length > 0 || live.daily.length > 1)) return live
    if (!scanRows.current || scanRows.current.day !== v.day) {
      const day = v.day
      // A scan view already holds the inputs: no second download
      const inputs = v.source === 'scan' && v.scan ? Promise.resolve(v.scan) : loadScanInputs(day)
      scanRows.current = {
        day,
        rows: inputs.then(inp => (inp ? sessionRowsFromScan(inp.candidates, inp.openingDay === day ? inp.opening : null, day) : null), () => null),
      }
    }
    return (await scanRows.current.rows)?.find(r => r.symbol === symbol) ?? live
  }, [])

  const now = view?.source === 'demo' ? view.now : wall
  const banners = (view?.banners ?? []).filter(b => !BAR_BANNERS.includes(b.id))
  const sections = (view?.sections ?? []).filter(s => s.items.length > 0)
  const nameOf = (symbol: string) => (view?.source === 'demo' ? t(DEMO_NAME) : watchlist.find(w => w.symbol === symbol)?.company ?? null)

  return (
    <div className="stack plan-page">
      <div className="vfour" dir="rtl"><details className="plan6" key={String(direct)} open={!direct}><summary>תוכנית היום ומגבלות הסיכון</summary><Brief5/></details><Ticket key={new URLSearchParams(search).get('desk')||'draft'} view={view} jump={(n:number)=>navigate(pages4[n-1].path)} /></div>
      <div id="session4" />
      <SessionBar view={view} now={now} demo={demo} busy={busy} onRefresh={() => load(false)} />
      <PlanRiskStrip budget={budget} tradesToday={view ? view.tradesToday : dayTrades.n} day={view && view.day !== today ? view.day : null}
        planSettings={planSettings} onOpenSettings={() => setShowSettings(true)} />

      {banners.map(b => (
        <p key={b.id} className={`plan-banner ${b.tone}`} role={b.tone === 'error' ? 'alert' : undefined}><Tx k={b.key} v={lv(b.vars)} /></p>
      ))}

      {view && sections.length > 0 && <p className="subtle plan-disclaimer">{t(ROW_DISCLAIMER)}</p>}

      {!view ? (
        <div className="plan-skeletons" aria-busy="true" aria-label={t('Loading…')}>
          {[0, 1, 2].map(i => <div key={i} className="card plan-skel"><span /><span /><span /></div>)}
        </div>
      ) : sections.map(s => {
        const open = openSecs[s.id] ?? !s.collapsed
        const bodyId = `plan-sec-${s.id}`
        return (
          <section key={s.id} className={`card plan-section ${s.id}`}>
            <button type="button" className="plan-section-head" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpenSecs(x => ({ ...x, [s.id]: !open }))}>
              <span className="plan-section-title">{t(s.title)} <span className="plan-count" dir="ltr">{s.items.length}</span></span>
              <span className="plan-chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
            </button>
            <p className="hint plan-section-hint"><Tx k={SECTION_HINT[s.id]} v={{ n: ACT_NOW_MIN }} /></p>
            {open && <div className="plan-rows" id={bodyId}>
              {s.items.map(({ row, plan }) => (
                <PlanRow key={plan.key} row={row} plan={plan} day={view.day} demo={view.source === 'demo'} name={nameOf(row.symbol)} sharedAsOf={view.asOf}
                  budget={budget} equity={usage.equity} fractional={settings.fractional_shares} planSettings={planSettings} loadBars={loadBars} />
              ))}
            </div>}
          </section>
        )
      })}

      <p className="subtle top10-note">{t(PLAN_DISCLAIMER)}</p>
      {showSettings && <PlanSettings onClose={() => setShowSettings(false)} />}
    </div>
  )
}
