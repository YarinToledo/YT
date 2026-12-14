import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { LIFECYCLE_HE } from './lifecycle-he'
import { LC_INFL, LC_STARTUP_REV, LC_TAX, LC_VT5_DROP, LC_VT5_SLOPE } from './ltLifeCycle'
import { fiscalYearOf, LIFECYCLE_KEYS, pctOf, roicTaxPct, stageLabel, startupBar, trapNotes, validityOf, vt5Note } from './ltValidity'
import type { LtLifeCycle, LtStage } from './ltTypes'

const lc = (stage: LtStage, more: Partial<LtLifeCycle> = {}): LtLifeCycle => ({
  v: 1, stage, why: null, near: null, provisional: false, gBasis: '3y', g3: 0.1, g1: 0.1, gUse: 0.1, om: 0.2, omTrend: 0,
  capexInt: 0.05, roic: 0.15, fcfNi: 1, revM: 1e9, end: '2026-09-30', fyEnd: '2025-12-31',
  vt: { vt1: false, vt2: null, vt3: null, vt4: false, vt5: false, vt6: null }, ...more,
})
const STAGES: LtStage[] = ['start-up', 'young growth', 'high growth', 'mature growth', 'mature stable', 'decline']
const marks = (id: string) => STAGES.map(s => validityOf(id, lc(s))?.mark)

describe('validityOf (spec §5)', () => {
  it('follows the table row by row', () => {
    const o = 'ok', p = 'partial', n = 'no'
    expect({
      value: marks('value'), profit: marks('profit'), sector: marks('sector'), netMargin: marks('netMargin'), ltg: marks('ltg'),
      peg: marks('peg'), fwd: marks('fwd'), gaapGap: marks('gaapGap'), debt: marks('debt'), ocfNi: marks('ocfNi'),
      current: marks('current'), quick: marks('quick'), trend: marks('trend'),
    }).toEqual({
      value: [n, n, p, o, o, p], profit: [n, n, p, o, o, o], sector: [p, p, o, o, o, o], netMargin: [n, n, p, o, o, p],
      ltg: [p, p, o, o, o, p], peg: [n, n, o, o, p, n], fwd: [n, p, o, o, o, p], gaapGap: [p, p, o, o, o, o],
      debt: [o, o, o, p, p, o], ocfNi: [n, p, p, o, o, p], current: [o, o, o, o, o, o], quick: [o, o, o, o, o, o],
      trend: [n, p, o, o, o, p],
    })
  })
  it('every ~ and ✗ carries a reason; a plain ✓ carries none', () => {
    for (const id of ['value', 'profit', 'sector', 'netMargin', 'ltg', 'peg', 'fwd', 'gaapGap', 'debt', 'ocfNi', 'current', 'quick', 'trend']) {
      for (const s of STAGES) {
        const v = validityOf(id, lc(s))!
        if (v.mark !== 'ok') expect([id, s, v.note]).not.toContain(null)
        else if (!(id === 'debt' && s === 'decline')) expect([id, s, v.note]).toEqual([id, s, null])
      }
    }
  })
  it('S9 in decline is ✓ but stressed: decline and debt are a double risk', () => {
    expect(validityOf('debt', lc('decline'))).toEqual({ mark: 'ok', note: 'Decline and debt together are a double risk.', stress: true })
  })
  it('shows nothing without a stage: no lc, financials, unknown, or a rule outside the table', () => {
    expect(validityOf('value', undefined)).toBeNull()
    expect(validityOf('value', lc('n/a'))).toBeNull()
    expect(validityOf('value', lc('unknown'))).toBeNull()
    expect(validityOf('fwdPath', lc('mature growth'))).toBeNull()
  })
})

describe('stageLabel', () => {
  it('marks a one-year basis as provisional and a near threshold with both stages', () => {
    const l = stageLabel(lc('mature stable', { provisional: true, gBasis: '1y', near: 'mature growth' }))
    expect([l.stage, l.near, l.notes.map(n => n.key)]).toEqual(['Mature stable', 'Mature growth', ['one year only, provisional']])
  })
  it('decline on 3 years, possibly cyclical', () => {
    expect(stageLabel(lc('decline'), { cyclical: true }).notes.map(n => n.key)).toEqual(['3 years; Damodaran checks 5–10', 'may be cyclical, not structural'])
  })
  it('a start-up read in another currency says the bar assumes dollars (qa: revM is in the filing currency)', () => {
    expect(stageLabel(lc('start-up'), { cur: 'JPY' }).notes).toEqual([{ key: 'revenue is in {cur}, but the {bar} start-up bar assumes dollars', vars: { cur: 'JPY', bar: startupBar() } }])
    expect(startupBar()).toBe(`$${LC_STARTUP_REV / 1e6}M`)
    expect(stageLabel(lc('start-up'), { cur: 'USD' }).notes).toEqual([])
    expect(stageLabel(lc('mature stable'), { cur: 'JPY' }).notes).toEqual([])
  })
  it('names the reason for unknown', () => {
    expect(stageLabel(lc('unknown', { why: 'loss_no_growth' })).notes.map(n => n.key)).toEqual(['Operating loss without growth'])
  })
})

