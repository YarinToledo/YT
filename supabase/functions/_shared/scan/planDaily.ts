// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Day-plan rules built from daily bars (the evening scan) plus, where the lesson needs it, the session's first
 * candles: SC Swing, Day After, Bollinger (open thresholds, option 1 trigger, option 2 limits) and IPO swing.
 * Pure (synced to Deno). Each plan is a rule check from the course lessons, not a recommendation; checks carry
 * lesson@mm:ss citations and `assumption` marks our readings (A). Text is English keys plus vars.
 * Input `daily` holds completed sessions, oldest first; its last bar is the scan day. `day` is the session the plan
 * is for (usually the next session; for live levels, today with today's completed 5-minute bars in `m5`). */
import type { Bar } from './indicators.ts'
import { stopLimitPrice, triggerLevelsFor } from './entryCalc.ts'
import { bars30, type MinuteBar } from './intraday.ts'
import { knownEtf } from './etfs.ts'
import { addSessions, exitByTime, isSessionDay, minToTime, sessionsBetween } from './marketClock.ts'
import { withQuality } from './planRisk.ts'
import { advanceDailyPlan } from './planTrack.ts'
import { makePlan, r2, type Plan, type PlanCheck, type PlanNote, type PlanSettings, type PlanSide } from './planTypes.ts'
import { avgVolBefore, bollinger, dayAfter, scSwing } from './strategyScan.ts'

export interface DailyInput {
  symbol: string
  name?: string | null
  daily: Bar[]
  day: string
  settings: PlanSettings
  /** IBKR contract stockType ('COMMON', 'ETF', 'ETN', …); null/undefined = unknown (checks that need it are not computable). */
  stockType?: string | null
  /** Today's completed 5-minute bars when `day` is today (Day After and Bollinger option 1 levels). */
  m5?: MinuteBar[]
}

/** Index ETFs of the Bollinger lesson (bollinger@10:00-10:37). DIA is not named there. */
export const BOLL_INDEX = ['SPY', 'QQQ', 'IWM'] as const
/** A symbol with at most this many daily bars in the "1 Y" scan counts as a recent listing (A: 1–2 months of IPO
 * excitement, lesson3@0:19:15-0:20:38; a data gap or an uplisting looks the same). */
export const IPO_MAX_BARS = 40
/** Evening watch distance from the band (A). */
export const NEAR_BAND = 0.03
/** SC Swing: the stop is at most this share of the entry under it (A: the 25% limit of lesson3@0:28:08-0:29:02 for
 * IPO swings; the sc-swing lesson states none). A wide inside bar fails it and lowers the grade, it does not drop the
 * plan. `settings.scSwingMaxStopPct` overrides it. */
export const SC_SWING_MAX_STOP = 0.25
/** The close is within NEAR_BAND of the edge on the inside, or already beyond it (A). */
const nearEdge = (side: PlanSide, close: number, edge: number) => (side === 'long' ? close <= edge * (1 + NEAR_BAND) : close >= edge * (1 - NEAR_BAND))

const pctS = (x: number) => `${(x * 100).toFixed(1)}%`
const usd = (x: number) => `$${x.toFixed(2)}`
const times = (x: number | null) => (x == null ? '—' : `${x.toFixed(1)}×`)

function ck(key: string, pass: boolean | null, level: PlanCheck['level'], value: string, cite: string, assumption = false, vars?: Record<string, string | number>): PlanCheck {
  return vars ? { key, vars, pass, level, value, cite, assumption } : { key, pass, level, value, cite, assumption }
}

const ETF_TYPES = ['ETF', 'ETN', 'ETP', 'ETC', 'FUND']
/** True / false from the contract type. Without it: true for the index ETFs, a known ETF/ETN or a leveraged or inverse
 * fund (etfs.ts: ticker list, leveraged.ts, the name), else null (unknown: the check is not computable, grade B). */
export function isEtf(symbol: string, stockType: string | null | undefined, name?: string | null): boolean | null {
  if ((BOLL_INDEX as readonly string[]).includes(symbol)) return true
  if (stockType != null && stockType !== '') return ETF_TYPES.includes(stockType.toUpperCase())
  return knownEtf(symbol, name) ? true : null
}
/** The required 'Not an ETF' check: the contract type, else the known-fund lists (A). */
export function notEtfCheck(symbol: string, stockType: string | null | undefined, cite: string, assumption = true, name?: string | null): PlanCheck {
  const e = isEtf(symbol, stockType, name)
  return ck('Not an ETF', e == null ? null : !e, 'required', stockType || (e ? 'ETF' : ''), cite, assumption)
}

const scanDayOf = (daily: Bar[]) => (daily.length ? daily[daily.length - 1].date : null)

// ---------------------------------------------------------------------------------------------------------------
// SC Swing
// ---------------------------------------------------------------------------------------------------------------

/** SC Swing (sc-swing@01:00-01:31; small-cap-scanner@00:17-00:50): a small cap up ≥ 70% to its high, then inside bars.
 * GTC before the open: buy STP LMT a cent above the last inside bar, limit entry × (1 + stpLmtPct) (3.37 → 3.45,
 * @09:46-09:53); stop STP a cent under its low; sell LMT at R (default 3R; 2–5R, @05:03-05:15, @05:56-09:00).
 * Unfilled: lapses after 3 sessions or when a close leaves the big bar's range (A, R?). Held: the tracker trails the
 * stop to each session's low − 1¢ (@02:25-02:48). A stop more than SC_SWING_MAX_STOP under the entry is a failed
 * preferred check (A, grade B). */
export function scSwingPlan(input: DailyInput): Plan | null {
  const { symbol, daily, day, settings } = input
  const scanDay = scanDayOf(daily)
  if (!scanDay || !(day > scanDay)) return null
  const R = settings.targets.scSwing
  const hit = scSwing(symbol, input.name ?? null, daily, R)
  if (!hit || !hit.levels) return null
  const { insideHigh, insideLow, bigHigh, bigLow } = hit.refs
  const cites = ['sc-swing@01:00-01:31', 'sc-swing@01:00-01:31', 'small-cap-scanner@00:17-00:50', 'small-cap-scanner@00:17-00:50']
  const checks: PlanCheck[] = hit.checks.map((c, i) => ck(c.key, c.pass, 'required', c.value, cites[i] ?? 'sc-swing@01:00-01:31', false, c.vars))
  const bigClose = daily.find(b => b.date === hit.signalDate)?.close ?? hit.price
  checks.push(ck('Price under $10', bigClose < 10, 'preferred', usd(bigClose), 'sc-swing@00:16-00:33'))
  checks.push(notEtfCheck(symbol, input.stockType, 'small-cap-scanner@00:17-00:50', true, input.name))
  const { entry, stop } = hit.levels
  const risk = r2(entry - stop)
  const maxStop = settings.scSwingMaxStopPct ?? SC_SWING_MAX_STOP
  checks.push(ck('Stop within {v} of the entry (≤{max}%)', risk <= entry * maxStop + 1e-9, 'preferred', pctS(risk / entry), 'lesson3@0:28:08-0:29:02', true,
    { v: pctS(risk / entry), max: Math.round(maxStop * 1000) / 10 }))
  const plan = makePlan({
    symbol, strategy: 'scSwing', side: 'long', entryDay: day, lastEntryDay: addSessions(day, 2),
    order: { type: 'STP LMT', entry, limit: stopLimitPrice(entry, settings.stpLmtPct), tif: 'GTC' },
    stop, target: r2(entry + R * risk), targetR: R, risk,
    refs: { insideHigh, insideLow, bigHigh, bigLow, cancelBelow: bigLow, cancelAbove: bigHigh, movePct: r2(hit.movePct ?? 0) },
    checks,
    notes: [{ key: 'Order placed before the open, good till cancelled; after each close the stop moves to that session’s low' }],
  })
  return withQuality(plan)
}

// ---------------------------------------------------------------------------------------------------------------
// Day After
// ---------------------------------------------------------------------------------------------------------------

/** Day N after the big day: daysSince + 1 + sessions from the scan day to `day` (holidays skipped). Valid 2..4
 * (day-after@02:27-02:48). */
export function dayAfterSessionN(daysSince: number, scanDay: string, day: string): number {
  return daysSince + 1 + sessionsBetween(scanDay, day)
}

/** Two-thirds stop variant (day-after@06:13-07:19): risk' = max(r2(risk·2/3), 0.65·risk); the R multiple is kept, so
 * the target moves closer: target = entry + R·risk'. */
export function twoThirdsLevels(entry: number, risk: number, R: number): { stop: number; target: number; risk: number } {
  const rr = Math.max(r2((risk * 2) / 3), 0.65 * risk)
  return { stop: r2(entry - rr), target: r2(entry + R * rr), risk: r2(rr) }
}

/** Day After (day-after lesson): a +25% close-to-close day (@00:43-00:53) above $10 (@00:28-00:40) on ≥ 3× the
 * 3-month volume (@01:06-01:18). On days 2–4 (@02:27-02:48): buy STP a cent above the first 30-minute candle, stop a
 * cent under it, target 1.7R (@02:53-02:55, @04:06-04:13, @05:19-06:11). Before that candle closes the plan is
 * 'forming' (no levels). Untriggered by exitBy → expired; the next session builds a new plan (day N+1 ≤ 4). */
export function dayAfterPlan(input: DailyInput): Plan | null {
  const { symbol, daily, day, settings } = input
  const scanDay = scanDayOf(daily)
  if (!scanDay || !(day > scanDay) || !isSessionDay(day)) return null
  const hit = dayAfter(symbol, input.name ?? null, daily)
  if (!hit || hit.daysSince == null || !hit.signalDate) return null
  const sessionN = dayAfterSessionN(hit.daysSince, scanDay, day)
  if (sessionN < 2 || sessionN > 4) return null
  const k = daily.findIndex(b => b.date === hit.signalDate)
  const big = daily[k]
  const avg = avgVolBefore(daily, k, 63)
  const rv = avg && avg > 0 ? big.volume / avg : null
  const move = (hit.movePct ?? 0) / 100
  const checks: PlanCheck[] = [
    ck('Up {v} on the signal day (≥25%)', move >= 0.25, 'required', pctS(move), 'day-after@00:43-00:53', false, { v: pctS(move) }),
    ck('Price above $10', big.close > 10, 'required', usd(big.close), 'day-after@00:28-00:40'),
    ck('Volume ≥3× the 3-month average', rv == null ? null : rv >= 3, 'required', times(rv), 'day-after@01:06-01:18'),
    ck('Price above $12', big.close > 12, 'preferred', usd(big.close), 'day-after@00:28-00:40'),
    ck('Real news behind the move (check by hand)', null, 'manual', '', 'day-after@01:22-02:25'),
  ]
  const R = settings.targets.dayAfter
  const exitBy = exitByTime(day)
  const base = {
    symbol, strategy: 'dayAfter' as const, side: 'long' as const, entryDay: day, lastEntryDay: day, sessionN, exitBy, entryUntil: exitBy,
    targetR: R, checks, refs: { bigHigh: big.high, bigLow: big.low, bigClose: big.close, movePct: r2(move * 100) },
  }
  const c = input.m5 && input.m5.length ? bars30(input.m5)[0] : undefined
  const lv = c && c.time === '09:30' ? triggerLevelsFor('long', c.high, c.low, R) : null
  if (!c || !lv) {
    return withQuality(makePlan({ ...base, status: 'forming', order: { type: 'STP', entry: 0, limit: null, tif: 'DAY' }, stop: null, target: null, risk: 0,
      notes: [{ key: 'Levels come from the first 30-minute candle (09:30–10:00 NY)' }] }))
  }
  let { stop, target, risk } = lv
  const notes: PlanNote[] = []
  if (settings.dayAfterStop === 'twoThirds') {
    ({ stop, target, risk } = twoThirdsLevels(lv.entry, lv.risk, R))
    notes.push({ key: 'Two-thirds stop: the same R multiple on a smaller risk, so the target is closer' })
  }
  return withQuality(makePlan({
    ...base, order: { type: 'STP', entry: lv.entry, limit: null, tif: 'DAY' }, stop, target, risk, armedAt: minToTime(c.min + 30),
    refs: { ...base.refs, first30High: c.high, first30Low: c.low }, notes,
  }))
}

// ---------------------------------------------------------------------------------------------------------------
// Bollinger
// ---------------------------------------------------------------------------------------------------------------

export interface BollThresholds {
  n: number; k: number
  lower: number; mid: number; upper: number       // evening band of the last n closes
  /** sup{x : x < lower(last n−1 closes ∪ {x})}: an open below it is outside the band drawn with the open as the
   * forming day's close (A, R?). Raw value; compare `open < lowerOpen`. */
  lowerOpen: number | null
  /** inf{x : x > upper(last n−1 closes ∪ {x})}. Compare `open > upperOpen`. */
  upperOpen: number | null
}

function band(xs: number[], k: number) {
  const n = xs.length, m = xs.reduce((a, b) => a + b, 0) / n
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / n)
  return { lower: m - k * sd, upper: m + k * sd }
}

