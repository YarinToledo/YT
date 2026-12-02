// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Intraday rules of the day plan, read from one session's completed bars: Gap (long and short), SCR, SCM, Reversal,
 * Spring (קפיץ) and IPO day 2. Bollinger option 1 lives in planDaily (`bollingerOpenPlan`); the engine runs it.
 * Pure (synced to Deno): no React, i18n, storage or wall clock. The caller passes bars already cut at "now".
 * Every plan is a rule check from the course lessons, not a recommendation. Checks carry lesson@mm:ss citations and
 * `assumption` marks our readings (A). Text is English keys plus vars.
 *
 * Determinism: each rule walks the bars from the open and arms a plan at the end of the bar where its pattern is first
 * complete (`armedAt`). While the order waits, a later bar may move its levels (the pattern grew) or cancel it (the
 * pattern broke). The same bars always give the same plans, so a run started at 11:00 rebuilds the 09:35 gap plan. */
import type { Bar } from './indicators.ts'
import { triggerLevelsFor } from './entryCalc.ts'
import { bars15, bars30, cumVolume, avgDailyVolume, pacedVolume, smaSeries, OPEN_MIN, type MinuteBar, type SessionRow } from './intraday.ts'
import { exitByTime, minToTime, sessionInfo, type SessionInfo } from './marketClock.ts'
import { notEtfCheck } from './planDaily.ts'
import { planQuality, withQuality } from './planRisk.ts'
import { trackPlan } from './planTrack.ts'
import { makePlan, r2, type Plan, type PlanCheck, type PlanNote, type PlanPartial, type PlanSettings, type PlanSide, type PlanStrategy, type PlanQuality } from './planTypes.ts'
import { avgVolBefore } from './strategyScan.ts'

// ---------------------------------------------------------------------------------------------------------------
// Thresholds from the lessons (A = our reading)
// ---------------------------------------------------------------------------------------------------------------

/** Gap of at least 5% from the previous close, up → long, down → short (gaps@01:37-02:12; lesson3@1:29:10-1:29:26). */
export const GAP_MIN = 0.05
/** The gap rule's hard floor on the entry price (lesson3@1:29:28-1:29:37); $15 stays a preference (gaps@09:55-10:32). */
export const GAP_MIN_ENTRY = 10
/** Skip when the first 5-minute candle's range is over 5% of its high (lesson3@1:30:57-1:32:10). */
export const GAP_MAX_RANGE = 0.05
/** Advanced gap variant: stop at 70% of the distance, same target price (lesson3@1:30:57-1:32:10, "less for beginners"). */
export const GAP_STOP70 = 0.7
/** No new setup in the last 30 minutes of the session (spec §3 "Suppressed"; A). */
export const SETUP_CUTOFF_MIN = 30
/** SCR: stall of 2–5 bars (scr@01:43-01:59, @06:26-06:39), minimum stop 6¢ (A, R?), arms on bars ending by 12:00 ET
 * (scr@03:15, "19:00 Israel"), unfilled orders lapse at 12:05 (A). */
export const SCR_STALL = { min: 2, max: 5 } as const
export const SCR_MIN_STOP = 0.06
export const SCR_ARM_UNTIL = 12 * 60
export const SCR_ENTRY_UNTIL = '12:05'
/** SCM: from 09:45 (scm-1@02:25-02:31), stop at least 15¢ (scm-1@02:36-02:46), 75% at 2R (@02:51-03:17). */
export const SCM_FROM = 9 * 60 + 45
export const SCM_MIN_STOP = 0.15
export const SCM_PARTIAL = 0.75
/** SCM pullback reaches the 20-bar average within 0.3% (A; scm-examples-1@01:44-01:49). */
export const SCM_SMA_TOL = 0.003
/** Reversal and Spring: a move of at least 8% from the previous close (reversals@02:19-02:29; lesson3@0:30:46-0:31:23). */
export const MOVE_MIN = 0.08
/** Reversal arms 10:30–15:30 ET (A). */
export const REVERSAL_FROM = 10 * 60 + 30
/** Spring: at least 8 five-minute bars (40 min) of consolidation (lesson3@0:36:02-0:37:07); stop at least 25¢
 * (lesson3@0:37:32-0:37:41); the stop is the low of the last 6 bars (lesson3@0:37:08-0:37:41); volume pace is checked
 * from 10:00 ET (lesson3@0:33:16-0:34:49), so the rule arms from 10:00 (A). */
export const SPRING_MIN_BARS = 8
export const SPRING_STOP_BARS = 6
export const SPRING_MIN_STOP = 0.25
export const SPRING_FROM = 10 * 60
/** "Tight relative to the day's move" (lesson3@0:36:02-0:37:07): range ≤ 1/3 of the day's move (A). */
export const SPRING_MAX_RANGE = 1 / 3
/** A touch of the consolidation edge is within 10% of its range, at least 1¢ (A: "touches only need to be close"). */
export const SPRING_TOUCH_TOL = 0.1
/** The first touch of the edge is at least this many bars old (A: "a shallow and long correction", lesson3@0:30:05-0:30:24). */
export const SPRING_PAUSE_BARS = 3
/** Spring: he skipped a breakout that came only at 15:00 ET (22:00 Israel) (lesson5-options@1:30:10-1:30:43); one
 * example and no threshold, so it is a preferred check (A). */
export const SPRING_BREAKOUT_BEFORE = 15 * 60
/** IPO day 2: trigger from the first 15-minute candle at 09:45 ET, at least 50K shares in it (lesson3@0:10:53-0:17:47). */
export const IPO_DAY2_MIN_VOL = 50_000
/** At most this many plans per rule, symbol and day (A). */
export const MAX_SEQ = 3
/** A rule looks at a symbol only once its move reaches 80% of the rule's threshold, so near misses list stocks that
 * almost qualified, not every quiet name (A). */
export const NEAR_MOVE = 0.8