describe('trapNotes (spec §4)', () => {
  const trap = lc('mature stable', { vt: { vt1: 'check', vt2: null, vt3: null, vt4: true, vt5: true, vt6: null } })
  it('the combined warning comes first and needs G2 to pass', () => {
    expect(trapNotes(trap, true).map(n => n.level)).toEqual(['warn', 'check', 'check', 'check'])
    expect(trapNotes(trap, false)).toHaveLength(3)
    expect(trapNotes(trap, true)[0].key).toMatch(/possibly a value trap/)
  })
  it('VT1 over 3 years is a warning, not a check; nothing without signs', () => {
    expect(trapNotes(lc('mature growth', { vt: { vt1: 'warn', vt2: null, vt3: null, vt4: false, vt5: false, vt6: null } }), true)).toEqual([{ key: 'Buybacks above profit or free cash flow, over the last 12 months and over 3 years.', level: 'warn' }])
    expect(trapNotes(lc('mature growth'), true)).toEqual([])
    expect(trapNotes(undefined, true)).toEqual([])
  })
})

it('every life-cycle key has Hebrew', () => {
  expect(LIFECYCLE_KEYS.filter(k => translate('he', k) === k)).toEqual([])
})

describe('numbers in the texts come from the constants', () => {
  it('inflation, the VT5 drop and the ROIC tax', () => {
    const trap = { v: 1 as const, stage: 'mature stable' as const, why: null, near: null, provisional: false, gBasis: '3y' as const, vt5Basis: 'drop' as const, g3: 0, g1: 0, gUse: 0, om: 0.1, omTrend: 0,
      capexInt: null, roic: null, fcfNi: null, revM: null, end: null, fyEnd: null, vt: { vt1: false as const, vt2: null, vt3: null, vt4: true, vt5: true, vt6: null } }
    const notes = trapNotes(trap, false)
    expect(notes.map(n => n.vars)).toEqual([{ p: pctOf(LC_INFL) }, { n: pctOf(LC_VT5_DROP) }])
    expect(roicTaxPct()).toBe(pctOf(LC_TAX))
    expect([pctOf(0.03), pctOf(0.21), pctOf(0.025)]).toEqual([3, 21, 2.5])
  })
})

describe('phase 1b signs (VT2, VT3, VT6) and the six-year VT5', () => {
  const base = { v: 1 as const, stage: 'mature stable' as const, why: null, near: null, provisional: false, g3: 0.05, g1: 0.05, gUse: 0.05, om: 0.1, omTrend: 0,
    capexInt: null, roic: null, fcfNi: null, revM: null, end: null, fyEnd: null }
  const vt = (o: Partial<LtLifeCycle['vt']>): LtLifeCycle['vt'] => ({ vt1: false, vt2: false, vt3: false, vt4: false, vt5: false, vt6: false, ...o })
  it('VT3 warn over 3 years, check over 12 months; VT2 and VT6 checks', () => {
    const n = trapNotes({ ...base, gBasis: '3y', vt: vt({ vt3: 'warn', vt2: true, vt6: true }) }, false)
    expect(n.map(x => [x.level, x.key.slice(0, 20)])).toEqual([['warn', 'Dividends above prof'], ['check', 'Buybacks while debt '], ['check', 'Buybacks while the d']])
    expect(trapNotes({ ...base, gBasis: '3y', vt: vt({ vt3: 'check' }) }, false)[0].level).toBe('check')
  })
  it('null signs (data missing) show nothing', () => {
    expect(trapNotes({ ...base, gBasis: '3y', vt: vt({ vt2: null, vt3: null, vt6: null }) }, false)).toEqual([])
  })
  it('VT5 follows vt5Basis, not gBasis (lc stored with a five-year growth basis but a drop)', () => {
    const n = trapNotes({ ...base, gBasis: '5y', vt5Basis: 'drop', vt5Years: 3, vt5FromEnd: '2023-09-30', vt: vt({ vt5: true }) }, false)[0]
    expect(n).toMatchObject({ key: expect.stringMatching(/below FY\{y\}/), vars: { n: pctOf(LC_VT5_DROP), y: '2023', k: 3 } })
  })
})

