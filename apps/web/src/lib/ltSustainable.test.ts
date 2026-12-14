import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { gAboveSustainable, gSustBound, LT_SUST_TOL, sustainableGrowth, toSustain } from './ltSustainable'
import { toSeries } from './ltFacts'
import { computeMetrics } from './ltMetrics'
import { screenAll } from './ltRules'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import type { LtMetrics, Series, Vals } from './ltTypes'

const TODAY = '2026-12-14'

/** A series with the TTM values the sustainable growth reads; `equityStart` is balPrev.equity, `equityEnd` bal.equity. */
function series(t: Partial<Vals>, equityStart: number | null, equityEnd = 600): Series {
  const vals: Vals = { rev: 1000, gp: 400, op: 150, ni: 100, eps: 1, ocf: 150, capex: 50, buyback: 0, ...t }
  return {
    v: 1, cik: '0000000001', taxonomy: 'us-gaap', currency: 'USD',
    ttm: { ...vals, end: '2026-09-30', basis: 'ttm' }, ttmPrev: null, fy: [], q: null,
    bal: { end: '2026-09-30', cash: 100, sti: 0, debt: 200, assets: 2000, liab: 900, assetsCur: 500, liabCur: 300, inventory: 0, equity: equityEnd },
    balPrev: equityStart === null ? null : { end: '2025-09-30', assets: 1800, liab: 900, debt: 200, equity: equityStart },
    shares: null, src: {}, flags: [],
  }
}

describe('sustainableGrowth: (1 − payout) × ROE on start-of-period equity (Damodaran V-s8)', () => {
  it('1. ni 100, div 40, equity_start 500 → ROE 20%, payout 40%, gSust 12%', () => {
    const g = sustainableGrowth(series({ div: 40 }, 500))!
    expect(g.roe).toBeCloseTo(0.2, 9)
    expect(g.roeBasis).toBe('start')
    expect(g.payout).toBeCloseTo(0.4, 9)
    expect(g.gSust).toBeCloseTo(0.12, 9)
    expect(g.div).toBe('reported')
    expect(g.why).toBeNull()
  })
  it('1. flag: g 15% is above 12% + 2 points; g 13.9% is not', () => {
    const g = sustainableGrowth(series({ div: 40 }, 500))
    expect(LT_SUST_TOL).toBe(0.02)
    expect(gAboveSustainable(0.15, g)).toBe(true)
    expect(gAboveSustainable(0.139, g)).toBe(false)
    expect(gAboveSustainable(null, g)).toBeNull()
  })
  it('2. equity_start −50 → gSust null, no flag', () => {
    const g = sustainableGrowth(series({ div: 40 }, -50))!
    expect(g.gSust).toBeNull()
    expect(g.why).toBe('non_positive')
    expect(gAboveSustainable(0.5, g)).toBeNull()
  })
  it('3. ni −10 → gSust null', () => {
    const g = sustainableGrowth(series({ ni: -10, div: 40 }, 500))!
    expect(g.gSust).toBeNull()
    expect(g.why).toBe('non_positive')
  })
  it('4. div undefined (series before phase 1b) → null, "missing"; v3: div null in TTM and every year → "missing" with gSustMax = ROE', () => {
    const missing = sustainableGrowth(series({}, 500))!
    expect(missing.gSust).toBeNull()
    expect(missing.gSustMax).toBeNull()
    expect(missing.div).toBe('missing')
    expect(missing.why).toBe('missing_div')
    const none = sustainableGrowth(series({ div: null }, 500))!
    expect(none.div).toBe('missing')
    expect(none.why).toBe('no_div_tag')
    expect(none.gSust).toBeNull()
    expect(none.payout).toBeNull()
    expect(none.gSustMax).toBeCloseTo(0.2, 9)
  })
  it('5. buyback 80 on case 1 → gSustBB = (1 − 120/100) × 0.2 = −4%', () => {
    const g = sustainableGrowth(series({ div: 40, buyback: 80 }, 500))!
    expect(g.gSustBB).toBeCloseTo(-0.04, 9)
    expect(g.gSust).toBeCloseTo(0.12, 9)
  })
  it('payout above 1 → negative gSust, the flag follows', () => {
    const g = sustainableGrowth(series({ div: 150 }, 500))!
    expect(g.gSust).toBeCloseTo(-0.1, 9)
    expect(gAboveSustainable(0, g)).toBe(true)
  })
  it('no previous balance sheet → ROE on end-of-period equity, marked "end"', () => {
    const g = sustainableGrowth(series({ div: 40 }, null, 400))!
    expect(g.roeBasis).toBe('end')
    expect(g.roe).toBeCloseTo(0.25, 9)
  })
  it('no series or no TTM → null', () => {
    expect(sustainableGrowth(null)).toBeNull()
    expect(sustainableGrowth({ ...series({ div: 40 }, 500), ttm: null })).toBeNull()
  })
  it('toSustain keeps a stored value and rejects junk', () => {
    const g = sustainableGrowth(series({ div: 40, buyback: 80 }, 500))!
    expect(toSustain(JSON.parse(JSON.stringify(g)))).toEqual(g)
    expect(toSustain(null)).toBeUndefined()
    expect(toSustain({ v: 2 })).toBeUndefined()
    expect(toSustain({ ...g, roeBasis: 'x', div: 'x', why: 7 })).toEqual({ ...g, roeBasis: 'start', div: 'missing', why: null })
  })
})