export interface IntradayInput {
  /** One symbol's session, bars already cut at "now" (completed bars only; the forming bar is not used here). */
  row: SessionRow
  settings: PlanSettings
  /** SPY's session cut at the same time (Reversal's "market moving the same way" preference). */
  spy?: SessionRow | null
  /** Advanced gap variant: stop at 70% of the distance (lesson3@1:30:57-1:32:10). */
  gapStop70?: boolean
}

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------

const pctS = (x: number) => `${x >= 0 ? '+' : '-'}${Math.abs(x * 100).toFixed(1)}%`
const pctU = (x: number) => `${(x * 100).toFixed(1)}%`
const usd = (x: number) => `$${x.toFixed(2)}`
const times = (x: number | null) => (x == null ? '—' : `${x.toFixed(1)}×`)

function ck(key: string, pass: boolean | null, level: PlanCheck['level'], value: string, cite: string, assumption = false, vars?: Record<string, string | number>): PlanCheck {
  return vars ? { key, vars, pass, level, value, cite, assumption } : { key, pass, level, value, cite, assumption }
}

/** 'Not an ETF' from the contract type, else the known-fund lists on the symbol and the row's name (etfs.ts, A). */
function notEtf(row: SessionRow, cite: string, assumption: boolean): PlanCheck {
  return notEtfCheck(row.symbol, row.stockType, cite, assumption, row.name)
}

const SHORT_NOTE: PlanNote = { key: 'Short: check shortable shares and the short-sale rule (SSR) in TWS' }
const DELAY_NOTE: PlanNote = { key: 'Data is delayed: if TWS already trades beyond the entry, a stop order fills at once' }

/** Previous close from the row, else the last daily bar. */
export function prevCloseOf(row: SessionRow): number | null {
  if (row.prevClose != null && row.prevClose > 0) return row.prevClose
  const d = row.daily
  return d.length && d[d.length - 1].close > 0 ? d[d.length - 1].close : null
}

/** Running session high/low (with the index of their latest touch) and cumulative volume. */
interface Prefix { hi: number[]; hiIdx: number[]; lo: number[]; loIdx: number[]; cum: number[] }
function prefix(bars: MinuteBar[]): Prefix {
  const p: Prefix = { hi: [], hiIdx: [], lo: [], loIdx: [], cum: [] }
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const ph = i ? p.hi[i - 1] : -Infinity, pl = i ? p.lo[i - 1] : Infinity
    p.hi.push(Math.max(ph, b.high)); p.hiIdx.push(b.high >= ph ? i : p.hiIdx[i - 1])
    p.lo.push(Math.min(pl, b.low)); p.loIdx.push(b.low <= pl ? i : p.loIdx[i - 1])
    p.cum.push((i ? p.cum[i - 1] : 0) + b.volume)
  }
  return p
}

interface SessionCtx {
  info: SessionInfo
  exitBy: string | null
  lastArm: number               // latest armedAt minute (close − 30)
  sessionMin: number
  prevClose: number | null
  avg: number | null            // 63-session average daily volume
  etf: string | null
}

function sessionCtx(row: SessionRow): SessionCtx | null {
  const info = sessionInfo(row.day)
  if (!info.open || info.closeMin == null) return null
  return {
    info, exitBy: exitByTime(row.day), lastArm: info.closeMin - SETUP_CUTOFF_MIN, sessionMin: info.sessionMin,
    prevClose: prevCloseOf(row), avg: avgDailyVolume(row.daily, row.day, 63), etf: row.stockType,
  }
}

/** Paced volume after bar i (minutes counted to the end of that bar). */
const pacedAt = (bars: MinuteBar[], pre: Prefix, i: number, barMin: number, ctx: SessionCtx) =>
  pacedVolume(pre.cum[i], ctx.avg, bars[i].min + barMin - OPEN_MIN, ctx.sessionMin)

// ---------------------------------------------------------------------------------------------------------------
// The arming walk shared by every rule
// ---------------------------------------------------------------------------------------------------------------

interface Setup {
  side: PlanSide
  entry: number
  stop: number
  target: number | null
  targetR: number | null
  risk: number
  checks: PlanCheck[]
  refs: Record<string, number>
  notes: PlanNote[]
  partial: PlanPartial | null
  /** Identifies the pattern (SCR: the peak bar, SCM: the marked high, Spring: the box edge). A waiting order follows
   * a setup with the same anchor; a different anchor is a new pattern, so the old order is cancelled (A). */
  anchor?: number
}
/** A setup at bar i (using bars 0..i only), null when the pattern is absent or broken, undefined when bar i brings no
 * decision (e.g. a 30-minute candle is not complete yet). */
type Detect = (i: number) => Setup | null | undefined

interface WalkSpec {
  strategy: PlanStrategy
  row: SessionRow
  bars: MinuteBar[]
  barMin: number
  armFrom: number
  armUntil: number
  entryUntil: string | null
  exitBy: string | null
  detect: Detect
  rearmAfterFill: boolean
  maxSeq: number
}

const CANCEL_NOTE: PlanNote = { key: 'The pattern broke before the trigger, so the rule cancels the order (A)' }

function withStatus(p: Plan, status: Plan['status'], note?: PlanNote): Plan {
  const notes = note && !p.notes.some(n => n.key === note.key) ? [...p.notes, note] : p.notes
  const track = p.track ? { ...p.track, status, notes: note && !p.track.notes.some(n => n.key === note.key) ? [...p.track.notes, note] : p.track.notes } : null
  return { ...p, status, notes, track }
}