/** Open thresholds by 40-step bisection on the band (bollinger@10:50-11:04; lesson3@0:07:07-0:07:21). x − lower(x) and
 * x − upper(x) rise with x (slope ≥ 0.95 − k·√(n−1)/n > 0 for k < 4.3), so each set is a half-line. */
export function bollingerThresholds(closes: number[], k = 2.1, n = 20): BollThresholds | null {
  const bb = bollinger(closes, n, k)
  if (!bb) return null
  const rest = closes.slice(-(n - 1))
  const m19 = rest.reduce((a, b) => a + b, 0) / rest.length
  const lowerAt = (x: number) => band([...rest, x], k).lower
  const upperAt = (x: number) => band([...rest, x], k).upper
  let lowerOpen: number | null = null
  if (0 < lowerAt(0)) {
    let lo = 0, hi = m19
    for (let i = 0; i < 40; i++) { const x = (lo + hi) / 2; if (x < lowerAt(x)) lo = x; else hi = x }
    lowerOpen = lo
  }
  let lo = m19, hi = Math.max(m19 * 4, 1)
  for (let i = 0; i < 60 && !(hi > upperAt(hi)); i++) hi *= 2
  if (!(hi > upperAt(hi))) return { n, k, lower: bb.lower, mid: bb.mid, upper: bb.upper, lowerOpen, upperOpen: null }
  for (let i = 0; i < 40; i++) { const x = (lo + hi) / 2; if (x > upperAt(x)) hi = x; else lo = x }
  return { n, k, lower: bb.lower, mid: bb.mid, upper: bb.upper, lowerOpen, upperOpen: hi }
}

