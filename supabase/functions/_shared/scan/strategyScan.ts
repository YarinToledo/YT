// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Strategy screens from the course lessons, evaluated on daily bars after the close (the last bar is the latest
 * session). Only rules that daily bars can decide are checked; intraday triggers (5- and 30-minute candles,
 * 1-minute pullbacks) are shown as text. Results list stocks that meet the lesson's conditions; they are not
 * recommendations, and news must be checked by hand. */
import type { Bar } from './indicators.ts'

export type StrategyId = 'scSwing' | 'dayAfter' | 'bollinger' | 'gap' | 'scm' | 'scr'
/** 'next': the setup is for the next session. 'today': a same-day strategy — today's movers, for review. */
export const STRATEGY_TIMING: Record<StrategyId, 'next' | 'today'> = { scSwing: 'next', dayAfter: 'next', bollinger: 'next', gap: 'today', scm: 'today', scr: 'today' }
/** Matching journal tag (lib/strategies.ts). */
export const STRATEGY_TAG: Record<StrategyId, string> = { scSwing: 'SC Swing', dayAfter: 'Day after', bollinger: 'Bollinger', gap: 'Gap', scm: 'SCM', scr: 'SCR' }

export interface Check { key: string; pass: boolean; value: string; vars?: Record<string, string | number> }
export interface Levels { entry: number; stop: number; target: number; rr: number }
export interface StrategyHit {
  strategy: StrategyId
  symbol: string
  name: string | null
  date: string
  price: number
  pass: boolean
  checks: Check[]
  /** Computable order levels (SC Swing only). */
  levels: Levels | null
  /** Reference prices for intraday triggers. */
  refs: Record<string, number>
  /** Sessions since the signal day (0 = the last bar). */
  daysSince?: number
  /** Date of the move that triggered the setup, and its size (for the news check). */
  signalDate?: string
  movePct?: number
}

const r2 = (n: number) => Math.round(n * 100) / 100
const pctS = (x: number) => `${(x * 100).toFixed(1)}%`
const times = (x: number | null) => (x == null ? '—' : `${x.toFixed(1)}×`)
const usd = (x: number) => `$${x.toFixed(2)}`

/** Average volume of the `n` sessions before bar `i` (so the spike doesn't inflate its own baseline). */
export function avgVolBefore(bars: Bar[], i: number, n: number): number | null {
  const from = Math.max(0, i - n)
  const xs = bars.slice(from, i).map(b => b.volume)
  return xs.length >= Math.min(n, 10) ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}
const relVol = (bars: Bar[], i: number, n: number) => { const a = avgVolBefore(bars, i, n); return a && a > 0 ? bars[i].volume / a : null }

/** Bollinger bands with a population standard deviation, as in charting platforms. */
export function bollinger(closes: number[], n = 20, k = 2.1) {
  if (closes.length < n) return null
  const xs = closes.slice(-n), mid = xs.reduce((a, b) => a + b, 0) / n
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - mid) ** 2, 0) / n)
  return { mid, upper: mid + k * sd, lower: mid - k * sd }
}

const hit = (strategy: StrategyId, symbol: string, name: string | null, bars: Bar[], checks: Check[], extra: Partial<StrategyHit> = {}): StrategyHit => {
  const last = bars[bars.length - 1]
  return { strategy, symbol, name, date: last.date, price: last.close, pass: checks.every(c => c.pass), checks, levels: null, refs: {}, ...extra }
}