/** A waiting order moved to the setup's new levels (the pattern grew). The first armedAt is kept. */
function relevel(p: Plan, s: Setup, quality: PlanQuality | null): Plan {
  const partial = s.partial ? { ...s.partial } : null
  const track = p.track ? { ...p.track, stop: s.stop, target: s.target, risk: s.risk, partial: partial ? { ...partial } : null } : null
  const moved = p.order.entry !== s.entry || p.stop !== s.stop
  return {
    ...p, order: { ...p.order, entry: s.entry }, stop: s.stop, target: s.target, targetR: s.targetR, risk: s.risk, partial, quality,
    refs: { ...s.refs, ...(s.anchor != null ? { anchor: s.anchor } : {}), updates: (p.refs.updates ?? 0) + (moved ? 1 : 0) }, checks: s.checks, track,
  }
}

function walkSetups(w: WalkSpec): Plan[] {
  const { day, symbol } = w.row
  const out: Plan[] = []
  let cur: Plan | null = null
  let near: Plan | null = null
  let seq = 1
  let lastFilled = false
  const put = (p: Plan) => { out[out.length - 1] = p }
  for (let i = 0; i < w.bars.length; i++) {
    const b = w.bars[i]
    const end = b.min + w.barMin
    if (cur) {
      cur = trackPlan(cur, [b], { day, barMin: w.barMin })
      put(cur)
      if (cur.status !== 'waiting' && cur.status !== 'triggered') { lastFilled = cur.fill != null; cur = null }
    }
    let decided = false
    let s: Setup | null | undefined
    const get = () => { if (!decided) { s = w.detect(i); decided = true } return s }
    if (cur && cur.status === 'waiting' && end <= w.armUntil) {
      const x = get()
      if (x !== undefined) {
        const same = x != null && x.side === cur.side && (x.anchor == null || Math.abs(x.anchor - (cur.refs.anchor ?? x.anchor)) < 0.005)
        const q = x && same ? planQuality(x.checks) : null
        if (x && q && q.verdict === 'ok') { cur = relevel(cur, x, q.quality); put(cur) }
        else { put(withStatus(cur, 'expired', CANCEL_NOTE)); lastFilled = false; cur = null }
      }
    }
    if (!cur && seq <= w.maxSeq && end >= w.armFrom && end <= w.armUntil && (!lastFilled || w.rearmAfterFill)) {
      const x = get()
      if (x === null) near = null   // the near miss shows the latest decision
      if (x) {
        const p = withQuality(makePlan({
          symbol, strategy: w.strategy, side: x.side, seq, entryDay: day, lastEntryDay: day,
          order: { type: 'STP', entry: x.entry, limit: null, tif: 'DAY' }, stop: x.stop, target: x.target, targetR: x.targetR,
          targetKind: x.target == null ? 'none' : 'R', partial: x.partial, risk: x.risk, armedAt: minToTime(end),
          entryUntil: w.entryUntil, exitBy: w.exitBy, refs: { ...x.refs, ...(x.anchor != null ? { anchor: x.anchor } : {}), updates: 0 }, checks: x.checks,
          notes: [...x.notes, ...(w.row.delayed ? [DELAY_NOTE] : [])],
        }))
        if (!p) near = null
        else if (p.status === 'near') { if (out.length === 0) near = p }
        else { cur = trackPlan(p, [b], { day, barMin: w.barMin }); out.push(cur); seq++; near = null; lastFilled = false }
      }
    }
  }
  return out.length ? out : near ? [near] : []
}

/** Long or short levels from a high and a low, with a minimum stop distance (widened, not rejected). */
function levels(side: PlanSide, entry: number, stop: number, R: number, minStop: number): { entry: number; stop: number; risk: number; target: number } | null {
  let st = stop
  if (side === 'long' ? entry - st < minStop : st - entry < minStop) st = r2(side === 'long' ? entry - minStop : entry + minStop)
  const risk = r2(Math.abs(entry - st))
  if (!(entry > 0) || !(st > 0) || !(risk > 0)) return null
  const target = r2(side === 'long' ? entry + R * risk : entry - R * risk)
  if (!(target > 0)) return null
  return { entry, stop: st, risk, target }
}

// ---------------------------------------------------------------------------------------------------------------
// Gap (gaps lesson; lesson3 §4.1-4.2)
// ---------------------------------------------------------------------------------------------------------------

/** Gap: the first 5-minute candle opens ≥ 5% beyond the previous close (gaps@01:37-02:12). Up → buy STP a cent over
 * its high, stop a cent under its low; down → sell STP a cent under its low, stop a cent over its high (lesson3
 * @1:29:10-1:29:26). Armed at 09:35 (gaps@02:15-02:34); late fills count (@06:02-06:14; lesson3@1:30:30-1:30:56);
 * the stop is never moved (@02:39-02:45); flat at exitBy (@06:37-06:44). Target 2R (@09:54-10:15). */
