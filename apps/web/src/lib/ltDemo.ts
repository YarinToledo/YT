/** Long-term planner demo data: eight fictional companies with fictional prices, estimates and screen results.
 * No network and no AI. The symbols have six letters, which no US exchange lists, so they cannot be mistaken for real
 * tickers; the core ETF closes are fictional too. Every screen that shows this data says "Fictional example data".
 * Pure: `today` is passed in; nothing reads the clock or storage. */
import type { LtInputs, LtMetrics, RuleResult, RuleStatus, ScreenRow } from './ltTypes'
import type { Closes } from './ltTrack'
import type { Trade } from './types'
import { prevSessionDay } from './marketClock'

export const DEMO_SYMBOLS = ['ORBITL', 'CEDARH', 'NORTHW', 'HARBRL', 'MERIDP', 'SOLACE', 'PINNAC', 'TIDALC'] as const
/** Fictional closes of the core ETFs on the last demo session. */
export const DEMO_ETF_PRICES: Readonly<Record<string, number>> = Object.freeze({ QQQ: 512.4, SPY: 603.2, IWM: 236.1, SMH: 268.5 })

interface Co {
  s: string; name: string; sector: string; fin?: boolean; price: number; eps: number; cap: number; rev: number
  gm: number | null; om: number; ocfNi: number | null; revY: number; epsY: number | null; debtCap: number | null; cur: number | null; quick: number | null
  drift: number; vol: number
}

// Fictional companies. ni = eps × shares, shares = cap ÷ price.
const COS: Co[] = [
  { s: 'ORBITL', name: 'Orbital Systems', sector: 'Information Technology', price: 120, eps: 4, cap: 48e9, rev: 9.2e9, gm: 0.62, om: 0.28, ocfNi: 1.25, revY: 0.22, epsY: 0.3, debtCap: 0.03, cur: 2.1, quick: 1.8, drift: 0.0009, vol: 0.019 },
  { s: 'CEDARH', name: 'Cedar Health', sector: 'Health Care', price: 64, eps: 2.9, cap: 22e9, rev: 14e9, gm: 0.41, om: 0.12, ocfNi: 1.1, revY: 0.07, epsY: 0.05, debtCap: 0.18, cur: 1.4, quick: 1, drift: 0.0002, vol: 0.013 },
  { s: 'NORTHW', name: 'Northwind Software', sector: 'Information Technology', price: 42, eps: 1.2, cap: 6.5e9, rev: 1.3e9, gm: 0.78, om: 0.2, ocfNi: 1.6, revY: 0.31, epsY: 0.4, debtCap: 0, cur: 2.6, quick: 2.6, drift: 0.0011, vol: 0.026 },
  { s: 'HARBRL', name: 'Harbor Logistics', sector: 'Industrials', price: 18, eps: 1.1, cap: 0.85e9, rev: 2.1e9, gm: 0.19, om: 0.05, ocfNi: 1.4, revY: 0.12, epsY: 0.2, debtCap: 0.22, cur: 1.3, quick: 1.1, drift: 0.0006, vol: 0.022 },
  { s: 'MERIDP', name: 'Meridian Payments', sector: 'Financials', fin: true, price: 210, eps: 7.5, cap: 31e9, rev: 6.8e9, gm: null, om: 0.3, ocfNi: 1.05, revY: 0.1, epsY: 0.08, debtCap: null, cur: null, quick: null, drift: 0.0004, vol: 0.014 },
  { s: 'SOLACE', name: 'Solace Energy', sector: 'Energy', price: 55, eps: -0.8, cap: 12e9, rev: 8e9, gm: 0.22, om: -0.01, ocfNi: null, revY: -0.05, epsY: null, debtCap: 0.35, cur: 0.9, quick: 0.7, drift: -0.0001, vol: 0.021 },
  { s: 'PINNAC', name: 'Pinnacle Foods', sector: 'Consumer Staples', price: 38, eps: 2.1, cap: 9e9, rev: 11e9, gm: 0.33, om: 0.08, ocfNi: 1.3, revY: 0.04, epsY: 0.06, debtCap: 0.25, cur: 1.1, quick: 0.6, drift: 0.0003, vol: 0.011 },
  { s: 'TIDALC', name: 'Tidal Chips', sector: 'Information Technology', price: 310, eps: 6.2, cap: 140e9, rev: 21e9, gm: 0.58, om: 0.3, ocfNi: 1.2, revY: 0.35, epsY: 0.45, debtCap: 0.02, cur: 3, quick: 2.4, drift: 0.0012, vol: 0.027 },
]
const ETF_DRIFT: Record<string, [number, number]> = { QQQ: [0.0007, 0.012], SPY: [0.0005, 0.009], IWM: [0.0003, 0.014], SMH: [0.0009, 0.019] }

/** The demo's last session: the last one before the ET day `today`. Its close has passed whatever the time, so the demo
 * never shows a close (or a collection time) that does not exist yet; A: after today's close the demo stays one
 * session behind, as the real lt_prices do until the evening job has run. */