/** FY rows for series(): newest first; only div, ni and buyback matter here. */
/** FY rows, newest first; year-end equity 500 unless given (spec v4: the fy0 basis reads fy[1].equity, else fy[0].equity). */
function fy(...rows: Partial<Series['fy'][number]>[]): Series['fy'] {
  return rows.map((r, i) => ({ rev: 1000, gp: 400, op: 150, ni: 100, eps: 1, ocf: 150, capex: 50, buyback: 0, equity: 500, ...r, start: `${2025 - i}-01-01`, end: `${2025 - i}-12-31` }))
}

describe('dividend source when the TTM line is null (spec §א, research decision); boundary; ni 0; missing equity', () => {
  it('fy0.div > 0 → basis "fy0": payout, ROE and buyback all from FY0', () => {
    const s = { ...series({ div: null, ni: 100 }, 500), fy: fy({ div: 30, ni: 80, buyback: 10 }, { div: 25 }) }
    const g = sustainableGrowth(s)!
    expect(g.div).toBe('reported')
    expect(g.divBasis).toBe('fy0')
    expect(g.payout).toBeCloseTo(30 / 80, 9)
    expect(g.roe).toBeCloseTo(80 / 500, 9) // FY0 net income, not TTM
    expect(g.gSust).toBeCloseTo((1 - 30 / 80) * 0.16, 9)
    expect(g.gSustBB).toBeCloseTo((1 - 40 / 80) * 0.16, 9)
  })
  it('fy0.div null and fy1.div > 0 → "missing", gSust null (FY−1 is not used)', () => {
    const s = { ...series({ div: null }, 500), fy: fy({ div: null }, { div: 50, ni: 200 }) }
    const g = sustainableGrowth(s)!
    expect(g.div).toBe('missing')
    expect(g.divBasis).toBeNull()
    expect(g.gSust).toBeNull()
    expect(g.why).toBe('missing_div')
  })
  it('fy0 reported 0, fy1 > 0 → payout 0 from FY0, marked "stopped"', () => {
    const s = { ...series({ div: null, ni: 100 }, 500), fy: fy({ div: 0, ni: 80 }, { div: 50 }) }
    const g = sustainableGrowth(s)!
    expect(g.div).toBe('stopped')
    expect(g.divBasis).toBe('fy0')
    expect(g.payout).toBe(0)
    expect(g.roe).toBeCloseTo(0.16, 9)
  })
  it('div null or 0 in FY0 and FY−1 but > 0 in an older year → payout 0, "stopped"', () => {
    const s = { ...series({ div: null }, 500), fy: fy({ div: null }, { div: 0 }, { div: null }, { div: 40 }) }
    const g = sustainableGrowth(s)!
    expect(g.div).toBe('stopped')
    expect(g.divBasis).toBeNull()
    expect(g.payout).toBe(0)
    expect(g.gSust).toBeCloseTo(0.2, 9) // TTM ROE
  })
  it('v3: dividend values exist and all are 0 (or below) → "reported_zero", payout 0 (TTM ROE)', () => {
    const s = { ...series({ div: null }, 500), fy: fy({ div: null }, { div: null }, { div: 0 }) }
    const g = sustainableGrowth(s)!
    expect(g.div).toBe('reported_zero')
    expect(g.divBasis).toBeNull()
    expect(g.payout).toBe(0)
    expect(g.gSust).toBeCloseTo(0.2, 9)
    const ttm0 = sustainableGrowth({ ...series({ div: 0 }, 500), fy: fy({ div: 0 }, { div: -3 }) })!
    expect(ttm0.div).toBe('reported_zero')
    expect(ttm0.divBasis).toBe('ttm')
    expect(ttm0.payout).toBe(0)
    const fy0 = sustainableGrowth({ ...series({ div: null, ni: 100 }, 500), fy: fy({ div: 0, ni: 80 }) })!
    expect(fy0.div).toBe('reported_zero')
    expect(fy0.divBasis).toBe('fy0')
  })
  it('v3 4ב: no dividend tag at all, ROE 20% → bound gSustMax = ROE: g 21% no flag, g 23% flag marked "max"', () => {
    const g = sustainableGrowth({ ...series({ div: null }, 500), fy: fy({ div: null }, { div: null }) })!
    expect(g.gSustMax).toBeCloseTo(0.2, 9)
    expect(gAboveSustainable(0.21, g)).toBe(false)
    expect(gAboveSustainable(0.23, g)).toBe(true)
    expect(gSustBound(g)).toEqual({ v: g.gSustMax, kind: 'max' })
    const known = sustainableGrowth(series({ div: 40 }, 500))!
    expect(known.gSustMax).toBeNull()
    expect(gSustBound(known)).toEqual({ v: known.gSust, kind: 'gSust' })
    expect(gSustBound(sustainableGrowth(series({ div: 40 }, -5)))).toBeNull()
  })
  it('v3 4ב: FY0 reported 0 after a paying FY−1 → payout 0 from FY0, "stopped"', () => {
    const g = sustainableGrowth({ ...series({ div: null }, 500), fy: fy({ div: 0, ni: 80 }, { div: 50 }) })!
    expect(g.div).toBe('stopped')
    expect(g.divBasis).toBe('fy0')
    expect(g.payout).toBe(0)
  })
  it('TTM dividend reported → divBasis "ttm"', () => {
    expect(sustainableGrowth(series({ div: 40 }, 500))!.divBasis).toBe('ttm')
  })
  it('exact boundary: g = gSust + 2 points is not above (strict >); a hair more is', () => {
    const g = sustainableGrowth(series({ div: 40 }, 500))!
    const edge = g.gSust! + LT_SUST_TOL
    expect(gAboveSustainable(edge, g)).toBe(false)
    expect(gAboveSustainable(edge + 1e-9, g)).toBe(true)
  })
  it('ni 0 → gSust null, why "non_positive", never ±Infinity', () => {
    const g = sustainableGrowth(series({ ni: 0, div: 40 }, 500))!
    expect(g.gSust).toBeNull()
    expect(g.gSustBB).toBeNull()
    expect(g.payout).toBeNull()
    expect(g.why).toBe('non_positive')
  })
  it('FY0 basis with FY0 ni 0 → gSust null, "non_positive", never ±Infinity', () => {
    const g = sustainableGrowth({ ...series({ div: null }, 500), fy: fy({ div: 30, ni: 0 }) })!
    expect(g.gSust).toBeNull()
    expect(g.payout).toBeNull()
    expect(g.why).toBe('non_positive')
  })
  it('no equity on either balance sheet → why "missing_equity", not "non_positive"', () => {
    const noBal = { ...series({ div: 40 }, null), bal: null }
    expect(sustainableGrowth(noBal)!.why).toBe('missing_equity')
    const pre1b = series({ div: 40 }, 500)
    const s = { ...pre1b, balPrev: { end: '2025-09-30', assets: 1800, liab: 900 }, bal: { ...pre1b.bal!, equity: null } }
    expect(sustainableGrowth(s)!.why).toBe('missing_equity')
    expect(sustainableGrowth(series({ div: 40 }, 0))!.why).toBe('non_positive')
  })
  it('GOOGL fixture: TTM dividend line missing after Q1 2026, FY0 paid $10.05B → basis "fy0", payout > 0', () => {
    const facts = JSON.parse(readFileSync(new URL('./__fixtures__/lt/googl_facts.json', import.meta.url), 'utf8'))
    const s = toSeries(facts, TODAY)!
    expect(s.ttm!.div).toBeNull()
    expect(s.fy[0].div).toBe(10_049_000_000)
    const g = sustainableGrowth(s)!
    expect(g.div).toBe('reported')
    expect(g.divBasis).toBe('fy0')
    expect(g.payout).toBeCloseTo(10_049_000_000 / s.fy[0].ni!, 9)
    // spec v4: equity at the end of FY−1 (2024-12-31), not balPrev (2025-09-30)
    expect(s.fy[1].end).toBe('2024-12-31')
    expect(s.fy[1].equity).toBeGreaterThan(0)
    expect(s.balPrev!.end).toBe('2025-09-30')
    expect(g.roe).toBeCloseTo(s.fy[0].ni! / s.fy[1].equity!, 9)
    expect(g.roeBasis).toBe('start')
    expect(g.fyEnd).toBe(s.fy[0].end)
    expect(g.payout!).toBeGreaterThan(0)
    expect(g.gSust!).toBeLessThan(g.roe!)
  })
  it('toSustain keeps divBasis, "stopped" and missing_equity; an old row without divBasis → null', () => {
    const g = sustainableGrowth({ ...series({ div: null }, 500), fy: fy({ div: 30 }) })!
    expect(toSustain(JSON.parse(JSON.stringify(g)))).toEqual(g)
    expect(toSustain({ ...g, why: 'missing_equity' })!.why).toBe('missing_equity')
    expect(toSustain({ ...g, div: 'stopped' })!.div).toBe('stopped')
    expect(toSustain({ ...g, div: 'reported_zero' })!.div).toBe('reported_zero')
    expect(toSustain({ ...g, why: 'no_div_tag', gSustMax: 0.2 })).toMatchObject({ why: 'no_div_tag', gSustMax: 0.2 })
    expect(toSustain({ ...g, gSustMax: 'x' })!.gSustMax).toBeNull()
    const { divBasis: _drop, ...old } = g
    expect(toSustain(old)!.divBasis).toBeNull()
  })
})