export function gapPlans(input: IntradayInput): Plan[] {
  const { row, settings } = input
  const ctx = sessionCtx(row)
  const F = row.m5[0]
  if (!ctx || ctx.prevClose == null || !F || F.time !== '09:30') return []
  const prev = ctx.prevClose
  const gap = F.open / prev - 1
  const side: PlanSide | null = gap >= GAP_MIN ? 'long' : gap <= -GAP_MIN ? 'short' : null
  if (!side) return []
  const R = settings.targets.gap
  const full = triggerLevelsFor(side, F.high, F.low, R)
  if (!full) return []
  let { stop, risk } = full
  let targetR = R
  const notes: PlanNote[] = side === 'short' ? [SHORT_NOTE] : []
  if (input.gapStop70) {
    // stop = entry − 0.7 × (entry − low), target price unchanged (lesson3@1:30:57-1:32:10; the exact distance is A)
    stop = r2(side === 'long' ? full.entry - GAP_STOP70 * (full.entry - F.low) : full.entry + GAP_STOP70 * (F.high - full.entry))
    risk = r2(Math.abs(full.entry - stop))
    if (!(risk > 0)) return []
    targetR = r2(Math.abs(full.target - full.entry) / risk)
    notes.push({ key: 'Advanced variant: the stop is at 70% of the distance and the target is unchanged' })
  }
  const prevV = row.prevFirst5.slice(-2).map(b => b.volume)
  const vMax = prevV.length ? Math.max(...prevV) : null
  const vx = vMax != null && vMax > 0 ? F.volume / vMax : null
  const range = (F.high - F.low) / F.high
  const checks: PlanCheck[] = [
    ck('Gap of at least {pct} at the open', true, 'required', pctS(gap), side === 'long' ? 'gaps@01:37-02:12' : 'lesson3@1:29:10-1:29:26', false, { pct: '5%' }),
    // "2× the previous day and the one before" (gaps@02:50-03:16): judged by eye there, computed on the first 5-minute bars here (A)
    ck('First 5 minutes at least 2× the volume of the previous sessions’ first 5 minutes', vx == null ? null : vx >= 2, 'required', times(vx), 'gaps@02:50-03:16', true),
    ck('Entry at least $10', full.entry >= GAP_MIN_ENTRY, 'required', usd(full.entry), 'lesson3@1:29:28-1:29:37'),
    notEtf(row, 'lesson3@1:28:57-1:29:10', false),
    ck('First 5-minute candle range at most 5%', range <= GAP_MAX_RANGE, 'required', pctU(range), 'lesson3@1:30:57-1:32:10'),
    ck('Gap at most 10%', Math.abs(gap) <= 0.1, 'preferred', pctS(gap), 'gaps@05:51-06:14'),
    ck('Entry above $15', full.entry > 15, 'preferred', usd(full.entry), 'gaps@09:55-10:32'),
    ck('Significant news behind the gap (check by hand)', null, 'manual', '', 'lesson3@1:23:05-1:23:12'),
  ]
  const setup: Setup = {
    side, entry: full.entry, stop, target: full.target, targetR, risk, checks, notes, partial: null,
    refs: { first5High: F.high, first5Low: F.low, prevClose: prev, gapPct: r2(gap * 100) },
  }
  return walkSetups({
    strategy: 'gap', row, bars: row.m5, barMin: 5, armFrom: OPEN_MIN + 5, armUntil: ctx.lastArm,
    entryUntil: ctx.exitBy, exitBy: ctx.exitBy, detect: i => (i === 0 ? setup : undefined), rearmAfterFill: false, maxSeq: 1,
  })
}

// ---------------------------------------------------------------------------------------------------------------
// SCR (small-cap pullback on 5-minute bars)
// ---------------------------------------------------------------------------------------------------------------

/** Bars in the stall ending at i: each with a high at or under the previous bar's high (scr@05:57-06:07). */
export function stallLength(bars: MinuteBar[], i: number): number {
  let k = 0
  for (let j = i; j >= 1 && bars[j].high <= bars[j - 1].high; j--) k++
  return k
}

/** SCR (scr lesson, 5-minute bars, long only): $1–10 (@00:29-00:34), high ≥ 25% over the previous close
 * (@00:39-01:01), volume pace ≥ 5× (@01:05-01:20). After a stall of 2–5 bars, buy STP a cent over the last stall bar's
 * high (@04:41), above the first 5-minute high (@01:25-01:40) and the 9-bar average (@02:05-02:14); stop a cent under
 * the stall's low (A, R?), at least 6¢ (A); target 4R (≥ 2R, @02:22-02:27). Arms on bars ending by 12:00 ET (@03:15),
 * lapses at 12:05 (A); a stall longer than 5 bars cancels the order (A). */
export function scrPlans(input: IntradayInput): Plan[] {
  const { row, settings } = input
  const ctx = sessionCtx(row)
  const bars = row.m5
  if (!ctx || ctx.prevClose == null || bars.length < 3 || bars[0].time !== '09:30') return []
  const prev = ctx.prevClose
  const pre = prefix(bars)
  const sma9 = smaSeries(bars.map(b => b.close), 9)
  const R = settings.targets.scr
  const first5High = bars[0].high
  const detect: Detect = i => {
    const k = stallLength(bars, i)
    if (k < SCR_STALL.min || k > SCR_STALL.max || pre.hi[i] / prev - 1 < NEAR_MOVE * 0.25) return null
    const entry = r2(bars[i].high + 0.01)
    let low = Infinity
    for (let j = i - k + 1; j <= i; j++) low = Math.min(low, bars[j].low)
    const lv = levels('long', entry, r2(low - 0.01), R, SCR_MIN_STOP)
    if (!lv) return null
    const run = pre.hi[i] / prev - 1
    const paced = pacedAt(bars, pre, i, 5, ctx)
    const ma = sma9[i]
    const last = bars[i].close
    const checks: PlanCheck[] = [
      ck('Price $1–10', entry >= 1 && entry <= 10, 'required', usd(entry), 'scr@00:29-00:34'),
      ck('High at least 25% above the previous close', run >= 0.25, 'required', pctS(run), 'scr@00:39-01:01'),
      ck('Volume pace at least {x}× a normal day', paced == null ? null : paced >= 5, 'required', times(paced), 'scr@01:05-01:20', false, { x: 5 }),
      ck('Entry above the first 5-minute high', entry > first5High, 'required', usd(first5High), 'scr@01:25-01:40'),
      ck('Entry above the 9-bar average', ma == null ? null : entry > ma, 'required', ma == null ? '' : usd(ma), 'scr@02:05-02:14'),
      ck('Pullback of {k} bars (2–5)', true, 'required', String(k), 'scr@01:43-01:59', false, { k }),
      notEtf(row, 'scr@00:29-00:34', true),
      ck('Price at least $2', last >= 2, 'preferred', usd(last), 'scr@05:05-05:10'),
      ck('Stop at least 10¢ below the entry', lv.risk >= 0.1, 'preferred', usd(lv.risk), 'scr@02:48-03:12'),
    ]
    return { side: 'long', ...lv, targetR: R, checks, notes: [], partial: null, refs: { stallBars: k, first5High, prevClose: prev }, anchor: i - k }
  }
  return walkSetups({
    strategy: 'scr', row, bars, barMin: 5, armFrom: OPEN_MIN + 10, armUntil: Math.min(SCR_ARM_UNTIL, ctx.lastArm),
    entryUntil: SCR_ENTRY_UNTIL, exitBy: ctx.exitBy, detect, rearmAfterFill: false, maxSeq: MAX_SEQ,
  })
}

