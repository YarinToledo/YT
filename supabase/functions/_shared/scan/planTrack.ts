// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** What a plan's orders would have done on the bars we have: waiting → triggered → stopped / target / eod, or expired.
 * Statuses describe the rule's orders, not the user's fills. Pure (synced to Deno).
 * Worst case inside one bar: if a bar reaches both the stop and the target, the stop counts (orb.py:149-169).
 * The tracker commits state only for completed bars (`plan.track`); the forming bar is applied on top for display,
 * so tracking A then B gives the same plan as tracking A∪B, and a bar is never counted twice. */
import type { Bar } from './indicators.ts'
import { safeMin, type MinuteBar } from './intraday.ts'
import { isClosedStatus, r2, sideSign, type ExitReason, type Plan, type PlanNote, type PlanTrackState } from './planTypes.ts'

interface StepBar {
  key: string            // 'YYYY-MM-DD HH:MM' or 'YYYY-MM-DD ~' (daily)
  day: string
  time: string | null
  min: number | null
  endMin: number | null
  open: number; high: number; low: number; close: number
  daily: boolean
  cont: boolean          // a daily bar of a session already partly walked on intraday bars: no opening-gap logic
  forming: boolean
}

const dailyKey = (day: string) => `${day} ~`

/** The committed snapshot, or the plan itself when it has none. A snapshot taken while the plan was still 'forming'
 * (no levels yet) is ignored once the plan has levels, so the order is walked from the start. */
function baseState(p: Plan): PlanTrackState {
  const usable = p.track && !(p.track.status === 'forming' && p.status !== 'forming') ? p.track : null
  const t = usable ?? {
    through: null, status: p.status, stop: p.stop, target: p.target, risk: p.risk, fill: p.fill, triggeredAt: p.triggeredAt,
    exit: p.exit, best: p.fill ? p.fill.price : null, rMax: p.rMax, rNow: p.rNow, partial: p.partial, sessionsHeld: p.sessionsHeld, notes: p.notes,
  }
  return { ...t, partial: t.partial ? { ...t.partial } : null, notes: [...t.notes] }
}

function toPlan(p: Plan, eff: PlanTrackState, committed: PlanTrackState): Plan {
  return {
    ...p, status: eff.status, stop: eff.stop, target: eff.target, risk: eff.risk, fill: eff.fill, triggeredAt: eff.triggeredAt,
    exit: eff.exit, rMax: eff.rMax, rNow: eff.rNow, partial: eff.partial, sessionsHeld: eff.sessionsHeld, notes: eff.notes, track: committed,
  }
}

const addNote = (st: PlanTrackState, n: PlanNote) => { if (!st.notes.some(x => x.key === n.key)) st.notes = [...st.notes, n] }

/** R multiple of `price` from the fill, in units of the plan's risk per share. */
function rOf(p: Plan, st: PlanTrackState, price: number): number | null {
  if (!st.fill || !(st.risk > 0)) return null
  return Math.round(((sideSign(p.side) * (price - st.fill.price)) / st.risk) * 100) / 100
}

function close(p: Plan, st: PlanTrackState, b: StepBar, price: number, reason: ExitReason) {
  let r = rOf(p, st, price) ?? 0
  if (st.partial?.done) {
    const pr = rOf(p, st, st.partial.price) ?? st.partial.r
    r = Math.round((st.partial.fraction * pr + (1 - st.partial.fraction) * r) * 100) / 100
  }
  st.exit = { price: r2(price), day: b.day, time: b.time, reason, r }
  st.status = reason === 'stop' ? 'stopped' : reason === 'target' ? 'target' : 'eod'
  st.rNow = r
}

function updateBest(p: Plan, st: PlanTrackState, price: number) {
  const s = sideSign(p.side)
  st.best = st.best == null ? price : s > 0 ? Math.max(st.best, price) : Math.min(st.best, price)
  const rm = rOf(p, st, st.best)
  st.rMax = rm == null ? st.rMax : Math.max(0, rm)
}

const isStopType = (p: Plan) => p.order.type === 'STP' || p.order.type === 'STP LMT' || p.order.type === 'MKT'

/** Shown while a stop-limit rests beyond its cap; dropped once the limit is reached. */
const BEYOND_LIMIT = { key: 'Opened beyond the limit {lim}: the stop-limit order may not fill' }

