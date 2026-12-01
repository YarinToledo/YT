/** A fictional demo day for "Today's trading plan": made-up symbols (DEMO…) and made-up prices, run through the real
 * engine so every section of the page has rows (Act now, Before the open, At the open, Live, Closed today, Near
 * misses). It never touches the network or storage. The page must label it fictional ('Fictional demo day: made-up
 * symbols and prices, not market data'); it is a rule check from the course lessons, not a recommendation.
 * The demo clock is 13:42 NY on the given session (12:42 on half days), with the bars 15 minutes delayed. */
import type { Bar } from './indicators'
import type { MinuteBar, SessionRow } from './intraday'
import { addSessions, etInstant, isSessionDay, minToTime, nextSessionDay, sessionInfo } from './marketClock'
import { evaluateSession, type EngineResult } from './planEngine'
import { DEFAULT_PLAN_SETTINGS } from './planRisk'
import type { PlanSettings } from './planTypes'

export const DEMO_NAME = 'Fictional demo company'
/** Banner key for the page (English i18n key). */
export const DEMO_LABEL = 'Fictional demo day: made-up symbols and prices, not market data'

export interface DemoDay {
  fictional: true
  day: string
  now: number                // epoch ms of the demo clock
  asOf: string               // ET time of the newest completed bar
  rows: SessionRow[]
  result: EngineResult
}

const r2 = (n: number) => Math.round(n * 100) / 100

/** 5-minute bars from waypoints [bar index, close], linearly in between; open = previous close; wicks of `wick`. */
function path(open: number, pts: [number, number][], wick: number, vol: (i: number) => number): MinuteBar[] {
  const out: MinuteBar[] = []
  let prev = open
  for (let k = 1; k < pts.length; k++) {
    const [i0, c0] = pts[k - 1], [i1, c1] = pts[k]
    for (let i = k === 1 ? i0 : i0 + 1; i <= i1; i++) {
      const c = r2(i1 === i0 ? c1 : c0 + ((c1 - c0) * (i - i0)) / (i1 - i0))
      const o = r2(prev)
      out.push({ time: minToTime(570 + 5 * i), min: 570 + 5 * i, open: o, high: r2(Math.max(o, c) + wick), low: r2(Math.min(o, c) - wick), close: c, volume: vol(i) })
      prev = c
    }
  }
  return out
}
/** Replace fields of bar i. */
const set = (bars: MinuteBar[], i: number, b: Partial<MinuteBar>) => { if (bars[i]) bars[i] = { ...bars[i], ...b } }
/** n quiet sessions ending on `last` (inclusive). */
const flatDaily = (last: string, n: number, close: number, volume: number, swing = 0.01): Bar[] =>
  Array.from({ length: n }, (_, i) => ({ date: addSessions(last, i - (n - 1)), open: close, high: r2(close * (1 + swing)), low: r2(close * (1 - swing)), close, volume }))
/** Daily bars from closes, one session each, ending on `last`. */
const fromCloses = (last: string, closes: number[], volume: number, wick: number): Bar[] =>
  closes.map((c, i) => ({ date: addSessions(last, i - (closes.length - 1)), open: c, high: c + wick, low: c - wick, close: c, volume }))