// ---------------------------------------------------------------------------------------------------------------
// SCM (small-cap momentum on 1-minute bars)
// ---------------------------------------------------------------------------------------------------------------

/** SCM (scm-1, scm-examples-1; 1-minute bars, long only): previous close ≥ $1 and price ≤ $11 (scm-1@00:15-00:22),
 * high ≥ 40% over the previous close (@01:14-01:26), volume pace ≥ 10× (@01:51-02:07), from 09:45 (@02:25-02:31), in an
 * uptrend (@01:28-01:42: the 20-bar average rising and price over the first 5-minute high, A, R?). The marked high H is
 * the session high, at least two bars old (scm-examples-1@00:24-00:54); the pullback reaches the 20-bar average
 * (@01:44-01:49, 0.3% tolerance A) and builds a base of at least 3 bars (A) under H. Buy STP H + 1¢ (4.74 → 4.75,
 * @01:24-02:13); stop = max(base low − 1¢, the 20-bar average), at least 15¢ (scm-1@02:36-02:46); 75% at 2R
 * (@02:51-03:17), the rest trails by hand (the tracker keeps the stop, A); flat by exitBy (@03:19-03:32). A new base
 * re-arms with seq + 1 (scm-examples-1@03:09-03:50). */
export function scmPlans(input: IntradayInput): Plan[] {
  const { row, settings } = input
  const ctx = sessionCtx(row)
  const bars = row.m1
  if (!ctx || ctx.prevClose == null || bars.length < 21) return []
  const prev = ctx.prevClose
  const pre = prefix(bars)
  const sma = smaSeries(bars.map(b => b.close), 20)
  const R = settings.targets.scm
  const m5first = row.m5[0] && row.m5[0].time === '09:30' ? row.m5[0] : null
  const first5High = m5first ? m5first.high : Math.max(...bars.filter(b => b.min < OPEN_MIN + 5).map(b => b.high), 0)
  const detect: Detect = i => {
    const h = pre.hiIdx[i], H = pre.hi[i]
    if (h > i - 2 || H / prev - 1 < NEAR_MOVE * 0.4) return null
    const ma = sma[i]
    if (ma == null) return null
    let j = -1
    for (let x = h + 1; x <= i; x++) { const m = sma[x]; if (m != null && bars[x].low <= m * (1 + SCM_SMA_TOL)) { j = x; break } }
    if (j < 0 || i - j + 1 < 3) return null
    let baseLow = Infinity
    for (let x = j; x <= i; x++) baseLow = Math.min(baseLow, bars[x].low)
    const entry = r2(H + 0.01)
    const lv = levels('long', entry, Math.max(r2(baseLow - 0.01), r2(ma)), R, SCM_MIN_STOP)
    if (!lv || !(lv.stop < entry)) return null
    // the average 20 bars ago, or its first value while fewer than 40 bars exist (A)
    const backIdx = Math.max(19, i - 20)
    const back = backIdx < i ? sma[backIdx] : null
    const rising = back == null ? null : ma > back
    const last = bars[i].close
    const run = H / prev - 1
    const paced = pacedAt(bars, pre, i, 1, ctx)
    const checks: PlanCheck[] = [
      ck('Price $1–11', prev >= 1 && last <= 11, 'required', usd(last), 'scm-1@00:15-00:22'),
      ck('High at least 40% above the previous close', run >= 0.4, 'required', pctS(run), 'scm-1@01:14-01:26'),
      ck('Volume pace at least {x}× a normal day', paced == null ? null : paced >= 10, 'required', times(paced), 'scm-1@01:51-02:07', false, { x: 10 }),
      ck('Uptrend: the 20-bar average is rising', rising, 'required', usd(ma), 'scm-1@01:28-01:42', true),
      ck('Uptrend: price above the first 5-minute high', first5High > 0 ? last > first5High : null, 'required', usd(first5High), 'lesson3@0:35:29-0:35:46', true),
      ck('Base of {n} bars under the marked high after touching the 20-bar average', true, 'required', `${i - j + 1}`, 'scm-examples-1@01:44-01:49', true, { n: i - j + 1 }),
      notEtf(row, 'scm-1@00:15-00:22', true),
    ]
    const partial: PlanPartial = { fraction: SCM_PARTIAL, r: R, price: lv.target, done: false, time: null }
    return {
      side: 'long', entry: lv.entry, stop: lv.stop, risk: lv.risk, target: null, targetR: R, checks, partial,
      notes: [{ key: 'Take 75% at the partial target; the rest trails by hand (the plan keeps the original stop)' }],
      refs: { markedHigh: H, baseLow, sma20: r2(ma), prevClose: prev }, anchor: H,
    }
  }
  return walkSetups({
    strategy: 'scm', row, bars, barMin: 1, armFrom: SCM_FROM, armUntil: ctx.lastArm, entryUntil: ctx.exitBy, exitBy: ctx.exitBy,
    detect, rearmAfterFill: true, maxSeq: MAX_SEQ,
  })
}

// ---------------------------------------------------------------------------------------------------------------
// Reversal (30-minute candles from 5-minute bars)
// ---------------------------------------------------------------------------------------------------------------

/** First news day (A, reversals@08:27-08:56): the previous session did not already move ≥ 8% on ≥ 3× volume. */
function quietPrevSession(daily: Bar[]): boolean | null {
  const n = daily.length
  if (n < 2) return null
  const ch = daily[n - 1].close / daily[n - 2].close - 1
  const avg = avgVolBefore(daily, n - 1, 63)
  const rv = avg && avg > 0 ? daily[n - 1].volume / avg : null
  if (Math.abs(ch) < MOVE_MIN) return true
  return rv == null ? null : rv < 3
}