/** The side an open outside the band starts (lesson3@0:06:51-0:07:25), or null. */
export function bollingerOpenSide(th: BollThresholds, open: number): PlanSide | null {
  if (th.lowerOpen != null && open < th.lowerOpen) return 'long'
  if (th.upperOpen != null && open > th.upperOpen) return 'short'
  return null
}

/** Bollinger universe: the index ETFs, or a non-ETF with close × 50-day average volume ≥ $0.5B (proxy for "large caps
 * only", bollinger@10:00-10:37; lesson3@0:06:27-0:06:39; strategyScan.ts:118, A). Any other ETF, a leveraged or
 * inverse fund included, is outside it, also when only the known-fund lists say so (etfs.ts). */
export function bollUniverseCheck(symbol: string, daily: Bar[], stockType: string | null | undefined, name?: string | null): PlanCheck {
  const index = (BOLL_INDEX as readonly string[]).includes(symbol)
  const last = daily[daily.length - 1]
  const dollar = last ? last.close * (avgVolBefore(daily, daily.length - 1, 50) ?? 0) : 0
  const etf = isEtf(symbol, stockType, name)
  const pass = index || (etf !== true && dollar >= 5e8)
  return ck('Large, liquid instrument (the lesson trades QQQ, SPY and large caps)', pass, 'required', `$${(dollar / 1e9).toFixed(1)}B/day`, 'bollinger@10:00-10:37', !index)
}
/** Bollinger's checks on the instrument: the universe, and for a name that is not an index ETF, 'Not an ETF'. Without a
 * stock type that check is not computable (?, grade B) unless the known-fund lists name it (A). Requiring a known
 * non-ETF instead would drop every large cap until the session rows carry stock_type (D3). */