interface Ctx { mids?: Map<string, number> }

/** One bar; mutates `st`. */
function step(p: Plan, st: PlanTrackState, b: StepBar, ctx: Ctx) {
  if (isClosedStatus(st.status) || st.status === 'forming') return
  const s = sideSign(p.side)
  const lastDay = p.lastEntryDay
  let fillBar = false
  let limitFill = false

  if (st.status === 'waiting') {
    if (b.day < p.entryDay) return
    if (lastDay != null && b.day > lastDay) { st.status = 'expired'; return }
    const armed = safeMin(p.armedAt)
    const inWindow = b.daily || b.day !== p.entryDay || armed == null || (b.min != null && b.min >= armed)
    if (inWindow) {
      const e = p.order.entry
      const lim = p.order.type === 'STP LMT' ? p.order.limit : null
      // A limit buy fills when price trades at or under it (at the open when the bar opens there); a sell mirrors it.
      const limitAt = (l: number) => (s > 0 ? b.low <= l : b.high >= l) ? (!b.cont && (s > 0 ? b.open <= l : b.open >= l) ? b.open : l) : null
      let fill: number | null = null
      if (p.order.type === 'LMT') {
        fill = limitAt(e)
        limitFill = true
      } else if (lim != null && st.touched) {
        // The stop was reached on an earlier bar beyond the cap: the order rests as a limit at the cap (IBKR stop-limit, A)
        fill = limitAt(lim)
        // A fill at the bar's open comes before the bar's range, like a stop fill, so the bar's extreme still counts (A)
        limitFill = !(fill != null && !b.cont && fill === b.open)
      } else if (p.order.type === 'MKT') {
        fill = b.open
      } else if (s > 0 ? b.high >= e : b.low <= e) {
        const px = !b.cont && (s > 0 ? b.open >= e : b.open <= e) ? b.open : e
        if (lim != null && (s > 0 ? px > lim : px < lim)) {
          // Opened beyond the stop-limit cap: no fill at the open (sc-swing@09:46-09:53). The stop is reached, so the
          // order now rests as a limit at the cap and fills if this or a later bar trades back to it (IBKR, A).
          st.touched = true
          if (s > 0 ? b.low <= lim : b.high >= lim) { fill = lim; limitFill = true }
        } else fill = px
      }
      if (fill != null) {
        st.status = 'triggered'
        st.fill = { price: r2(fill), day: b.day, time: b.time }
        st.triggeredAt = b.time
        st.best = st.fill.price
        st.rMax = 0
        st.notes = st.notes.filter(n => n.key !== BEYOND_LIMIT.key)
        fillBar = true
      } else if (lim != null && st.touched) {
        addNote(st, { key: BEYOND_LIMIT.key, vars: { lim: lim.toFixed(2) } })
      }
    }
  }

  // A daily bar of the fill session that was partly walked on intraday bars: its range mixes prices from before the
  // fill, so only the session-close rules run (A).
  const mixed = b.cont && !fillBar && st.fill != null && st.fill.day === b.day
  if (st.status === 'triggered' && !mixed) {
    // Stop first (worst case). A bar opening beyond the stop exits at the open: r < −1. A limit that filled beyond the
    // stop (the bar opened past both) exits at once at its fill (A).
    if (st.stop != null && (s > 0 ? b.low <= st.stop : b.high >= st.stop)) {
      const gap = !fillBar && !b.cont && (s > 0 ? b.open <= st.stop : b.open >= st.stop)
      const through = fillBar && st.fill != null && (s > 0 ? st.fill.price <= st.stop : st.fill.price >= st.stop)
      close(p, st, b, through ? st.fill!.price : gap ? b.open : st.stop, 'stop')
      return
    }
    // In the fill bar a stop-order fill comes before the bar's extreme, so the extreme counts; a limit fill does not (A).
    const extremeCounts = !fillBar || (isStopType(p) && !limitFill)
    const extreme = s > 0 ? b.high : b.low
    if (extremeCounts) {
      if (st.partial && !st.partial.done && (s > 0 ? b.high >= st.partial.price : b.low <= st.partial.price)) {
        st.partial = { ...st.partial, done: true, time: b.time }
      }
      if (st.target != null && (s > 0 ? b.high >= st.target : b.low <= st.target)) {
        const gap = !fillBar && !b.cont && (s > 0 ? b.open >= st.target : b.open <= st.target)
        updateBest(p, st, extreme)
        close(p, st, b, gap ? b.open : st.target, 'target')
        return
      }
      updateBest(p, st, extreme)
    } else {
      updateBest(p, st, s > 0 ? Math.max(st.fill!.price, b.close) : Math.min(st.fill!.price, b.close))
    }
    st.rNow = rOf(p, st, b.close)
  }

  if (b.forming) return

  // Same-day plans: at the bar that ends at exitBy (the 15:50 bar; 12:50 on half days) — triggered → eod at its
  // close, waiting → expired (gaps@06:37-06:44; reversals@05:08-05:18).
  const exitBy = safeMin(p.exitBy)
  if (!b.daily && exitBy != null && b.endMin != null && b.endMin >= exitBy) {
    if (st.status === 'triggered') close(p, st, b, b.close, 'eod')
    else if (st.status === 'waiting') st.status = 'expired'
    return
  }
  // Entry window end on the last entry day (SCR 12:05, Bollinger option 1 at exitBy; all A).
  const until = safeMin(p.entryUntil)
  if (st.status === 'waiting' && !b.daily && until != null && b.day === (lastDay ?? p.entryDay) && b.endMin != null && b.endMin >= until) {
    st.status = 'expired'
    return
  }

  if (b.daily) sessionClose(p, st, b, ctx)
}