/** SPY's change from its previous close at bar time `min` (null without data). */
function spyChange(spy: SessionRow | null | undefined, min: number): number | null {
  if (!spy) return null
  const prev = prevCloseOf(spy)
  const xs = spy.m5.filter(b => b.min <= min)
  return prev && xs.length ? xs[xs.length - 1].close / prev - 1 : null
}

/** Reversal (reversals lesson): a move of ≥ 8% from the previous close sets the side (@02:19-02:29); volume pace ≥ 3×
 * (@01:42-01:56; lesson3@0:33:16-0:33:30); a trend (@02:02-02:17: price beyond the first 5-minute candle and the
 * extreme made after the opposite one, A, R?); the first news day (A, @08:27-08:56). When the newest 30-minute candle
 * makes no new high (short: no new low) (@03:38-04:02), buy STP a cent over it, stop a cent under it (@04:06-04:15);
 * the pullback stays within 40% of the move (@02:32-02:40) and the entry in its top 40% (@09:01-09:15). While the
 * next candle does not break it, the trigger moves to that candle. Target 2R (1.5 allowed, @04:19-04:48); exit in the
 * last 5 minutes (@05:08-05:18); arms 10:30–15:30 (A). */
export function reversalPlans(input: IntradayInput): Plan[] {
  const { row, settings } = input
  const ctx = sessionCtx(row)
  const bars = row.m5
  if (!ctx || ctx.prevClose == null || bars.length < 12 || bars[0].time !== '09:30') return []
  const prev = ctx.prevClose
  const pre = prefix(bars)
  const R = settings.targets.reversal
  const quiet = quietPrevSession(row.daily)
  const counts = bars.map((_, i) => bars30(bars.slice(0, i + 1)).length)
  const detect: Detect = i => {
    if (counts[i] === (i ? counts[i - 1] : 0)) return undefined
    const c30 = bars30(bars.slice(0, i + 1))
    if (c30.length < 2) return null
    const C = c30[c30.length - 1], P = c30[c30.length - 2]
    const up = pre.hi[i] / prev - 1, down = pre.lo[i] / prev - 1
    const side: PlanSide = up >= -down ? 'long' : 'short'
    if (Math.max(up, -down) < NEAR_MOVE * MOVE_MIN) return null
    if (side === 'long' ? !(C.high <= P.high) : !(C.low >= P.low)) return null
    const lv = triggerLevelsFor(side, C.high, C.low, R)
    if (!lv) return null
    const move = side === 'long' ? up : down
    const last = bars[i].close
    const hiI = pre.hiIdx[i], loI = pre.loIdx[i]
    const trend = side === 'long' ? last > bars[0].high && hiI > loI : last < bars[0].low && loI > hiI
    const rangeLo = Math.min(pre.lo[i], prev), rangeHi = Math.max(pre.hi[i], prev)
    const range = rangeHi - rangeLo
    const ext = side === 'long' ? hiI : loI
    // the pullback after the bar that made the extreme (that bar's own range came before its extreme, A)
    let back = side === 'long' ? pre.hi[i] : pre.lo[i]
    for (let x = ext + 1; x <= i; x++) back = side === 'long' ? Math.min(back, bars[x].low) : Math.max(back, bars[x].high)
    const pullback = range > 0 ? (side === 'long' ? pre.hi[i] - back : back - pre.lo[i]) / range : 1
    const entryPos = range > 0 ? (side === 'long' ? (lv.entry - rangeLo) / range : (rangeHi - lv.entry) / range) : 0
    const runVol = pre.cum[ext] / (ext + 1)
    const pbVol = i > ext ? (pre.cum[i] - pre.cum[ext]) / (i - ext) : null
    const paced = pacedAt(bars, pre, i, 5, ctx)
    const spy = spyChange(input.spy, bars[i].min)
    const checks: PlanCheck[] = [
      ck('Moved at least 8% from the previous close', Math.abs(move) >= MOVE_MIN, 'required', pctS(move), 'reversals@02:19-02:29'),
      ck('Volume pace at least {x}× a normal day', paced == null ? null : paced >= 3, 'required', times(paced), 'reversals@01:42-01:56', false, { x: 3 }),
      ck(side === 'long' ? 'Trend: above the first 5-minute high, the high after the low' : 'Trend: below the first 5-minute low, the low after the high', trend, 'required', usd(last), 'reversals@02:02-02:17', true),
      ck('First news day: the previous session had no big move on high volume', quiet, 'required', '', 'reversals@08:27-08:56', true),
      ck('Pullback at most 40% of the move', pullback <= 0.4, 'required', pctU(pullback), 'reversals@02:32-02:40'),
      ck('Entry in the outer 40% of the move', entryPos >= 0.6, 'required', pctU(entryPos), 'reversals@09:01-09:15'),
      ck('Pullback volume lighter than the run', pbVol == null ? null : pbVol < runVol, 'preferred', pbVol == null ? '' : times(pbVol / (runVol || 1)), 'reversals@09:20-10:32'),
      ck('SPY moving the same way', spy == null ? null : side === 'long' ? spy > 0 : spy < 0, 'preferred', spy == null ? '' : pctS(spy), 'reversals@02:48-03:04'),
      ck('Real news, not an offering or debt (check by hand)', null, 'manual', '', 'reversals@00:52-01:38'),
    ]
    return {
      side, entry: lv.entry, stop: lv.stop, risk: lv.risk, target: lv.target, targetR: R, checks, partial: null,
      notes: side === 'short' ? [SHORT_NOTE] : [], refs: { triggerHigh: C.high, triggerLow: C.low, prevClose: prev, movePct: r2(move * 100) },
    }
  }
  return walkSetups({
    strategy: 'reversal', row, bars, barMin: 5, armFrom: REVERSAL_FROM, armUntil: ctx.lastArm, entryUntil: ctx.exitBy, exitBy: ctx.exitBy,
    detect, rearmAfterFill: false, maxSeq: MAX_SEQ,
  })
}