describe('spec v4: the fy0 basis reads equity at the end of FY−1, else FY0; fyEnd; qa notes', () => {
  const base = (f: Series['fy']) => ({ ...series({ div: null, ni: 999 }, 480), fy: f })
  it('ni 100, fy[1].equity 400, fy[0].equity 500, balPrev 480 → ROE 25% (start); fy[1].equity missing → 20% ("end of FY0")', () => {
    const g = sustainableGrowth(base(fy({ div: 30, ni: 100, equity: 500 }, { equity: 400 })))!
    expect(g.divBasis).toBe('fy0')
    expect(g.roe).toBeCloseTo(0.25, 9)
    expect(g.roeBasis).toBe('start')
    const fb = sustainableGrowth(base(fy({ div: 30, ni: 100, equity: 500 }, { equity: null })))!
    expect(fb.roe).toBeCloseTo(0.2, 9)
    expect(fb.roeBasis).toBe('end')
    const onlyFy0 = sustainableGrowth(base(fy({ div: 30, ni: 100, equity: 500 })))!
    expect(onlyFy0.roe).toBeCloseTo(0.2, 9)
    expect(onlyFy0.roeBasis).toBe('end')
  })
  it('fy0 basis without FY equity → null "missing_equity"; balPrev and bal are not used', () => {
    const g = sustainableGrowth(base(fy({ div: 30, ni: 100, equity: null }, { equity: null })))!
    expect(g.gSust).toBeNull()
    expect(g.why).toBe('missing_equity')
    const old = sustainableGrowth(base(fy({ div: 30, ni: 100, equity: undefined })))! // series stored before v4
    expect(old.why).toBe('missing_equity')
  })
  it('the ttm basis is unchanged: balPrev.equity, else bal.equity', () => {
    const g = sustainableGrowth({ ...series({ div: 40 }, 500), fy: fy({ equity: 1 }, { equity: 1 }) })!
    expect(g.roe).toBeCloseTo(0.2, 9)
    expect(g.roeBasis).toBe('start')
  })
  it('fyEnd: FY0 end with divBasis fy0 or div stopped, else null', () => {
    expect(sustainableGrowth(base(fy({ div: 30 })))!.fyEnd).toBe('2025-12-31')
    const stoppedOld = sustainableGrowth(base(fy({ div: null }, { div: 0 }, { div: 40 })))!
    expect(stoppedOld.div).toBe('stopped')
    expect(stoppedOld.divBasis).toBeNull()
    expect(stoppedOld.fyEnd).toBe('2025-12-31')
    expect(sustainableGrowth({ ...series({ div: 40 }, 500), fy: fy({ div: 30 }) })!.fyEnd).toBeNull()
    expect(sustainableGrowth(base(fy({ div: null }, { div: null })))!.fyEnd).toBeNull()
  })
  it('toSustain reads fyEnd as a YYYY-MM-DD date; a row without it (or junk) → null', () => {
    const g = sustainableGrowth(base(fy({ div: 30 })))!
    expect(toSustain(JSON.parse(JSON.stringify(g)))).toEqual(g)
    const { fyEnd: _f, ...old } = g
    expect(toSustain(old)!.fyEnd).toBeNull()
    expect(toSustain({ ...g, fyEnd: 'yesterday' })!.fyEnd).toBeNull()
  })
  it('qa: a negative TTM dividend after paying years counts as 0, never a negative payout (v6: "stopped")', () => {
    const g = sustainableGrowth({ ...series({ div: -5 }, 500), fy: fy({ div: 30 }) })!
    expect(g.div).toBe('stopped')
    expect(g.payout).toBe(0)
    expect(g.gSust).toBeCloseTo(0.2, 9)
  })
})