function bollInstrumentChecks(input: DailyInput): PlanCheck[] {
  const uni = bollUniverseCheck(input.symbol, input.daily, input.stockType, input.name)
  if ((BOLL_INDEX as readonly string[]).includes(input.symbol)) return [uni]
  return [uni, notEtfCheck(input.symbol, input.stockType, 'lesson3@0:06:27-0:06:39', true, input.name)]
}

const thresholdRefs = (th: BollThresholds) => ({
  lower: r2(th.lower), mid: r2(th.mid), upper: r2(th.upper),
  ...(th.lowerOpen != null ? { lowerOpen: Math.floor(th.lowerOpen * 100) / 100 } : {}),
  ...(th.upperOpen != null ? { upperOpen: Math.ceil(th.upperOpen * 100) / 100 } : {}),
})

/** Evening watch rows for option 1: one 'forming' plan per side whose open threshold is within 3% of the close, or
 * already crossed by it (A).
 * Valid only on `day`: the session that opens outside the band (lesson3@0:07:41-0:08:14). */
export function bollingerWatch(input: DailyInput): Plan[] {
  const { symbol, daily, day, settings } = input
  const scanDay = scanDayOf(daily)
  if (!scanDay || !(day > scanDay)) return []
  const th = bollingerThresholds(daily.map(b => b.close), settings.bollK)
  if (!th) return []
  const inst = bollInstrumentChecks(input)
  if (inst.some(c => c.pass === false)) return []
  const close = daily[daily.length - 1].close
  const out: Plan[] = []
  for (const side of ['long', 'short'] as const) {
    const t = side === 'long' ? th.lowerOpen : th.upperOpen
    if (t == null || !nearEdge(side, close, t)) continue
    out.push(makePlan({
      symbol, strategy: 'boll1', side, entryDay: day, lastEntryDay: day, status: 'forming',
      order: { type: 'STP', entry: 0, limit: null, tif: 'DAY' }, stop: null, target: null, targetR: settings.targets.boll1, risk: 0,
      entryUntil: exitByTime(day), holdSessions: 10, refs: thresholdRefs(th), checks: inst,
      notes: [{ key: side === 'long' ? 'Watch: an open below {x} is outside the lower band' : 'Watch: an open above {x} is outside the upper band',
        vars: { x: usd(side === 'long' ? thresholdRefs(th).lowerOpen! : thresholdRefs(th).upperOpen!) } }],
    }))
  }
  return out
}