// ---------------------------------------------------------------------------------------------------------------
// Spring (קפיץ, lesson3 §2A / §4.4)
// ---------------------------------------------------------------------------------------------------------------

export interface SpringBox { bars: number; from: number; top: number; bottom: number; touches: number }

/** Touches of an edge: bars whose high (short: low) comes within the tolerance of it (A). The first touch must be at
 * least SPRING_PAUSE_BARS before the newest bar (a climb making a new high each bar is not a pause), and the last
 * touch at least SPRING_PAUSE_BARS after the first (price came back to the edge; a slide away from it is not a box).
 * Otherwise at most 1 is reported (A). */
function touches(bars: MinuteBar[], from: number, to: number, side: PlanSide, edge: number, tol: number): number {
  let n = 0, first = -1, last = -1
  for (let j = from; j <= to; j++) {
    if (side === 'long' ? bars[j].high >= edge - tol : bars[j].low <= edge + tol) { n++; if (first < 0) first = j; last = j }
  }
  return first >= 0 && to - first >= SPRING_PAUSE_BARS && last - first >= SPRING_PAUSE_BARS ? n : Math.min(n, 1)
}

/** The longest consolidation ending at bar i: at least 8 bars (lesson3@0:36:02-0:37:07) whose range is at most a third
 * of the day's move so far (A), with at least two touches of the edge in the trade's direction
 * (lesson3@0:45:12-0:45:48). Null when there is none. */
export function springBox(bars: MinuteBar[], i: number, side: PlanSide, dayMove: number): SpringBox | null {
  if (!(dayMove > 0) || i + 1 < SPRING_MIN_BARS) return null
  let top = -Infinity, bottom = Infinity, best: SpringBox | null = null
  for (let k = 1; k <= i + 1; k++) {
    const b = bars[i - k + 1]
    top = Math.max(top, b.high); bottom = Math.min(bottom, b.low)
    if (top - bottom > SPRING_MAX_RANGE * dayMove) break
    if (k < SPRING_MIN_BARS) continue
    const from = i - k + 1
    const tol = Math.max(0.01, SPRING_TOUCH_TOL * (top - bottom))
    const t = touches(bars, from, i, side, side === 'long' ? top : bottom, tol)
    if (t >= 2) best = { bars: k, from, top, bottom, touches: t }
  }
  return best
}

/** Spring (lesson3@0:29:21-0:51:51), the lecturer's main intraday rule, 5-minute bars, long and short: a move of ≥ 8%
 * (@0:30:46-0:31:23), news (manual, @0:31:53-0:33:09), volume by 10:00 ET ≥ half the daily average (@0:33:16-0:34:49;
 * average of 63 sessions, A), a clear trend beyond the first 5-minute candle (@0:35:29-0:35:46). After a consolidation
 * of ≥ 8 bars with ≥ 2 touches of its high (short: low), buy STP a cent over the high (@0:43:31-0:44:20); stop a cent
 * under the low of the last 6 bars (@0:37:08-0:37:41), at least 25¢ (@0:37:32-0:37:41); target 2R (fr 37-15); flat at
 * exitBy (@0:39:29-0:39:35). Arms from 10:00 ET (A). Preferred: the breakout comes before 15:00 ET
 * (lesson5-options@1:30:10-1:30:43, A). */