describe('spec v6 (4ג): TTM dividend reported 0 after a paying year → "stopped"; reported_zero only when every value is 0', () => {
  it('ttm.div 0, fy[1].div 5B → "stopped", payout 0, basis ttm, fyEnd null ("stopped (reported 0)", no year)', () => {
    const g = sustainableGrowth({ ...series({ div: 0 }, 500), fy: fy({ div: 0 }, { div: 5e9 }) })!
    expect(g.div).toBe('stopped')
    expect(g.divBasis).toBe('ttm')
    expect(g.payout).toBe(0)
    expect(g.gSust).toBeCloseTo(0.2, 9)
    expect(g.fyEnd).toBeNull()
  })
  it('a paying year as old as FY−5 counts', () => {
    const g = sustainableGrowth({ ...series({ div: 0 }, 500), fy: fy({ div: 0 }, { div: 0 }, { div: 0 }, { div: 0 }, { div: 0 }, { div: 7 }) })!
    expect(g.div).toBe('stopped')
  })
  it('ttm.div 0 and every year 0 → "reported_zero"', () => {
    const g = sustainableGrowth({ ...series({ div: 0 }, 500), fy: fy({ div: 0 }, { div: 0 }, { div: null }) })!
    expect(g.div).toBe('reported_zero')
    expect(g.payout).toBe(0)
    expect(g.fyEnd).toBeNull()
  })
  it('ttm.div > 0 is still "reported"; fyEnd stays FY0 for the stopped cases on the FY0 / no basis', () => {
    expect(sustainableGrowth({ ...series({ div: 40 }, 500), fy: fy({ div: 0 }) })!.div).toBe('reported')
    expect(sustainableGrowth({ ...series({ div: null }, 500), fy: fy({ div: 0 }, { div: 50 }) })!.fyEnd).toBe('2025-12-31')
  })
})