describe('vt5Note', () => {
  const base = { v: 1 as const, stage: 'decline' as const, why: null, near: null, provisional: false, gBasis: '3y' as const, g3: -0.02, g1: -0.02, gUse: -0.02, om: 0.05, omTrend: -0.04,
    capexInt: null, roic: null, fcfNi: null, revM: null, end: null, fyEnd: null, vt: { vt1: false as const, vt2: null, vt3: null, vt4: true, vt5: true, vt6: null } }
  it('INTC: slope over 5 years from FY2020', () => {
    expect(vt5Note({ ...base, vt5Basis: 'slope', vt5Years: 5, vt5FromEnd: '2020-12-26' })).toEqual({
      key: `The operating margin trends down by {n} ${pctOf(LC_VT5_SLOPE) === 1 ? 'point' : 'points'} a year or more since FY{y} ({k} years back).`, level: 'check', vars: { n: pctOf(LC_VT5_SLOPE), y: '2020', k: 5 },
    })
  })
  it('AAPL: drop against FY2023, 3 years back', () => {
    expect(vt5Note({ ...base, vt5Basis: 'drop', vt5Years: 3, vt5FromEnd: '2023-09-30' })).toEqual({
      key: 'The newest fiscal-year operating margin is {n} points or more below FY{y} ({k} years back).', level: 'check', vars: { n: pctOf(LC_VT5_DROP), y: '2023', k: 3 },
    })
  })
  it('years without a date, a basis without either, and an old lc without the fields', () => {
    expect(vt5Note({ ...base, vt5Basis: 'drop', vt5Years: 2, vt5FromEnd: null }).vars).toEqual({ n: pctOf(LC_VT5_DROP), k: 2 })
    expect(vt5Note({ ...base, vt5Basis: 'slope', vt5Years: null, vt5FromEnd: null }).vars).toEqual({ n: pctOf(LC_VT5_SLOPE) })
    expect(vt5Note(base)).toEqual({ key: 'The operating margin fell over the fiscal years kept.', level: 'check' })
    expect(vt5Note({ ...base, vt5Basis: null, vt5Years: null, vt5FromEnd: null }).vars).toBeUndefined()
  })
})

describe('fiscalYearOf', () => {
  it('names a 52/53-week year ending in the first week of January for the year before', () => {
    expect(['2021-01-02', '2022-01-01', '2024-01-07', '2024-01-08', '2020-12-26', '2023-09-30', '2025-01-26'].map(fiscalYearOf))
      .toEqual(['2020', '2021', '2023', '2024', '2020', '2023', '2025'])
    expect([null, undefined, '', 'not a date'].map(fiscalYearOf)).toEqual([null, null, null, null])
  })
  it('vt5Note uses it: a year ending 2021-01-02 is FY2020', () => {
    const lc = { v: 1 as const, stage: 'decline' as const, why: null, near: null, provisional: false, gBasis: '3y' as const, g3: -0.02, g1: -0.02, gUse: -0.02, om: 0.05, omTrend: -0.04,
      capexInt: null, roic: null, fcfNi: null, revM: null, end: null, fyEnd: null, vt5Basis: 'drop' as const, vt5Years: 3, vt5FromEnd: '2021-01-02',
      vt: { vt1: false as const, vt2: null, vt3: null, vt4: true, vt5: true, vt6: null } }
    expect(vt5Note(lc).vars).toMatchObject({ y: '2020' })
  })
})

describe('"1 point", not "1 points"', () => {
  it('the slope at 1 point uses the singular key, and Hebrew has it', () => {
    const lc = { v: 1 as const, stage: 'decline' as const, why: null, near: null, provisional: false, gBasis: '5y' as const, g3: -0.02, g1: -0.02, gUse: -0.02, om: 0.05, omTrend: -0.04,
      capexInt: null, roic: null, fcfNi: null, revM: null, end: null, fyEnd: null, vt5Basis: 'slope' as const, vt5Years: 5, vt5FromEnd: '2020-12-26',
      vt: { vt1: false as const, vt2: null, vt3: null, vt4: true, vt5: true, vt6: null } }
    const note = vt5Note(lc)
    const n = note.vars?.n as number
    expect(note.key.includes('{n} point a year')).toBe(n === 1)
    expect(translate('en', note.key, note.vars)).not.toMatch(/\b1 points\b/)
    expect(LIFECYCLE_HE[note.key]).toBeTruthy()
  })
})
