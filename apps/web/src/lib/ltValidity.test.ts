import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { LIFECYCLE_KEYS, stageLabel, trapNotes, validityOf } from './ltValidity'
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
    expect(stageLabel(lc('start-up'), { cur: 'JPY' }).notes).toEqual([{ key: 'revenue is in {cur}, but the {bar} start-up bar assumes dollars', vars: { cur: 'JPY', bar: '$50M' } }])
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