/** SC Swing: a small cap up ≥70% to its high, then inside bars. Entry above the last inside bar's high, stop at its low. */
export function scSwing(symbol: string, name: string | null, bars: Bar[], targetR = 3): StrategyHit | null {
  const n = bars.length
  if (n < 25) return null
  for (const k of [n - 2, n - 3]) {
    const big = bars[k], prev = bars[k - 1]
    if (!prev || prev.close <= 0) continue
    const run = big.high / prev.close - 1
    if (run < 0.7) continue
    const after = bars.slice(k + 1)
    const inside = after.every(b => b.high <= big.high && b.low >= big.low)
    const last = bars[n - 1]
    const rv = relVol(bars, k, 30)
    const entry = r2(last.high + 0.01), stop = r2(last.low - 0.01)
    const checks: Check[] = [
      { key: 'Up {v} to the high on the signal day (≥70%)', pass: true, value: pctS(run), vars: { v: pctS(run) } },
      { key: 'Inside bar after the big day', pass: inside, value: inside ? '✓' : '✗' },
      { key: 'Price $1.5–$60', pass: big.close >= 1.5 && big.close <= 60, value: usd(big.close) },
      { key: 'Signal-day volume over 1M and ≥4× the 30-day average', pass: big.volume > 1e6 && (rv ?? 0) >= 4, value: `${(big.volume / 1e6).toFixed(1)}M · ${times(rv)}` },
    ]
    const levels = stop > 0 && entry > stop ? { entry, stop, target: r2(entry + targetR * (entry - stop)), rr: targetR } : null
    return hit('scSwing', symbol, name, bars, checks, { levels, refs: { bigHigh: big.high, bigLow: big.low, insideHigh: last.high, insideLow: last.low }, daysSince: n - 1 - k, signalDate: big.date, movePct: run * 100 })
  }
  return null
}

/** The day after: a +25% day (close to close) with ≥3× volume above $10; entries on days 2–4 above the first
 * 30-minute high, stop at its low, target 1.7R. */
export function dayAfter(symbol: string, name: string | null, bars: Bar[]): StrategyHit | null {
  const n = bars.length
  if (n < 25) return null
  for (let k = n - 1; k >= n - 3; k--) {
    const big = bars[k], prev = bars[k - 1]
    if (!prev || prev.close <= 0) continue
    const ch = big.close / prev.close - 1
    if (ch < 0.25) continue
    const rv = relVol(bars, k, 50)
    const checks: Check[] = [
      { key: 'Up {v} on the signal day (≥25%)', pass: true, value: pctS(ch), vars: { v: pctS(ch) } },
      { key: 'Price above $10', pass: big.close > 10, value: usd(big.close) },
      { key: 'Volume ≥3× the 50-day average', pass: (rv ?? 0) >= 3, value: times(rv) },
    ]
    // Next session is day 2 when the big day is the last bar.
    return hit('dayAfter', symbol, name, bars, checks, { refs: { bigHigh: big.high, bigClose: big.close, lastHigh: bars[n - 1].high, lastLow: bars[n - 1].low }, daysSince: n - 1 - k, signalDate: big.date, movePct: ch * 100 })
  }
  return null
}

/** Bollinger (20, 2.1) mean reversion, long side: the last session opened or closed below the lower band. */
export function bollingerSetup(symbol: string, name: string | null, bars: Bar[]): StrategyHit | null {
  if (bars.length < 25) return null
  const bb = bollinger(bars.map(b => b.close))
  if (!bb) return null
  const last = bars[bars.length - 1]
  const below = last.open < bb.lower || last.close < bb.lower
  if (!below) return null
  return hit('bollinger', symbol, name, bars, [
    { key: 'Opened or closed below the lower band (20, 2.1)', pass: true, value: `${usd(Math.min(last.open, last.close))} < ${usd(bb.lower)}` },
    { key: 'Large, liquid instrument (the lesson trades QQQ, SPY and large caps)', pass: last.close * avgVolOr0(bars) >= 5e8, value: `$${((last.close * avgVolOr0(bars)) / 1e9).toFixed(1)}B/day` },
  ], { refs: { lower: r2(bb.lower), mid: r2(bb.mid), upper: r2(bb.upper) } })
}
const avgVolOr0 = (bars: Bar[]) => avgVolBefore(bars, bars.length - 1, 50) ?? 0