describe('computeMetrics carries gs; the rules read nothing of it', () => {
  it('KO fixture: gs from SEC facts (dividends reported, ROE on start equity)', () => {
    const raw = JSON.parse(readFileSync(new URL('./__fixtures__/lt/ko_facts.json', import.meta.url), 'utf8'))
    const m = computeMetrics({ s: 'KO', name: 'KO', series: toSeries(raw, TODAY), price: 70, day: TODAY, sector: 'Consumer Staples', sectorSrc: 'gics' })
    expect(m.gs?.div).toBe('reported')
    expect(m.gs?.roeBasis).toBe('start')
    expect(m.gs?.payout).toBeGreaterThan(0.5)
    expect(m.gs?.gSust).not.toBeNull()
  })
  it('snapshot: RuleResult[] identical with and without gs (SEC fixtures and the demo)', () => {
    const metrics: LtMetrics[] = Object.values(demoMetrics(TODAY))
    for (const [t, sector] of [['ko', 'Consumer Staples'], ['wmt', 'Consumer Staples'], ['googl', 'Communication Services'], ['nvda', 'Information Technology'], ['intc', 'Information Technology'], ['jpm', 'Financials'], ['aapl', 'Information Technology']] as const) {
      const raw = JSON.parse(readFileSync(new URL(`./__fixtures__/lt/${t}_facts.json`, import.meta.url), 'utf8'))
      metrics.push(computeMetrics({ s: t.toUpperCase(), name: t, series: toSeries(raw, TODAY), price: 100, day: TODAY, sector, sectorSrc: 'gics' }))
    }
    const strip = (m: LtMetrics): LtMetrics => { const { gs: _gs, ...r } = m; return r as LtMetrics }
    const run = (ms: LtMetrics[]) => screenAll(ms, LT_CRITERIA_V2, demoInputs(TODAY), { today: TODAY, sessionAge: () => 0 })
    const withGs = run(metrics)
    expect(metrics.filter(m => m.gs?.gSust != null).length).toBeGreaterThan(3)
    expect(withGs.map(r => r.rules)).toEqual(run(metrics.map(strip)).map(r => r.rules))
  })
})