/** End-of-session rules for multi-day plans (applied on a daily bar). */
function sessionClose(p: Plan, st: PlanTrackState, b: StepBar, ctx: Ctx) {
  const s = sideSign(p.side)
  if (st.status === 'waiting') {
    // Cancel when a close leaves the setup's range (SC Swing: the big bar's range, A, R?)
    const below = p.refs.cancelBelow, above = p.refs.cancelAbove
    if ((below != null && b.close < below) || (above != null && b.close > above)) {
      st.status = 'expired'
      addNote(st, { key: 'A close left the setup range, so the order lapsed (A)' })
      return
    }
    if (p.lastEntryDay != null && b.day >= p.lastEntryDay) st.status = 'expired'
    return
  }
  if (st.status !== 'triggered' || !st.fill) return
  // Bollinger option 2: the stop is set at the fill day's close under that day's low (bollinger@18:48-19:11).
  if (st.stop == null && st.fill.day === b.day) {
    st.stop = r2(s > 0 ? b.low - 0.01 : b.high + 0.01)
    const risk = r2(Math.abs(st.fill.price - st.stop))
    if (risk > 0) st.risk = risk
    if (p.targetKind === 'R' && p.targetR != null) st.target = r2(st.fill.price + s * p.targetR * st.risk)
    st.rMax = st.best == null ? st.rMax : Math.max(0, rOf(p, st, st.best) ?? 0)
    st.rNow = rOf(p, st, b.close)
  }
  st.sessionsHeld += 1
  // SC Swing: after each session the stop moves to that session's low − 1¢ (sc-swing@02:25-02:48).
  if (p.strategy === 'scSwing' && st.stop != null) {
    const trail = r2(s > 0 ? b.low - 0.01 : b.high + 0.01)
    st.stop = s > 0 ? Math.max(st.stop, trail) : Math.min(st.stop, trail)
  }
  // Middle-band target re-read each evening (A).
  if (p.targetKind === 'mid') {
    const mid = ctx.mids?.get(b.day)
    if (mid != null && (s > 0 ? mid > st.fill.price : mid < st.fill.price)) st.target = r2(mid)
  }
  if (p.strategy === 'scSwing' && st.sessionsHeld >= 6) addNote(st, { key: 'Held {n} sessions: the lesson usually holds up to 5–6 days', vars: { n: 6 } })
  if (p.holdSessions != null && st.sessionsHeld >= p.holdSessions) close(p, st, b, b.close, 'hold')
}

function walk(p: Plan, st: PlanTrackState, bars: StepBar[], ctx: Ctx) {
  for (const b of bars) {
    if (st.through != null && b.key <= st.through) continue
    step(p, st, b, ctx)
    st.through = b.key
  }
}