/** Option 1 on the session that opened outside the band (bollinger@10:50-11:04; lesson3@0:07:07-0:07:21): the trigger
 * is the first 30-minute candle (lesson3@0:07:15-0:07:21) — long a cent above its high, stop a cent under its low;
 * short mirrored (lesson3@0:06:51-0:07:25; bollinger@13:35-14:00). While the next 30-minute candle does not break
 * it, the trigger moves to that candle (bollinger@11:04-11:25, @12:04-12:19, @13:01-13:16). Same session only: not
 * filled by exitBy → expired (lesson3@0:07:41-0:08:14). Target R (default 3R, A; bollinger@15:13-16:55); hold ≤ 10
 * sessions (@12:28-12:32). Null when the open is inside the band or the first candle is not complete. */
export function bollingerOpenPlan(input: DailyInput): Plan | null {
  const { symbol, daily, day, settings } = input
  const scanDay = scanDayOf(daily)
  if (!scanDay || !(day > scanDay) || !input.m5?.length || input.m5[0].time !== '09:30') return null
  const th = bollingerThresholds(daily.map(b => b.close), settings.bollK)
  if (!th) return null
  const open = input.m5[0].open
  const side = bollingerOpenSide(th, open)
  if (!side) return null
  const c30 = bars30(input.m5)
  if (!c30.length || c30[0].time !== '09:30') return null
  let c = c30[0]
  for (let i = 1; i < c30.length; i++) {
    const breaks = side === 'long' ? c30[i].high >= r2(c.high + 0.01) : c30[i].low <= r2(c.low - 0.01)
    if (breaks) break
    c = c30[i]
  }
  const R = settings.targets.boll1
  const lv = triggerLevelsFor(side, c.high, c.low, R)
  if (!lv) return null
  const refs = thresholdRefs(th)
  const checks: PlanCheck[] = [
    ...bollInstrumentChecks(input),
    side === 'long'
      ? ck('Opened below the lower band ({k})', true, 'required', `${usd(open)} < ${usd(refs.lowerOpen ?? 0)}`, 'lesson3@0:07:07-0:07:21', true, { k: settings.bollK })
      : ck('Opened above the upper band ({k})', true, 'required', `${usd(open)} > ${usd(refs.upperOpen ?? 0)}`, 'lesson3@0:06:51-0:07:25', true, { k: settings.bollK }),
  ]
  const exitBy = exitByTime(day)
  return withQuality(makePlan({
    symbol, strategy: 'boll1', side, entryDay: day, lastEntryDay: day,
    order: { type: 'STP', entry: lv.entry, limit: null, tif: 'DAY' }, stop: lv.stop, target: lv.target, targetR: R, risk: lv.risk,
    armedAt: minToTime(c.min + 30), entryUntil: exitBy, holdSessions: 10,
    refs: { ...refs, open, triggerHigh: c.high, triggerLow: c.low }, checks,
    notes: c.min > 570 ? [{ key: 'Trigger moved to the {t} candle: it did not break the previous one', vars: { t: c.time } }] : [],
  }))
}

