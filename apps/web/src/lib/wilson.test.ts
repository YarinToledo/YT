import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider, translate } from './i18n'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll } from './ltRules'
import { SMALL_SAMPLE, WILSON_KEYS, wilson } from './wilson'
import { journalR } from './expectancy'
import { monthlySummary } from './monthly'
import type { Trade } from './types'
import WinRange from '../components/WinRange'

const pct1 = (x: number) => Math.round(x * 1000) / 10

describe('wilson: the 95% range of a win rate (spec §ד, computed in Python 14.12.2026)', () => {
  it.each([
    [0.56, 20, 35.1, 75.0],
    [0.56, 50, 42.3, 68.8],
    [0.56, 100, 46.2, 65.3],
    [0.56, 380, 51.0, 60.9],
  ])('p %s, n %s → %s%%–%s%%', (p, n, lo, hi) => {
    const r = wilson(p, n)!
    expect([pct1(r.lo), pct1(r.hi)]).toEqual([lo, hi])
  })
  it('10 of 10: the upper bound is 100% and the lower about 72.2%', () => {
    const r = wilson(1, 10)!
    expect(r.hi).toBeCloseTo(1, 10)
    expect(pct1(r.lo)).toBe(72.2)
  })
  it('n = 0 or no rate: no range, never NaN', () => {
    expect(wilson(0.5, 0)).toBeNull()
    expect(wilson(null, 10)).toBeNull()
  })
  it('the small-sample line is the existing MIN_SAMPLE, 20', () => {
    expect(SMALL_SAMPLE).toBe(20)
  })
})

describe('WinRange', () => {
  const html = (p: number | null, n: number) => renderToStaticMarkup(createElement(LangProvider, null, createElement(WinRange, { p, n })))
  it('n ≥ 20: the range and n, not grey', () => {
    const h = html(0.56, 50)
    // The whole range is one left-to-right isolate, so a right-to-left line cannot reorder its two ends.
    expect(h).toContain('\u206642%–69%\u2069')
    expect(h).toContain('n=50')
    expect(h).not.toContain('small')
  })
  it('n < 20: grey, marked small sample', () => {
    expect(html(0.56, 10)).toMatch(/class="wr-range small"/)
  })
  it('n = 0: "no sample"', () => {
    expect(html(null, 0)).toContain('wr-range none')
    expect(html(null, 0)).not.toContain('NaN')
  })
  it('every new text has Hebrew', () => {
    for (const k of WILSON_KEYS) expect(translate('he', k, { range: '1%–2%', n: 3 })).not.toBe(translate('en', k, { range: '1%–2%', n: 3 }))
  })
})

describe('the denominators the ranges use', () => {
  const base = { id: '', company: null, status: 'CLOSED' as const, take_profit: null, fees: 0, opened_at: '2026-11-02T15:00:00Z', closed_at: '2026-11-03T15:00:00Z', setup: null, notes: null, created_at: '2026-11-02T15:00:00Z' }
  const tr = (id: string, exit: number): Trade => ({ ...base, id, symbol: 'X', direction: 'LONG', entry_price: 10, stop_loss: 9, quantity: 1, exit_price: exit, best_price: null, eod_price: null })
  const ts = [tr('a', 12), tr('b', 9), tr('c', 10), tr('d', 11)]
  it('journalR and monthlySummary give the decided count (wins + losses; a flat trade is left out)', () => {
    expect(journalR(ts).decided).toBe(3)
    expect(monthlySummary(ts, 2).total.decided).toBe(3)
  })
})

describe('information only: the rule screen does not change', () => {
  it('RuleResult[] for every demo stock is the same before and after the ranges (snapshot)', () => {
    const today = '2026-12-21'
    const ms = Object.values(demoMetrics(today)), inputs = demoInputs(today)
    const before = structuredClone(screenAll(ms, LT_CRITERIA_V2, inputs, { today }).map(r => r.rules))
    for (const n of [0, 10, 50]) wilson(0.5, n)
    const after = screenAll(ms, LT_CRITERIA_V2, inputs, { today }).map(r => r.rules)
    expect(after).toEqual(before)
    expect(after).toMatchSnapshot()
  })
})