/** Gap: opened ≥5% above the previous close on unusual volume. The lesson's filters: gap 5–10%, price over $15. */
export function gapSetup(symbol: string, name: string | null, bars: Bar[]): StrategyHit | null {
  const n = bars.length
  if (n < 25) return null
  const last = bars[n - 1], prev = bars[n - 2]
  const gap = last.open / prev.close - 1
  if (gap < 0.05) return null
  const rv = relVol(bars, n - 1, 50)
  return hit('gap', symbol, name, bars, [
    { key: 'Gap up {v} at the open (≥5%)', pass: true, value: pctS(gap), vars: { v: pctS(gap) } },
    { key: 'Volume ≥2× the 50-day average', pass: (rv ?? 0) >= 2, value: times(rv) },
    { key: 'Gap 5–10% (the better group in the lesson)', pass: gap <= 0.1, value: pctS(gap) },
    { key: 'Price above $15 (the better group in the lesson)', pass: last.open > 15, value: usd(last.open) },
  ], { refs: { open: last.open, prevClose: prev.close }, signalDate: last.date, movePct: gap * 100 })
}

/** SCM pre-screen: $1–$11, high ≥40% above the previous close, volume ≥10× average. Entries are on 1-minute charts. */
export function scmSetup(symbol: string, name: string | null, bars: Bar[]): StrategyHit | null {
  const n = bars.length
  if (n < 25) return null
  const last = bars[n - 1], prev = bars[n - 2]
  const run = last.high / prev.close - 1
  if (run < 0.4) return null
  const rv = relVol(bars, n - 1, 30)
  return hit('scm', symbol, name, bars, [
    { key: 'High {v} above the previous close (≥40%)', pass: true, value: pctS(run), vars: { v: pctS(run) } },
    { key: 'Price $1–$11', pass: prev.close >= 1 && last.close <= 11, value: usd(last.close) },
    { key: 'Volume ≥10× the 30-day average', pass: (rv ?? 0) >= 10, value: times(rv) },
  ], { signalDate: last.date, movePct: run * 100 })
}

/** SCR pre-screen: $1–$10, high ≥25% above the previous close, volume ≥5× average. Entries are on 5-minute charts. */
export function scrSetup(symbol: string, name: string | null, bars: Bar[]): StrategyHit | null {
  const n = bars.length
  if (n < 25) return null
  const last = bars[n - 1], prev = bars[n - 2]
  const run = last.high / prev.close - 1
  if (run < 0.25) return null
  const rv = relVol(bars, n - 1, 30)
  return hit('scr', symbol, name, bars, [
    { key: 'High {v} above the previous close (≥25%)', pass: true, value: pctS(run), vars: { v: pctS(run) } },
    { key: 'Price $1–$10', pass: prev.close >= 1 && last.close <= 10, value: usd(last.close) },
    { key: 'Volume ≥5× the 30-day average', pass: (rv ?? 0) >= 5, value: times(rv) },
  ], { signalDate: last.date, movePct: run * 100 })
}

export function scanStrategies(cands: { symbol: string; name: string | null; bars: Bar[] }[], targetR = 3): StrategyHit[] {
  const out: StrategyHit[] = []
  for (const c of cands) {
    for (const f of [() => scSwing(c.symbol, c.name, c.bars, targetR), () => dayAfter(c.symbol, c.name, c.bars), () => bollingerSetup(c.symbol, c.name, c.bars), () => gapSetup(c.symbol, c.name, c.bars), () => scmSetup(c.symbol, c.name, c.bars), () => scrSetup(c.symbol, c.name, c.bars)]) {
      const h = f(); if (h) out.push(h)
    }
  }
  return out.sort((a, b) => Number(b.pass) - Number(a.pass) || a.symbol.localeCompare(b.symbol))
}

/** Symbols with a +25% close or +70% high in the last 3 sessions, to keep scanning them for day-after and SC Swing
 * setups after they drop off the daily gainers list. */
export function recentMovers(cands: { symbol: string; bars: Bar[] }[]): string[] {
  return cands.filter(c => {
    const b = c.bars, n = b.length
    for (let k = n - 1; k >= Math.max(1, n - 3); k--) {
      const p = b[k - 1].close
      if (p > 0 && (b[k].close / p - 1 >= 0.25 || b[k].high / p - 1 >= 0.7)) return true
    }
    return false
  }).map(c => c.symbol)
}