export const demoDay = (today: string) => prevSessionDay(today)

const r2 = (x: number) => Math.round(x * 100) / 100

/** Metrics of the eight fictional companies, priced on the last session on or before `today`. */
export function demoMetrics(today: string): Record<string, LtMetrics> {
  const day = demoDay(today)
  const out: Record<string, LtMetrics> = {}
  for (const c of COS) {
    const shares = c.cap / c.price, ni = c.eps * shares
    out[c.s] = {
      v: 1, s: c.s, name: c.name, sector: c.sector, sectorSrc: 'gics', fin: !!c.fin, cur: 'USD',
      price: c.price, day, cap: c.cap, rev: c.rev, ni, eps: c.eps, ocf: c.ocfNi == null ? null : c.ocfNi * ni, fcf: c.ocfNi == null ? null : c.ocfNi * ni * 0.8,
      gm: c.gm, om: c.om, nm: ni / c.rev, ocfm: c.ocfNi == null ? null : c.ocfNi * ni / c.rev,
      revY: c.revY, revQ: c.revY, epsY: c.epsY, fcfY: c.epsY,
      pe: c.eps > 0 ? c.price / c.eps : null, ps: c.cap / c.rev,
      cashDebt: c.debtCap == null || c.debtCap === 0 ? null : r2(0.15 / c.debtCap), debtCap: c.debtCap, curRatio: c.cur, quick: c.quick,
      ocfNi: c.ocfNi, roe: ni > 0 ? 0.18 : -0.03, roa: ni > 0 ? 0.08 : -0.01, gmTrend: c.gm == null ? null : 0.01, liabChg: 0, buyback: null,
      profYears: ni > 0 ? 4 : 1, basis: 'ttm', end: '2026-09-30', filed: '2026-10-30', flags: [],
    }
  }
  return out
}

const est = (label: string, periodEnd: string, avg: number, analysts: number): NonNullable<LtInputs['fy1']> =>
  ({ label, periodEnd, low: r2(avg * 0.92), avg, high: r2(avg * 1.08), analysts, basis: 'adjusted' })

/** Calculator inputs for seven of the companies (Solace has negative EPS, so the calculator does not apply). */
export function demoInputs(today: string): Record<string, LtInputs> {
  const asOf = demoDay(today), y = Number(asOf.slice(0, 4))
  const fy1 = `${y + 1}-12-31`, fy2 = `${y + 2}-12-31`
  const mk = (ltgPct: number, waccPct: number, e1: number, e2: number, n: number): LtInputs =>
    ({ asOf, ltgPct, waccPct, fy1: est('FY1', fy1, e1, n), fy2: est('FY2', fy2, e2, Math.max(1, n - 3)), urls: {} })
  return {
    ORBITL: mk(22, 9.5, 4.9, 5.8, 22),
    CEDARH: mk(12, 8, 3.2, 3.5, 14),
    NORTHW: mk(28, 10.5, 1.55, 1.95, 9),
    HARBRL: mk(22, 9, 1.25, 1.45, 6),
    MERIDP: mk(14, 9.8, 8.4, 9.3, 18),
    PINNAC: mk(15.5, 7.5, 2.25, 2.4, 11),
    TIDALC: mk(30, 11, 8.1, 10.2, 35),
  }
}

type DemoRow = [s: string, status: ScreenRow['status'], score: number, valFactor: number, prof: string, growth: string, val: string, peMed: number, psMed: number]
const ROWS: DemoRow[] = [
  ['ORBITL', 'pass', 7.6, 0.58, 'A', 'A-', 'B', 33.5, 6.1],
  ['TIDALC', 'pass', 7.4, 0.41, 'A', 'A+', 'C', 33.5, 6.1],
  ['NORTHW', 'pass', 6.9, 0.52, 'A-', 'A+', 'B-', 33.5, 6.1],
  ['HARBRL', 'pass', 6.1, 0.77, 'C+', 'B+', 'A-', 21.2, 1.3],
  ['PINNAC', 'near', 5.2, 0.66, 'B-', 'C+', 'B+', 19.4, 1.1],
  ['SOLACE', 'data', 2.1, 0.3, 'D', 'D-', 'C-', 14.8, 1.4],
  ['CEDARH', 'fail', 4.4, 0.55, 'B', 'C', 'B', 24.9, 2.2],
  ['MERIDP', 'fail', 4.8, 0.36, 'A-', 'B-', 'C+', 19.6, 3.9],
]