/** Option 2 (bollinger@17:54-19:38): limit orders placed the evening before, a few percent outside the band of the last
 * 20 closes — long LMT lower × (1 − p), short LMT upper × (1 + p), p = 1% index / 2% stock (@22:11-22:29). Listed when
 * the close is within 3% of the band or beyond it (A); re-priced each evening (A). No stop until the fill day closes: then a cent
 * under that day's low (short: over its high) (@18:48-19:11), set by the tracker. Target: the middle band, or R from the
 * actual stop (@19:14-19:38). Hold ≤ 10 sessions (A). The provisional risk for sizing assumes a stop 1% beyond the
 * limit (196/194, @19:22-19:33; A). */
export function bollingerLimitPlans(input: DailyInput): Plan[] {
  const { symbol, daily, day, settings } = input
  const scanDay = scanDayOf(daily)
  if (!scanDay || !(day > scanDay)) return []
  const bb = bollinger(daily.map(b => b.close), 20, settings.bollK)
  if (!bb) return []
  const inst = bollInstrumentChecks(input)
  if (inst.some(c => c.pass === false)) return []
  const index = (BOLL_INDEX as readonly string[]).includes(symbol)
  const p = index ? settings.boll2Pct.index : settings.boll2Pct.stock
  const close = daily[daily.length - 1].close
  const t = settings.targets.boll2
  const out: Plan[] = []
  for (const side of ['long', 'short'] as const) {
    const edge = side === 'long' ? bb.lower : bb.upper
    if (!(edge > 0) || !nearEdge(side, close, edge)) continue
    const limit = r2(side === 'long' ? bb.lower * (1 - p) : bb.upper * (1 + p))
    const plan = withQuality(makePlan({
      symbol, strategy: 'boll2', side, entryDay: day, lastEntryDay: day,
      order: { type: 'LMT', entry: limit, limit, tif: 'DAY' }, stop: null,
      target: t === 'mid' ? r2(bb.mid) : null, targetKind: t === 'mid' ? 'mid' : 'R', targetR: t === 'mid' ? null : t,
      risk: r2(limit * 0.01), holdSessions: 10,
      refs: { lower: r2(bb.lower), mid: r2(bb.mid), upper: r2(bb.upper), offsetPct: p * 100 },
      checks: [...inst, ck('Close within 3% of the band, or beyond it', true, 'required', pctS(close / edge - 1), 'bollinger@17:54-18:45', true)],
      notes: [{ key: 'No stop until the close of the fill day: then a cent beyond that day’s low or high' }],
    }))
    if (plan) out.push(plan)
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// IPO swing (lesson3 §2C)
// ---------------------------------------------------------------------------------------------------------------

/** IPO swing (lesson3@0:18:07-0:29:12): from day 2, buy STP a cent above the listing day's high, stop a cent under its
 * low; skip when entry × 0.75 > stop (lesson3@0:28:08-0:29:02); target 1.5–2R (fr 21-15). A recent listing is a symbol
 * with ≤ IPO_MAX_BARS daily bars, the first being day 1 (A). "Not a clinical-stage biotech" is a manual check (A).
 * The order is GTC with no stated expiry (A). Returns the plan walked through the bars since day 2, or null when it
 * closed before the scan day. */
export function ipoSwingPlan(input: DailyInput): Plan | null {
  const { symbol, daily, day, settings } = input
  const scanDay = scanDayOf(daily)
  if (!scanDay || !(day > scanDay) || daily.length > IPO_MAX_BARS) return null
  const d1 = daily[0]
  const R = settings.targets.ipoSwing
  const lv = triggerLevelsFor('long', d1.high, d1.low, R)
  if (!lv) return null
  const checks: PlanCheck[] = [
    ck('Recent listing: {n} sessions of history', true, 'required', String(daily.length), 'lesson3@0:18:07-0:19:15', true, { n: daily.length }),
    ck('Stop within 25% of the entry', !(lv.entry * 0.75 > lv.stop), 'required', pctS(lv.risk / lv.entry), 'lesson3@0:28:08-0:29:02'),
    notEtfCheck(symbol, input.stockType, 'lesson3@0:18:07-0:19:15', true, input.name),
    ck('Not a clinical-stage biotech (check by hand)', null, 'manual', '', 'lesson3@0:18:07-0:29:12', true),
  ]
  const entryDay = addSessions(d1.date, 1)
  const plan = withQuality(makePlan({
    symbol, strategy: 'ipoSwing', side: 'long', entryDay, lastEntryDay: null,
    order: { type: 'STP', entry: lv.entry, limit: null, tif: 'GTC' }, stop: lv.stop, target: lv.target, targetR: R, risk: lv.risk,
    refs: { day1High: d1.high, day1Low: d1.low }, checks,
  }))
  if (!plan || plan.status === 'near') return plan
  const walked = advanceDailyPlan(plan, daily)
  if (walked.exit && walked.exit.day < scanDay) return null
  return walked
}

// ---------------------------------------------------------------------------------------------------------------

/** Every daily-bar plan for one symbol: SC Swing, Day After (forming until the first 30-minute candle), Bollinger
 * option 1 (watch rows, or the live plan when `m5` holds today's bars), option 2 limits and IPO swing. Near misses are
 * included with status 'near'. */
export function dailyPlans(input: DailyInput): Plan[] {
  const out: Plan[] = []
  const push = (p: Plan | null) => { if (p) out.push(p) }
  push(scSwingPlan(input))
  push(dayAfterPlan(input))
  if (input.m5?.length) push(bollingerOpenPlan(input))
  else out.push(...bollingerWatch(input))
  out.push(...bollingerLimitPlans(input))
  push(ipoSwingPlan(input))
  return out
}