export function springPlans(input: IntradayInput): Plan[] {
  const { row, settings } = input
  const ctx = sessionCtx(row)
  const bars = row.m5
  if (!ctx || ctx.prevClose == null || bars.length < SPRING_MIN_BARS + 1 || bars[0].time !== '09:30') return []
  const prev = ctx.prevClose
  const pre = prefix(bars)
  const sma = smaSeries(bars.map(b => b.close), 20)
  const R = settings.targets.spring
  const by10 = cumVolume(bars, SPRING_FROM)
  const detect: Detect = i => {
    const last = bars[i].close
    const chg = last / prev - 1
    const side: PlanSide = chg >= 0 ? 'long' : 'short'
    if (Math.abs(chg) < NEAR_MOVE * MOVE_MIN) return null
    const dayMove = Math.max(pre.hi[i], prev) - Math.min(pre.lo[i], prev)
    const box = springBox(bars, i, side, dayMove)
    if (!box) return null
    let ext = side === 'long' ? Infinity : -Infinity
    for (let j = Math.max(0, i - SPRING_STOP_BARS + 1); j <= i; j++) ext = side === 'long' ? Math.min(ext, bars[j].low) : Math.max(ext, bars[j].high)
    const entry = r2(side === 'long' ? box.top + 0.01 : box.bottom - 0.01)
    const lv = levels(side, entry, r2(side === 'long' ? ext - 0.01 : ext + 0.01), R, SPRING_MIN_STOP)
    if (!lv) return null
    const half = ctx.avg != null && ctx.avg > 0 ? by10 / ctx.avg : null
    const trend = side === 'long' ? last > bars[0].high : last < bars[0].low
    const paced = pacedAt(bars, pre, i, 5, ctx)
    const boxVol = (pre.cum[i] - (box.from ? pre.cum[box.from - 1] : 0)) / box.bars
    const runVol = box.from ? pre.cum[box.from - 1] / box.from : null
    const ma = sma[i]
    const maNear = ma == null ? null : side === 'long' ? ma >= lv.stop - lv.risk && ma <= lv.entry : ma <= lv.stop + lv.risk && ma >= lv.entry
    const checks: PlanCheck[] = [
      ck('Moved at least 8% from the previous close', Math.abs(chg) >= MOVE_MIN, 'required', pctS(chg), 'lesson3@0:30:46-0:31:23'),
      ck('Volume by 10:00 NY at least half the daily average', half == null ? null : half >= 0.5, 'required', times(half), 'lesson3@0:33:16-0:34:49', true),
      ck(side === 'long' ? 'Clear trend: price above the first 5-minute high' : 'Clear trend: price below the first 5-minute low', trend, 'required', usd(side === 'long' ? bars[0].high : bars[0].low), 'lesson3@0:35:29-0:35:46'),
      ck('Consolidation of {n} five-minute bars (at least 8)', true, 'required', `${box.bars * 5} min`, 'lesson3@0:36:02-0:37:07', false, { n: box.bars }),
      ck('Consolidation range within a third of the day’s move', true, 'required', pctU((box.top - box.bottom) / dayMove), 'lesson3@0:36:02-0:37:07', true),
      ck(side === 'long' ? '{n} touches of the consolidation high (at least 2)' : '{n} touches of the consolidation low (at least 2)', true, 'required', String(box.touches), 'lesson3@0:45:12-0:45:48', true, { n: box.touches }),
      ck('On pace for 2× the average volume by the close', paced == null ? null : paced >= 2, 'preferred', times(paced), 'lesson3@0:33:16-0:34:49', true),
      ck('Volume fades in the consolidation', runVol == null ? null : boxVol < runVol, 'preferred', runVol == null ? '' : times(boxVol / (runVol || 1)), 'lesson3@0:38:01-0:38:13'),
      ck('The 20-bar average is close to the stop area', maNear, 'preferred', ma == null ? '' : usd(ma), 'lesson3@0:38:16-0:38:42', true),
      // The breakout can come at the earliest in the bar after bar i; while the order waits this is re-read each bar,
      // so a plan that fills keeps the reading of the bar before the fill.
      ck('Breakout before 15:00 ET', bars[i].min + 5 < SPRING_BREAKOUT_BEFORE, 'preferred', minToTime(bars[i].min + 5), 'lesson5-options@1:30:10-1:30:43', true),
      ck('News behind the move (check by hand)', null, 'manual', '', 'lesson3@0:31:53-0:33:09'),
    ]
    return {
      side, entry: lv.entry, stop: lv.stop, risk: lv.risk, target: lv.target, targetR: R, checks, partial: null,
      notes: side === 'short' ? [SHORT_NOTE] : [],
      refs: { boxTop: box.top, boxBottom: box.bottom, boxBars: box.bars, touches: box.touches, prevClose: prev, movePct: r2(chg * 100) },
      anchor: side === 'long' ? box.top : box.bottom,
    }
  }
  return walkSetups({
    strategy: 'spring', row, bars, barMin: 5, armFrom: SPRING_FROM, armUntil: ctx.lastArm, entryUntil: ctx.exitBy, exitBy: ctx.exitBy,
    detect, rearmAfterFill: false, maxSeq: MAX_SEQ,
  })
}

// ---------------------------------------------------------------------------------------------------------------
// IPO day 2 (lesson3 §2B / §4.5)
// ---------------------------------------------------------------------------------------------------------------

/** IPO day 2 (lesson3@0:10:53-0:17:47): on the second trading day only — the row's daily history holds exactly one
 * session, the listing day (A) — buy STP a cent over the first 15-minute candle (three 5-minute bars), stop a cent
 * under it, from 09:45 ET. Requires high × 0.95 < low (lesson3@0:14:43-0:15:28) and ≥ 50K shares in that candle.
 * Not a clinical-stage biotech is a manual check. Exit at 2R or the close (lesson3@0:17:16-0:17:47). */
export function ipoDay2Plans(input: IntradayInput): Plan[] {
  const { row, settings } = input
  const ctx = sessionCtx(row)
  const bars = row.m5
  if (!ctx || row.daily.length !== 1 || bars.length < 3 || bars[0].time !== '09:30') return []
  const c15 = bars15(bars)
  const C = c15[0]
  if (!C || C.time !== '09:30') return []
  const R = settings.targets.ipoDay2
  const lv = triggerLevelsFor('long', C.high, C.low, R)
  if (!lv) return []
  const checks: PlanCheck[] = [
    ck('Second trading day after the listing', true, 'required', row.daily[0].date, 'lesson3@0:10:53-0:17:47', true),
    ck('Stop within 5%: high × 0.95 is below the low', C.high * 0.95 < C.low, 'required', pctU((C.high - C.low) / C.high), 'lesson3@0:14:43-0:15:28'),
    ck('At least 50K shares in the first 15 minutes', C.volume >= IPO_DAY2_MIN_VOL, 'required', `${Math.round(C.volume / 1000)}K`, 'lesson3@0:10:53-0:17:47'),
    notEtf(row, 'lesson3@0:10:53-0:17:47', true),
    ck('Not a clinical-stage biotech (check by hand)', null, 'manual', '', 'lesson3@0:10:53-0:17:47'),
  ]
  const setup: Setup = {
    side: 'long', entry: lv.entry, stop: lv.stop, risk: lv.risk, target: lv.target, targetR: R, checks, partial: null, notes: [],
    refs: { first15High: C.high, first15Low: C.low, first15Volume: C.volume },
  }
  const done = bars.findIndex(b => b.min + 5 >= OPEN_MIN + 15)
  return walkSetups({
    strategy: 'ipoDay2', row, bars, barMin: 5, armFrom: OPEN_MIN + 15, armUntil: ctx.lastArm, entryUntil: ctx.exitBy, exitBy: ctx.exitBy,
    detect: i => (i === done ? setup : undefined), rearmAfterFill: false, maxSeq: 1,
  })
}

// ---------------------------------------------------------------------------------------------------------------

/** Every intraday rule for one symbol's session (completed bars only), each plan tracked through those bars.
 * Bollinger option 1 is not here: planDaily's `bollingerOpenPlan` builds it from the same bars. */
export function intradayPlans(input: IntradayInput): Plan[] {
  return [...gapPlans(input), ...ipoDay2Plans(input), ...springPlans(input), ...scrPlans(input), ...scmPlans(input), ...reversalPlans(input)]
}