/** Fictional screen results (what ltRules will return once the data pipeline runs). */
export function demoScreen(today: string): ScreenRow[] {
  const m = demoMetrics(today)
  return ROWS.map(([s, status, score, valFactor, prof, growth, val, peMed, psMed]) => {
    const x = m[s]
    const valueSt: RuleStatus = status === 'pass' ? 'pass' : status === 'data' ? 'unknown' : 'fail'
    const rules: RuleResult[] = [
      { id: 'cap', mode: 'gate', st: x.cap != null && x.cap >= 3e8 ? 'pass' : 'fail', v: { cap: x.cap } },
      { id: 'profit', mode: 'score', st: (x.ni ?? 0) > 0 ? 'pass' : 'fail', v: { ni: x.ni, eps: x.eps } },
      { id: 'value', mode: 'gate', st: valueSt, v: {} },
      { id: 'analysts', mode: 'gate', st: status === 'data' ? 'unknown' : 'pass', v: {} },
      {
        id: 'val', mode: 'info', st: 'pass', v: { grade: val },
        items: [
          { k: 'pe', val: x.pe, med: peMed, medSrc: 'sector', pct: null, n: 12, better: x.pe == null ? null : x.pe < peMed },
          { k: 'ps', val: x.ps, med: psMed, medSrc: 'sector', pct: null, n: 12, better: x.ps == null ? null : x.ps < psMed },
        ],
      },
      { id: 'debt', mode: 'score', st: x.fin ? 'na' : (x.debtCap ?? 1) <= 0.04 ? 'pass' : 'fail', v: { debtCap: x.debtCap } },
      { id: 'ocfNi', mode: 'score', st: x.ocfNi == null ? 'na' : x.ocfNi >= 0.9 ? 'pass' : 'fail', v: { ocfNi: x.ocfNi } },
      { id: 'current', mode: 'score', st: x.curRatio == null ? 'na' : x.curRatio >= 1 ? 'pass' : 'fail', v: { curRatio: x.curRatio } },
    ]
    return { s, status, score, valFactor, grades: { prof, growth, val }, rules, flags: [] }
  })
}

/** Small deterministic generator (mulberry32) seeded by the symbol, so the demo looks the same on every load. */
function rng(seed: string) {
  let a = 0
  for (const ch of seed) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) + 0x9e3779b9) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** `n` session days ending on the last session on or before `today`, oldest first. */
export function demoDays(today: string, n = 300): string[] {
  const days = [demoDay(today)]
  while (days.length < n) days.push(prevSessionDay(days[days.length - 1]))
  return days.reverse()
}

/** Fictional daily closes (random walk back from the demo price) for the demo companies and the core ETFs. */
export function demoCloses(today: string, n = 300): Closes {
  const days = demoDays(today, n)
  const out: Closes = {}
  const walk = (s: string, end: number, drift: number, vol: number) => {
    const rand = rng(s), px = new Array<number>(days.length)
    px[days.length - 1] = end
    for (let i = days.length - 1; i > 0; i--) {
      const z = Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())
      px[i - 1] = Math.max(0.5, px[i] / (1 + drift + vol * z))
    }
    out[s] = Object.fromEntries(days.map((d, i) => [d, r2(px[i])]))
  }
  for (const c of COS) walk(c.s, c.price, c.drift, c.vol)
  for (const [s, p] of Object.entries(DEMO_ETF_PRICES)) walk(s, p, ETF_DRIFT[s][0], ETF_DRIFT[s][1])
  return out
}

/** Fictional long-term lots, bought (and one sold) at the demo closes, so the Plan and Tracking tabs have holdings. */
export function demoTrades(today: string): Trade[] {
  const days = demoDays(today), closes = demoCloses(today)
  const at = (back: number) => days[days.length - 1 - back]
  const ts = (day: string) => `${day}T16:00:00.000Z`   // 11:00 or 12:00 New York: inside the session
  const lot = (s: string, name: string, qty: number, openBack: number, closeBack: number | null): Trade => {
    const open = at(openBack), close = closeBack == null ? null : at(closeBack)
    return {
      id: `lt-demo-${s.toLowerCase()}`, symbol: s, company: name, investment_horizon: 'LONG_TERM', direction: 'LONG',
      status: close ? 'CLOSED' : 'OPEN', entry_price: closes[s][open], stop_loss: 0, take_profit: null, quantity: qty,
      exit_price: close ? closes[s][close] : null, fees: 0, opened_at: ts(open), closed_at: close ? ts(close) : null,
      setup: null, notes: null, created_at: ts(open),
    }
  }
  return [
    lot('QQQ', 'Nasdaq-100 index ETF', 0.25, 220, null),
    lot('ORBITL', 'Orbital Systems', 2, 200, null),
    lot('HARBRL', 'Harbor Logistics', 8, 180, 60),
    lot('CEDARH', 'Cedar Health', 3, 150, null),
  ]
}

/** Job times for the freshness bar: the demo data counts as collected after the last demo session's close. */
export function demoJobs(today: string): { job: string; ranAt: string; ok: boolean; detail: Record<string, unknown> }[] {
  const ranAt = `${demoDay(today)}T22:30:00.000Z`
  return ['universe', 'facts', 'metrics', 'prices'].map(job => ({ job, ranAt, ok: true, detail: { demo: true } }))
}
