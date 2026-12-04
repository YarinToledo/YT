/** Target sweep from the strategy lessons: for each fixed target (1R…5R), what the closed trades would have made had
 * every trade used that target. A trade "reaches" the target when its recorded best price got there; otherwise it
 * counts at its end-of-day result (the stop if stopped out) — the same rule as the journal's Target R (calc.targetR).
 * Before fees and slippage. */
import { rAt, rMultiple, targetR } from './calc'
import type { Direction, Trade } from './types'

export const SWEEP_TARGETS = [1, 1.5, 2, 2.5, 3, 4, 5]

export interface SweepFilter {
  /** 'ALL', 'UNTAGGED' or a setup value. */
  setup: string
  direction: 'ALL' | Direction
  /** Keep only trades whose stop was closer than this share of the entry (0.05 = 5%). */
  maxStopPct: number | null
  /** Keep only trades with an entry price at or above this. */
  minPrice: number | null
}
export const NO_FILTER: SweepFilter = { setup: 'ALL', direction: 'ALL', maxStopPct: null, minPrice: null }

export const stopPct = (t: Pick<Trade, 'entry_price' | 'stop_loss'>) => (t.entry_price > 0 && t.stop_loss != null ? Math.abs(t.entry_price - t.stop_loss) / t.entry_price : Infinity)

export function filterTrades(trades: Trade[], f: SweepFilter): Trade[] {
  return trades.filter(t =>
    t.status === 'CLOSED' &&
    (f.setup === 'ALL' || (f.setup === 'UNTAGGED' ? !t.setup : t.setup === f.setup)) &&
    (f.direction === 'ALL' || t.direction === f.direction) &&
    (f.maxStopPct == null || stopPct(t) < f.maxStopPct) &&
    (f.minPrice == null || t.entry_price >= f.minPrice))
}

export interface SweepRow {
  target: number
  /** Trades with a usable best price. */
  n: number
  /** Trades whose best price reached the target. */
  reached: number
  /** Share of trades with a positive result at this target. */
  winRate: number | null
  avgR: number | null
  /** Dollars made per $100 risked on each trade (avgR × 100). */
  per100: number | null
  totalR: number
}

export interface Sweep {
  rows: SweepRow[]
  /** Closed trades after the filter. */
  closed: number
  /** Of those, trades with a best price (the sample the sweep uses). */
  n: number
  /** Actual average R of the same trades, after recorded fees. */
  actualAvgR: number | null
  /** Target with the highest average R (ties go to the closer target). */
  best: number | null
}

export function targetSweep(trades: Trade[], targets = SWEEP_TARGETS): Sweep {
  const closed = trades.filter(t => t.status === 'CLOSED')
  const usable = closed.filter(t => rAt(t, t.best_price) != null && targetR(t, targets[0]) != null)
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  const rows = targets.map(target => {
    const rs = usable.map(t => targetR(t, target) as number)
    const a = avg(rs)
    return {
      target, n: rs.length,
      reached: usable.filter(t => (rAt(t, t.best_price) as number) >= target - 1e-9).length,
      winRate: rs.length ? rs.filter(r => r > 0).length / rs.length : null,
      avgR: a, per100: a == null ? null : a * 100,
      totalR: rs.reduce((s, r) => s + r, 0),
    }
  })
  let best: number | null = null, bestR = -Infinity
  for (const r of rows) if (r.avgR != null && r.avgR > bestR + 1e-9) { bestR = r.avgR; best = r.target }
  const actual = usable.map(rMultiple).filter((r): r is number => r != null)
  return { rows, closed: closed.length, n: usable.length, actualAvgR: avg(actual), best }
}

/** Distinct setups among closed trades, most used first. */
export function setupsInUse(trades: Trade[]): string[] {
  const m = new Map<string, number>()
  for (const t of trades) if (t.status === 'CLOSED' && t.setup) m.set(t.setup, (m.get(t.setup) ?? 0) + 1)
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)
}