function minuteSteps(day: string, bars: MinuteBar[], barMin: number, forming: boolean): StepBar[] {
  return [...bars].sort((a, b) => a.min - b.min).map(b => ({
    key: `${day} ${b.time}`, day, time: b.time, min: b.min, endMin: b.min + barMin,
    open: b.open, high: b.high, low: b.low, close: b.close, daily: false, cont: false, forming,
  }))
}

export interface TrackOptions {
  day: string                    // ET session of the bars
  live?: MinuteBar | null        // the forming bar: applied for display, never committed
  barMin?: number                // 5 (1 for SCM)
  /** No more bars will come today (EOD sweep): a same-day plan still open is closed at the last close / expired. */
  final?: boolean
}

/** Track a plan through one session's completed intraday bars (after `armedAt`), then the forming bar. */
export function trackPlan(plan: Plan, bars: MinuteBar[], o: TrackOptions): Plan {
  const barMin = o.barMin ?? 5
  const st = baseState(plan)
  walk(plan, st, minuteSteps(o.day, bars, barMin, false), {})
  if (o.final && plan.exitBy != null && plan.entryDay <= o.day) {
    const last = bars.length ? [...bars].sort((a, b) => a.min - b.min)[bars.length - 1] : null
    if (st.status === 'triggered' && last) {
      close(plan, st, { key: `${o.day} ${last.time}`, day: o.day, time: last.time, min: last.min, endMin: last.min + barMin, open: last.open, high: last.high, low: last.low, close: last.close, daily: false, cont: false, forming: false }, last.close, 'eod')
    } else if (st.status === 'waiting') st.status = 'expired'
  }
  const committed = { ...st, partial: st.partial ? { ...st.partial } : null, notes: [...st.notes] }
  const eff = { ...committed, partial: committed.partial ? { ...committed.partial } : null, notes: [...committed.notes] }
  if (o.live && !o.final) {
    const [b] = minuteSteps(o.day, [o.live], barMin, true)
    if (committed.through == null || b.key > committed.through) step(plan, eff, b, {})
  }
  return toPlan(plan, eff, committed)
}

export interface DailyTrackOptions {
  day?: string                   // today's ET session, for the intraday bars below
  m5?: MinuteBar[]               // today's completed bars
  live?: MinuteBar | null
  barMin?: number
  final?: boolean
  midN?: number                  // middle band length for 'mid' targets (20)
}

/** Track a multi-day plan: daily bars from its entry day (sessions before `o.day`), then today's intraday bars.
 * Session-close rules run on each daily bar: SC Swing trailing stop, Bollinger option 2 stop at the fill day's close,
 * the middle-band target, hold limits and the end of the entry window. */
export function advanceDailyPlan(plan: Plan, daily: Bar[], o: DailyTrackOptions = {}): Plan {
  const sorted = [...daily].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).filter(b => o.day == null || b.date < o.day)
  const midN = o.midN ?? 20
  const mids = new Map<string, number>()
  for (let i = midN - 1; i < sorted.length; i++) {
    let sum = 0
    for (let j = i - midN + 1; j <= i; j++) sum += sorted[j].close
    mids.set(sorted[i].date, sum / midN)
  }
  const st = baseState(plan)
  const steps: StepBar[] = sorted.filter(b => b.date >= plan.entryDay).map(b => ({
    key: dailyKey(b.date), day: b.date, time: null, min: null, endMin: null, open: b.open, high: b.high, low: b.low, close: b.close,
    daily: true, cont: st.through != null && st.through.startsWith(`${b.date} `) && st.through !== dailyKey(b.date), forming: false,
  }))
  walk(plan, st, steps, { mids })
  const mid: Plan = toPlan(plan, st, st)
  if (o.day && (o.m5?.length || o.live)) return trackPlan(mid, o.m5 ?? [], { day: o.day, live: o.live, barMin: o.barMin, final: o.final })
  return { ...mid, track: { ...st, partial: st.partial ? { ...st.partial } : null, notes: [...st.notes] } }
}

/** R of a price for a plan with a fill (from the fill, in the plan's risk), or null. */
export function planR(plan: Plan, price: number): number | null {
  if (!plan.fill || !(plan.risk > 0)) return null
  return Math.round(((sideSign(plan.side) * (price - plan.fill.price)) / plan.risk) * 100) / 100
}
