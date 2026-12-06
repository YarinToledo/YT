import { describe, expect, it } from 'vitest'
import { groupBySymbol } from './scanRows'
import type { StrategyHit, StrategyId } from './strategyScan'

const ORDER: StrategyId[] = ['scSwing', 'dayAfter', 'bollinger', 'gap', 'scm', 'scr']
const hit = (symbol: string, strategy: StrategyId, pass: boolean, levels: StrategyHit['levels'] = null, name: string | null = null): StrategyHit =>
  ({ symbol, strategy, pass, levels, name, date: '2026-12-04', price: 10, checks: [], refs: {} })

describe('groupBySymbol', () => {
  it('makes one row per stock with every strategy it was checked against', () => {
    const rows = groupBySymbol([hit('AAA', 'gap', true), hit('BBB', 'scSwing', true), hit('AAA', 'scSwing', true, null, 'Alpha')], ORDER)
    expect(rows.map(r => r.symbol)).toEqual(['AAA', 'BBB'])
    expect(rows[0].passing).toEqual(['scSwing', 'gap'])
    expect(rows[0].name).toBe('Alpha')
  })

  it('puts passing hits before near misses inside a row, and near-miss-only rows last', () => {
    const rows = groupBySymbol([hit('ZZZ', 'bollinger', false), hit('AAA', 'scSwing', false), hit('AAA', 'gap', true)], ORDER)
    expect(rows.map(r => r.symbol)).toEqual(['AAA', 'ZZZ'])
    expect(rows[0].hits.map(h => h.strategy)).toEqual(['gap', 'scSwing'])
    expect(rows[1].passing).toEqual([])
  })

  it('orders ties by the best strategy, then by symbol', () => {
    const rows = groupBySymbol([hit('CCC', 'gap', true), hit('BBB', 'scSwing', true), hit('AAA', 'scSwing', true)], ORDER)
    expect(rows.map(r => r.symbol)).toEqual(['AAA', 'BBB', 'CCC'])
  })

  it('leads with a passing hit that has valid levels only', () => {
    const good = { entry: 10, stop: 9, target: 13, rr: 3 }
    const bad = { entry: 10, stop: 11, target: 13, rr: 3 }
    expect(groupBySymbol([hit('AAA', 'scSwing', true, bad)], ORDER)[0].lead).toBeNull()
    expect(groupBySymbol([hit('AAA', 'scSwing', false, good)], ORDER)[0].lead).toBeNull()
    expect(groupBySymbol([hit('AAA', 'scSwing', true, good)], ORDER)[0].lead?.levels).toEqual(good)
  })

  it('returns no rows for no hits', () => {
    expect(groupBySymbol([], ORDER)).toEqual([])
  })
})
