import { useCallback, useEffect, useRef, useState } from 'react'
import Term from './Term'
import { Link } from 'react-router-dom'
import { useLang, useT, type Lang } from '../lib/i18n'
import type { Bar } from '../lib/indicators'
import type { SessionRow } from '../lib/intraday'
import { addSessions, israelTime } from '../lib/marketClock'
import { sizePlan, type PlanSize, type RiskBudget } from '../lib/planSizing'
import { PLAN_STRATEGIES, r2, sideSign, type DayPlanRow, type Plan, type PlanCheck, type PlanNote, type PlanSettings, type PlanStatus, type PlanStrategy } from '../lib/planTypes'
import { qty } from '../lib/format'
import { hasOpenManualCheck, QUALITY_KEYS, QUALITY_MANUAL_KEY } from '../lib/resultView'
import MiniChart from './MiniChart'
import NewsCheck, { useNewsChecked } from './NewsCheck'

/** One plan of "Today's trading plan" (spec §5 "Collapsed row" / "Expanded row"), plus the small display helpers the
 * page's other components share. Rows are rule checks from the course lessons, not recommendations; statuses describe
 * what the rule's order would have done on the bars we have, not the user's fills. All logic lives in the lib modules;
 * this file only formats. Text is English i18n keys (TODAYPLAN_HE); numbers sit in dir="ltr" spans. */

export type Vars = Record<string, string | number>
/** A line of text: an English i18n key and its variables. */
export interface Line { key: string; vars?: Vars }

/** Marks an English i18n key held in a table (the Hebrew coverage test collects tk('…') literals). */
export const tk = (key: string) => key

/** The product rule on every row, next to its Plan trade button and above the sections (spec: "Every row and every
 * message says Rule check from the course lessons, not a recommendation"). The page footer keeps the long form. */
export const ROW_DISCLAIMER = tk('Rule check from the course lessons, not a recommendation')

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^\d{2}:\d{2}$/