/** The demo symbols' session rows for `day`: completed bars up to the demo clock, then the forming bar. */
export function demoRows(day: string): SessionRow[] {
  const info = sessionInfo(day)
  const clock = Math.min(13 * 60 + 40, (info.closeMin ?? 960) - 20)
  const lastBar = Math.floor((clock - 570) / 5) - 1     // completed bars 0..lastBar
  const d1 = addSessions(day, -1), d2 = addSessions(day, -2), d3 = addSessions(day, -3)
  const firsts = (v1: number, v2: number): Bar[] => [
    { date: d2, open: 1, high: 1, low: 1, close: 1, volume: v1 }, { date: d1, open: 1, high: 1, low: 1, close: 1, volume: v2 }]
  const N = lastBar + 1                                  // the forming bar
  const mk = (symbol: string, prevClose: number, daily: Bar[], m5: MinuteBar[], prevFirst5: Bar[] = []): SessionRow => ({
    v: 1, symbol, day, fetchedAt: null, asOf: minToTime(570 + 5 * N), lagS: 900, delayed: true, name: DEMO_NAME, stockType: 'COMMON',
    sources: ['DEMO'], prevClose, prevCloseSrc: 'daily', daily, prevFirst5, m5: m5.slice(0, N), m5Live: m5[N] ?? null, m1: [], m1Live: null,
  })
  const rows: SessionRow[] = []

  // DEMOG — Gap: +6.5% on 2.9× the opening volume → buy 43.01, stop 42.49; the 2R target 44.05 is reached (Closed today)
  {
    const m5 = path(42.6, [[0, 42.9], [1, 42.95], [2, 43.3], [12, 44.2], [24, 43.4], [N, 42.4]], 0.08, i => (i === 0 ? 200_000 : 40_000))
    set(m5, 0, { open: 42.6, high: 43.0, low: 42.5, close: 42.9 })
    set(m5, 1, { high: 42.98, low: 42.85 })
    rows.push(mk('DEMOG', 40, flatDaily(d1, 70, 40, 2_000_000), m5, firsts(60_000, 70_000)))
  }
  // DEMOH — Gap down: −6.3% → sell 55.89, stop 56.51; the stop is hit on the 09:40 bar (Closed today)
  {
    const m5 = path(56.2, [[0, 56.0], [1, 55.85], [2, 56.5], [N, 56.3]], 0.05, i => (i === 0 ? 180_000 : 30_000))
    set(m5, 0, { open: 56.2, high: 56.5, low: 55.9, close: 56.0 })
    set(m5, 1, { high: 56.0, low: 55.8 })
    set(m5, 2, { high: 56.6 })
    rows.push(mk('DEMOH', 60, flatDaily(d1, 70, 60, 1_500_000), m5, firsts(60_000, 70_000)))
  }
  // DEMON — Gap: +6.4% but only 1.9× the opening volume (Near misses)
  {
    const m5 = path(26.6, [[0, 26.7], [N, 26.75]], 0.06, i => (i === 0 ? 95_000 : 20_000))
    set(m5, 0, { open: 26.6, high: 26.8, low: 26.5, close: 26.7 })
    rows.push(mk('DEMON', 25, flatDaily(d1, 70, 25, 900_000), m5, firsts(50_000, 45_000)))
  }
  // DEMOS — Spring: +10% by 10:30 on heavy volume, a long tight box under 88, the breakout fills at 13:00 (Act now).
  // Yesterday was already a big news day, so its Reversal is a near miss ("first news day").
  {
    const daily = [...flatDaily(d2, 69, 73.4, 1_500_000), { date: d1, open: 74, high: 81, low: 73.8, close: 80, volume: 6_000_000 }]
    const m5 = path(82, [[0, 82.6], [12, 88.0], [13, 87.6], [41, 87.6], [43, 88.4], [N, 88.6]], 0.1, i => (i < 12 ? 220_000 : i >= 42 ? 120_000 : 50_000))
    for (let i = 13; i <= 41; i++) set(m5, i, { open: 87.6, close: i % 4 === 0 ? 87.85 : 87.55, high: i % 7 === 0 ? 87.98 : 87.8, low: 87.3 })
    set(m5, 12, { high: 88.0 })
    rows.push(mk('DEMOS', 80, daily, m5))
  }
  // DEMOT — Spring short: −8.8% by 10:15, then a box above 45.60 that has not broken (Live: waiting)
  {
    const daily = [...flatDaily(d2, 69, 46, 2_400_000), { date: d1, open: 46.2, high: 50.4, low: 46, close: 50, volume: 10_000_000 }]
    const m5 = path(48.5, [[0, 48.2], [9, 45.7], [N, 45.8]], 0.05, i => (i < 9 ? 220_000 : 40_000))
    for (let i = 9; i <= N; i++) set(m5, i, { open: 45.8, close: i % 3 === 0 ? 45.7 : 45.85, low: i % 5 === 0 ? 45.6 : 45.66, high: 45.98 })
    set(m5, 8, { low: 45.6 })
    rows.push(mk('DEMOT', 50, daily, m5))
  }
  // DEMOR — Reversal: a staircase up 11.7%; the 13:00–13:30 candle makes no new high, so the order arms at 13:30 (Act now)
  {
    const m5 = path(30.2, [[0, 30.5], [41, 33.4], [42, 33.3], [47, 33.1], [N, 33.2]], 0.04, i => (i <= 41 ? 70_000 : 30_000))
    set(m5, 41, { high: 33.5 })
    for (let i = 42; i <= 47; i++) set(m5, i, { high: Math.min(m5[i].high, 33.4), low: Math.max(m5[i].low, 33.0) })
    for (let i = 48; i < m5.length; i++) set(m5, i, { high: Math.min(m5[i].high, 33.38) })
    rows.push(mk('DEMOR', 30, flatDaily(d1, 70, 30, 1_000_000), m5))
  }
  // DEMOW — SC Swing: +80% to the high two sessions ago on 6M shares, an inside bar yesterday; GTC buy STP LMT 5.31 (Before the open)
  {
    const daily = [...flatDaily(d3, 60, 4, 300_000, 0.02), { date: d2, open: 4.2, high: 7.2, low: 4.1, close: 4.9, volume: 6_000_000 },
      { date: d1, open: 4.9, high: 5.3, low: 4.6, close: 5.0, volume: 2_000_000 }]
    rows.push(mk('DEMOW', 5.0, daily, path(5.02, [[0, 5.05], [N, 5.1]], 0.05, () => 60_000)))
  }
  // DEMOL — Bollinger option 2: a large cap closing at its lower band; a buy limit 2% under the band (Before the open)
  {
    const closes = [200, 203, 198, 201, 204, 199, 202, 205, 200, 197, 203, 201, 199, 204, 202, 198, 200, 196, 194, 193]
    const daily = [...flatDaily(addSessions(day, -21), 40, 200, 6_000_000), ...fromCloses(d1, closes, 6_000_000, 1.5)]
    rows.push(mk('DEMOL', 193, daily, path(194, [[0, 194.5], [N, 195.2]], 0.3, () => 400_000)))
  }
  // DEMOB — Bollinger option 1 short: a large cap that opened above its upper band; no 30-minute candle broke the
  // trigger yet, so it moved to the newest candle (Act now: armed 13:30)
  {
    const closes = [148, 153, 147, 152, 149, 154, 146, 151, 150, 155, 147, 152, 149, 153, 148, 151, 150, 154, 152, 153]
    const daily = [...flatDaily(addSessions(day, -21), 40, 150, 5_000_000), ...fromCloses(d1, closes, 5_000_000, 1.2)]
    const m5 = path(158.2, [[0, 158.4], [5, 158.1], [N, 158.3]], 0.2, () => 300_000)
    for (let i = 0; i < m5.length; i++) set(m5, i, { low: Math.max(m5[i].low, i < 6 ? 157.6 : 157.9), high: Math.min(m5[i].high, 158.9) })
    set(m5, 4, { low: 157.6 })
    rows.push(mk('DEMOB', 153, daily, m5))
  }
  // DEMOD — Day After: +30% two sessions ago on 5× volume above $12; day 3: buy above the first 30-minute candle (At the open)
  {
    const daily = [...flatDaily(d3, 68, 20, 1_000_000), { date: d2, open: 22, high: 26.5, low: 21.8, close: 26, volume: 5_000_000 },
      { date: d1, open: 26, high: 27, low: 25.2, close: 26.4, volume: 2_500_000 }]
    const m5 = path(26.5, [[0, 26.7], [5, 26.8], [N, 26.9]], 0.08, () => 150_000)
    set(m5, 2, { high: 27.2 }); set(m5, 4, { low: 26.3 })
    for (let i = 6; i < m5.length; i++) set(m5, i, { high: Math.min(m5[i].high, 27.15) })
    rows.push(mk('DEMOD', 26.4, daily, m5))
  }
  // DEMOC — SCR: a small cap climbing all morning; a two-bar stall arms at 12:00, unfilled by 12:05 (Closed today)
  {
    const m5 = path(4.0, [[0, 4.03], [27, 5.08], [28, 5.04], [29, 5.02], [30, 4.98], [35, 4.5], [N, 4.3]], 0.02, () => 400_000)
    set(m5, 27, { high: 5.1 }); set(m5, 28, { high: 5.09 }); set(m5, 29, { high: 5.07 }); set(m5, 30, { high: 5.05 })
    rows.push(mk('DEMOC', 3.9, flatDaily(d1, 70, 3.9, 1_000_000), m5))
  }
  return rows
}

/** The demo day for `day` (any session; a closed day uses the next session), evaluated by the real engine. */
export function buildDemoDay(day: string, o: { settings?: PlanSettings; tradesToday?: number } = {}): DemoDay {
  const d = isSessionDay(day) ? day : nextSessionDay(day)
  const rows = demoRows(d)
  const asOf = rows[0].asOf as string
  const now = etInstant(d, asOf) + 2 * 60_000
  const result = evaluateSession({ day: d, now, rows, settings: o.settings ?? DEFAULT_PLAN_SETTINGS, tradesToday: o.tradesToday ?? 0 })
  return { fictional: true, day: d, now, asOf, rows, result }
}