/** Price with 2 decimals (4 under $1), as the order would be typed. */
export const p2 = (n: number) => (Math.abs(n) < 1 ? n.toFixed(4) : n.toFixed(2))
/** Signed R multiple, e.g. '+1.35R'. */
export const rTxt = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}R`
export const usdTxt = (n: number) => `$${n.toFixed(2)}`

/** ET 'HH:MM' on `day` → { israel, et } for "{israel} Israel · {et} NY". Null when the time is missing or malformed. */
export function bothTimes(day: string, et: string | null | undefined): { israel: string; et: string } | null {
  if (!et || !TIME_RE.test(et) || !DAY_RE.test(day)) return null
  try { return { israel: israelTime(day, et), et } } catch { return null }
}

/** 'YYYY-MM-DD' → 'Tue 1 Dec' (Hebrew: 'יום ג׳, 1 בדצמ׳'). */
export function dayLabel(day: string, lang: Lang): string {
  if (!DAY_RE.test(day)) return day
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** Variables of lib text made readable: `holiday` and `reason` are English calendar keys (translated), `day` is
 * 'YYYY-MM-DD' (shown as 'Tue 1 Dec'). */
export function useLocalVars(): (vars?: Vars) => Vars | undefined {
  const { lang, t } = useLang()
  return useCallback((vars?: Vars) => {
    if (!vars) return vars
    const out: Vars = {}
    for (const [k, v] of Object.entries(vars)) {
      out[k] = (k === 'holiday' || k === 'reason') && typeof v === 'string' && v ? t(v)
        : (k === 'day' && typeof v === 'string') ? dayLabel(v, lang) : v
    }
    return out
  }, [lang, t])
}

/** Translated text with its variables in place; values with digits (and no Hebrew letters) sit in dir="ltr" spans,
 * so prices, signs and times keep their order inside Hebrew sentences. */
export function Tx({ k, v }: { k: string; v?: Vars }) {
  const t = useT()
  const parts = t(k).split(/\{(\w+)\}/)
  return <>{parts.map((p, i) => {
    if (i % 2 === 0) return p
    if (!v || !(p in v)) return `{${p}}`
    const s = String(v[p])
    return /\d/.test(s) && !/[\u0590-\u05FF]/.test(s) ? <span key={i} dir="ltr" className="plan-num">{s}</span> : s
  })}</>
}

// ---------------------------------------------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------------------------------------------

export const STATUS_LABEL: Readonly<Record<PlanStatus, string>> = {
  forming: tk('Levels pending'),
  waiting: tk('Waiting for trigger'),
  triggered: tk('Triggered'),
  stopped: tk('Stopped'),
  target: tk('Target hit'),
  eod: tk('Closed at end of day'),
  expired: tk('Expired'),
  blocked: tk('Blocked: daily limit'),
  near: tk('Near miss: one check failed'),
}
const LEVEL_LABEL: Readonly<Record<PlanCheck['level'], string>> = { required: tk('required'), preferred: tk('preferred'), manual: tk('by hand') }
const EXIT_REASON: Readonly<Record<string, string>> = { stop: tk('at the stop'), target: tk('at the target'), eod: tk('at the end of the day'), hold: tk('at the hold limit') }

/** The strategy's name (the journal tag), with Bollinger's two options told apart. */
export function strategyName(s: PlanStrategy): string {
  if (s === 'boll1') return tk('Bollinger option 1')
  if (s === 'boll2') return tk('Bollinger option 2')
  return PLAN_STRATEGIES[s].tag
}

/** ET time the levels of a forming plan come from (end of its trigger candle). Null for daily rules. */
export function levelsAt(p: Plan): string | null {
  const bars = PLAN_STRATEGIES[p.strategy].bars
  return bars === '30m' ? '10:00' : bars === '15m' ? '09:45' : bars === '5m' ? '09:35' : bars === '1m' ? '09:31' : null
}

const hasLevels = (p: Plan) => p.status !== 'forming' && p.order.entry > 0

// ---------------------------------------------------------------------------------------------------------------
// Order, exit and result lines
// ---------------------------------------------------------------------------------------------------------------

/** The order line by segment: entry order, stop order, target order (and the SCM partial). */
export function orderSegments(p: Plan): Line[] {
  const long = p.side === 'long'
  const o = p.order
  const out: Line[] = []
  const v = { entry: p2(o.entry), tif: o.tif }
  if (o.type === 'STP') out.push(long ? { key: 'Buy STP {entry}, {tif}', vars: v } : { key: 'Sell short STP {entry}, {tif}', vars: v })
  else if (o.type === 'STP LMT') {
    const lv = { ...v, limit: p2(o.limit ?? o.entry) }
    out.push(long ? { key: 'Buy STP LMT {entry}, limit {limit}, {tif}', vars: lv } : { key: 'Sell short STP LMT {entry}, limit {limit}, {tif}', vars: lv })
  } else if (o.type === 'LMT') out.push(long ? { key: 'Buy LMT {entry}, {tif}', vars: v } : { key: 'Sell short LMT {entry}, {tif}', vars: v })
  else out.push(long ? { key: 'Buy at market' } : { key: 'Sell short at market' })

  if (p.stop != null) out.push({ key: 'Stop STP {stop}', vars: { stop: p2(p.stop) } })
  else out.push({ key: 'Stop set at the fill day’s close' })

  if (p.partial && !p.partial.done) {
    out.push({ key: 'Take {pct}% at {price} ({r}R)', vars: { pct: Math.round(p.partial.fraction * 100), price: p2(p.partial.price), r: p.partial.r } })
  }
  if (p.target != null && p.targetKind === 'mid') {
    out.push(long ? { key: 'Sell LMT {target} (middle band)', vars: { target: p2(p.target) } } : { key: 'Buy LMT {target} (middle band)', vars: { target: p2(p.target) } })
  } else if (p.target != null) {
    out.push(long ? { key: 'Sell LMT {target}', vars: { target: p2(p.target) } } : { key: 'Buy LMT {target}', vars: { target: p2(p.target) } })
  } else if (p.targetKind === 'mid') out.push({ key: 'Target: the middle band' })
  else out.push({ key: 'No fixed target' })
  return out
}

/** When the rule closes the trade or drops the order. `day` is the session shown. */
export function exitLines(p: Plan, day: string): Line[] {
  const out: Line[] = []
  const ex = bothTimes(day, p.exitBy)
  if (ex) out.push(p.side === 'long'
    ? { key: 'If neither is hit, the rule sells at market by {israel} Israel · {et} NY', vars: ex }
    : { key: 'If neither is hit, the rule buys back at market by {israel} Israel · {et} NY', vars: ex })
  if (p.holdSessions != null) out.push({ key: 'Once filled, the rule exits at the close of session {n} held if neither is hit', vars: { n: p.holdSessions } })
  // A plan blocked after the rule's order filled (daily limit) has no unfilled order left to lapse
  if ((p.status === 'waiting' || p.status === 'forming' || p.status === 'blocked') && !p.fill) {
    const last = p.lastEntryDay
    const until = bothTimes(last ?? day, p.entryUntil)
    if (until && (!last || last === day)) out.push({ key: 'An unfilled order lapses at {israel} Israel · {et} NY', vars: until })
    else if (until && last) out.push({ key: 'An unfilled order lapses on {day} at {israel} Israel · {et} NY', vars: { ...until, day: last } })
    else if (last && last !== day) out.push({ key: 'An unfilled order lapses after the {day} session', vars: { day: last } })
    else if (last === day && !p.exitBy) out.push({ key: 'An unfilled order lapses at today’s close' })
  }
  return out
}

/** What the rule's order did: fill, exit, R now and best R. Never the user's fills. */
export function resultLines(p: Plan, day: string): Line[] {
  const out: Line[] = []
  const at = (d: string, time: string | null) => bothTimes(d, time)
  if (p.status === 'waiting' && p.armedAt) {
    const a = at(p.entryDay, p.armedAt)
    if (a) out.push({ key: 'Armed on the bar ending {israel} Israel · {et} NY', vars: a })
  }
  if (p.fill) {
    const a = at(p.fill.day, p.fill.time)
    out.push(a
      ? { key: 'The rule’s order filled at {price} · {israel} Israel · {et} NY', vars: { price: p2(p.fill.price), ...a } }
      : { key: 'The rule’s order filled at {price} on {day}', vars: { price: p2(p.fill.price), day: p.fill.day } })
  }
  if (p.exit) {
    const a = at(p.exit.day, p.exit.time)
    const vars = { price: p2(p.exit.price), r: rTxt(p.exit.r), reason: EXIT_REASON[p.exit.reason] ?? p.exit.reason }
    out.push(a
      ? { key: 'The rule’s exit: {price} {reason} ({r}) · {israel} Israel · {et} NY', vars: { ...vars, ...a } }
      : { key: 'The rule’s exit: {price} {reason} ({r}) on {day}', vars: { ...vars, day: p.exit.day } })
  }
  if (p.status === 'triggered' && p.rNow != null) {
    out.push(p.rMax != null ? { key: 'R now {now} · best so far {best}', vars: { now: rTxt(p.rNow), best: rTxt(p.rMax) } } : { key: 'R now {now}', vars: { now: rTxt(p.rNow) } })
  } else if (p.exit && p.rMax != null) out.push({ key: 'Best R before the exit: {best}', vars: { best: rTxt(p.rMax) } })
  if (p.sessionN != null) out.push({ key: 'Day {n} after the big day (the lesson enters on days 2–4)', vars: { n: p.sessionN } })
  if (p.sessionsHeld > 0) out.push({ key: 'Held {n} sessions so far', vars: { n: p.sessionsHeld } })
  if (p.fill && p.fill.day !== day && PLAN_STRATEGIES[p.strategy].horizon === 'multi') out.push({ key: 'A multi-day plan: the stop and target orders stay in place' })
  return out
}

/** Costs and net R at the user's risk unit. */
export function costLine(size: PlanSize): Line | null {
  if (!size.ok || size.costR == null) return null
  const vars = { cost: `${size.costR.toFixed(2)}R`, usd: usdTxt(size.riskUsd) }
  if (size.targetR != null && size.netTargetR != null) {
    return { key: 'Target {gross} before costs, {net} after costs of ≈{cost} at a {usd} risk', vars: { ...vars, gross: `${r2(size.targetR)}R`, net: rTxt(size.netTargetR) } }
  }
  return { key: 'Costs ≈{cost} a trade at a {usd} risk', vars }
}

// An SC Swing stop can rise above the original entry after a simulated fill.
export function originalSwingStop(p: Plan): number | null {
  if (p.strategy !== 'scSwing' || !p.fill || p.stop == null || !(p.risk > 0)) return null
  const initial = r2(p.order.entry - sideSign(p.side) * p.risk)
  return initial > 0 && initial !== r2(p.stop) ? initial : null
}

/** /?symbol=&entry=&stop=&target=&setup=&direction= for the Trade Planner. A Bollinger option 2 plan has no stop
 * until its fill day closes, so its provisional stop (the risk used for sizing) is sent. Forming plans send only the
 * symbol, tag and side (the planner then clears its sample prices). */
export function plannerHref(p: Plan): string {
  const q = new URLSearchParams({ symbol: p.symbol })
  if (hasLevels(p)) {
    q.set('entry', String(p.order.entry))
    const stop = originalSwingStop(p) ?? p.stop ?? (p.risk > 0 ? r2(p.order.entry - sideSign(p.side) * p.risk) : null)
    if (stop != null && stop > 0) q.set('stop', String(stop))
    if (p.target != null) q.set('target', String(p.target))
  }
  q.set('setup', PLAN_STRATEGIES[p.strategy].tag)
  q.set('direction', p.side)
  return `/?${q.toString()}`
}

/** Day of the move the news should explain: the big day for Day After (sessionN − 1 sessions back), else the plan day. */
export function newsDate(p: Plan): string {
  if (p.strategy === 'dayAfter' && p.sessionN != null && p.sessionN > 1) {
    try { return addSessions(p.entryDay, 1 - p.sessionN) } catch { return p.entryDay }
  }
  return p.entryDay
}
const NEWS_RULES: readonly PlanStrategy[] = ['gap', 'dayAfter', 'reversal', 'spring']
const SHORT_NOTE = 'Short: check shortable shares and the short-sale rule (SSR) in TWS'

/** Bars for the row's chart: 5-minute bars (completed plus the forming one) for intraday rules, daily bars for the
 * daily rules or when no 5-minute bars are held. */
export function chartBars(row: SessionRow | null, strategy: PlanStrategy): { kind: '5m' | 'daily'; bars: Bar[] } | null {
  if (!row) return null
  const m5 = [...row.m5, ...(row.m5Live ? [row.m5Live] : [])]
    .map(b => ({ date: `${row.day} ${b.time}`, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }))
  const dailyFirst = PLAN_STRATEGIES[strategy].bars === 'daily'
  if (!dailyFirst && m5.length >= 2) return { kind: '5m', bars: m5 }
  if (row.daily.length >= 2) return { kind: 'daily', bars: row.daily }
  if (m5.length >= 2) return { kind: '5m', bars: m5 }
  return null
}

// ---------------------------------------------------------------------------------------------------------------
// The row
// ---------------------------------------------------------------------------------------------------------------

export interface PlanRowProps {
  row: DayPlanRow
  plan: Plan
  /** The session shown. */
  day: string
  demo: boolean
  name: string | null
  /** The data time the session bar already shows ("Data as of …"). A row with the same time does not repeat it. */
  sharedAsOf?: string | null
  budget: RiskBudget
  equity: number
  fractional: boolean
  planSettings: PlanSettings
  /** Bars for the chart, loaded when the row opens. */
  loadBars(symbol: string): Promise<SessionRow | null>
}

type ChartState = { kind: '5m' | 'daily'; bars: Bar[] } | 'loading' | 'none' | null

export default function PlanRow({ row, plan: p, day, demo, name, sharedAsOf = null, budget, equity, fractional, planSettings, loadBars }: PlanRowProps) {
  const t = useT()
  const lv = useLocalVars()
  const [open, setOpen] = useState(false)
  const [chart, setChart] = useState<ChartState>(null)
  const [newsChecked, setNewsChecked] = useNewsChecked(p.key)
  const long = p.side === 'long'
  const levels = hasLevels(p)
  const size = sizePlan(p, budget.riskUsd, { equity, fractional, commissionUsd: planSettings.commissionUsd })
  const initial = originalSwingStop(p)
  const asOf = row.as_of && (initial != null || row.as_of !== sharedAsOf) ? bothTimes(row.day, row.as_of) : null
  const blockedNote = p.notes.find(n => n.key.startsWith('Daily limit:'))
  const bodyId = `plan-body-${p.key.replace(/[^A-Za-z0-9_-]/g, '-')}`

  // The chart loads once, the first time the row opens (spec §5: "loaded when the row opens").
  const mounted = useRef(true)
  const requested = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const { symbol, strategy } = p
  useEffect(() => {
    if (!open || requested.current) return
    requested.current = true
    setChart('loading')
    loadBars(symbol).then(r => { if (mounted.current) setChart(chartBars(r, strategy) ?? 'none') }, () => { if (mounted.current) setChart('none') })
  }, [open, loadBars, symbol, strategy])

  const statusKey = p.status === 'eod' && p.exit?.reason === 'hold' ? tk('Closed at the hold limit') : STATUS_LABEL[p.status]
  const targetLabel = p.targetKind === 'mid' ? t('Target (middle band)') : p.targetR != null ? t('Target ({r}R)', { r: r2(p.targetR) }) : t('Target')
  const notes: PlanNote[] = [...p.notes]
  if (!long && !notes.some(n => n.key === SHORT_NOTE)) notes.push({ key: SHORT_NOTE })
  if (row.halted) notes.unshift({ key: 'The newest bar is 10 minutes behind SPY: trading may be halted, and the price can gap through the stop' })
  const forming = bothTimes(p.entryDay, levelsAt(p))
  const cost = costLine(size)
  const showPlanner = p.status === 'waiting' || p.status === 'triggered' || p.status === 'forming' || p.status === 'blocked'

  const checkMark = (c: PlanCheck) => {
    if (c.level === 'manual' && newsChecked && /news/i.test(c.key)) return { mark: '✓', cls: 'positive', by: true }
    return c.pass === true ? { mark: '✓', cls: 'positive', by: false } : c.pass === false ? { mark: '✗', cls: 'negative', by: false } : { mark: '?', cls: 'plan-unknown', by: false }
  }

  return (
    <article className={`plan-row ${p.status}`}>
      <button type="button" className="plan-row-head" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(o => !o)}>
        <span className="plan-row-id">
          <span className="ticker" dir="ltr">{p.symbol}</span>
          {name && <span className="company">{name}</span>}
        </span>
        <span className="plan-row-tags">
          <span className={`plan-strat ${p.side}`}>{t(strategyName(p.strategy))} <span aria-hidden="true">{long ? '▲' : '▼'}</span><span className="plan-sr">{t(long ? 'Long' : 'Short')}</span></span>
          <span className={`plan-status ${p.status}`}>{t(statusKey)}</span>
          {p.quality && <span className={`top10-chip ${p.quality === 'A' ? 'ok' : 'muted'}`}><span aria-hidden="true">{p.quality === 'A' ? '✓' : '○'}</span> {t(QUALITY_KEYS[p.quality])}{hasOpenManualCheck(p.checks) && <> · {t(QUALITY_MANUAL_KEY)}</>}</span>}
          {row.halted && <span className="top10-chip warn">{t('Possible halt')}</span>}
        </span>
        <span className="plan-chev" aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>

      {levels ? (
        <div className="perf-row plan-tiles">
          <div><span>{initial != null ? t('Original trigger ({type})', { type: p.order.type }) : t(long ? 'Entry ({type})' : 'Short entry ({type})', { type: p.order.type })}</span><b dir="ltr">{p2(p.order.entry)}</b></div>
          <div><span>{initial != null ? t('Trailing stop') : t('Stop')}</span><b className="negative" dir="ltr">{p.stop != null ? p2(p.stop) : '—'}</b>{initial != null && <small>{t('Original stop {stop}', {stop:p2(initial)})}</small>}{p.stop == null && <small>{t('set at the fill day’s close')}</small>}</div>
          <div><span>{targetLabel}</span><b className="positive" dir="ltr">{p.target != null ? p2(p.target) : '—'}</b></div>
        </div>
      ) : (
        <p className="plan-forming">{forming ? <Tx k="Levels at {israel} Israel · {et} NY, from the trigger candle" v={forming} /> : t('Levels pending')}</p>
      )}

      <div className="plan-row-meta">
        {initial != null && p.fill && <span>{t('Simulated fill {price}', { price:p2(p.fill.price) })}</span>}
        {initial != null && row.delayed && <span className="top10-chip warn">{t('Delayed quote')}</span>}
        {p.status === 'near' ? null : size.ok && initial != null
          ? <span>{t('{n} shares · original planned risk {usd}', {n:qty(size.shares), usd:usdTxt(size.riskAmount)})}</span>
          : size.ok
          ? <span><Tx k="{n} shares · {usd} at risk" v={{ n: qty(size.shares), usd: usdTxt(size.riskAmount) }} />{size.provisional && <> · {t('provisional stop')}</>}</span>
          : levels ? <span className="subtle">{t(size.error, size.vars)}</span> : null}
        {row.price?.last != null && <span><Tx k="Last {price}" v={{ price: p2(row.price.last) }} />{row.price.prev_close ? <> <span dir="ltr" className={row.price.last >= row.price.prev_close ? 'positive' : 'negative'}>({row.price.last >= row.price.prev_close ? '+' : '−'}{Math.abs((row.price.last / row.price.prev_close - 1) * 100).toFixed(1)}%)</span></> : null}</span>}
        {asOf && <span className="subtle"><Tx k="as of {et} NY · {israel} Israel" v={asOf} /></span>}
      </div>

      {open && <div className="plan-row-body" id={bodyId}>
        {levels && <p className="plan-order">{orderSegments(p).map((s, i) => <span key={i} className="plan-seg"><Tx k={s.key} v={s.vars} /></span>)}</p>}
        {exitLines(p, day).map((l, i) => <p key={`x${i}`} className="plan-line"><Tx k={l.key} v={lv(l.vars)} /></p>)}
        {resultLines(p, day).map((l, i) => <p key={`r${i}`} className="plan-line"><Tx k={l.key} v={lv(l.vars)} /></p>)}
        {cost && <p className="plan-line subtle"><Tx k={cost.key} v={cost.vars} /></p>}
        {size.ok && size.warnings.map((w, i) => <p key={`w${i}`} className="warning"><Tx k={w.key} v={w.vars} /></p>)}
        {notes.length > 0 && <ul className="plan-notes">{notes.map(n => <li key={n.key}><Tx k={n.key} v={lv(n.vars)} />{n.key === SHORT_NOTE && <> <Term id="ssr" /></>}</li>)}</ul>}

        {p.checks.length > 0 && <>
          <div className="plan-sub">{t('Rule checks')}</div>
          <ul className="check-list plan-checks">{p.checks.map((c, i) => {
            const m = checkMark(c)
            return (
              <li key={`${c.key}${i}`} className={m.cls}>
                <span className="plan-mark" aria-hidden="true">{m.mark}</span>
                <span className="plan-check-text">
                  <Tx k={c.key} v={c.vars} />
                  {c.value && <> <span className="subtle" dir="ltr">{c.value}</span></>}
                  {m.by && <> <span className="subtle">{t('(checked by you)')}</span></>}
                  <span className="plan-check-meta">
                    <span className="plan-level">{t(LEVEL_LABEL[c.level])}</span>
                    {c.assumption && <span className="plan-a" title={t('Assumption: our reading where the lesson is silent')}>A</span>}
                    {c.cite && <span className="plan-cite" dir="ltr">{c.cite}</span>}
                  </span>
                </span>
              </li>
            )
          })}</ul>
        </>}

        <div className="plan-chart">
          {chart === 'loading' && <p className="subtle">{t('Loading chart…')}</p>}
          {chart === 'none' && <p className="subtle">{t('No bars stored for {s} yet.', { s: p.symbol })}</p>}
          {chart && typeof chart === 'object' && (
            <MiniChart bars={chart.bars} days={chart.kind === '5m' ? 80 : 60}
              plan={levels ? { entry: p.order.entry, stop: p.stop, target: p.target } : null}
              label={chart.kind === '5m' ? t('5-minute chart, {n} bars', { n: Math.min(80, chart.bars.length) }) : undefined}
              labels={{ entry: t('Entry'), stop: t('Stop'), target: t('Target') }} />
          )}
        </div>

        <div className="btn-row plan-actions">
          {showPlanner && (p.status === 'blocked'
            ? <>
                <button type="button" className="btn plan-btn" disabled>{t('Plan trade')}</button>
                <span className="warning block plan-why">{blockedNote ? <Tx k={blockedNote.key} v={blockedNote.vars} /> : t('Blocked: daily limit')}</span>
              </>
            : <Link className="btn plan-btn" style={{ textDecoration: 'none' }} to={plannerHref(p)}>{initial != null ? t('Review original plan') : t('Plan trade')}</Link>)}
          <span className="subtle plan-disclaimer">{t(ROW_DISCLAIMER)}</span>
        </div>

        {NEWS_RULES.includes(p.strategy) && (
          <NewsCheck symbol={p.symbol} date={newsDate(p)} movePct={p.refs.gapPct ?? p.refs.movePct ?? null}
            checked={newsChecked} onChecked={setNewsChecked} demo={demo} />
        )}
      </div>}
    </article>
  )
}
