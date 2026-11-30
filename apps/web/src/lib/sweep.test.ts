import { describe, expect, it } from 'vitest'
import { filterTrades, NO_FILTER, setupsInUse, stopPct, targetSweep } from './sweep'
import { canonicalSetup } from './strategies'
import type { Trade } from './types'

// Entry 100, stop 95 → 1R = $5.
const closed = (id: string, best: number, eod: number, patch: Partial<Trade> = {}): Trade => ({
  id, symbol: id, company: null, direction: 'LONG', status: 'CLOSED', entry_price: 100, stop_loss: 95, take_profit: null, quantity: 1,
  exit_price: eod, best_price: best, eod_price: eod, fees: 0, opened_at: '2026-11-02', closed_at: '2026-11-02', setup: 'Gap', notes: null,
  created_at: '2026-11-02', ...patch,
})

describe('target sweep', () => {
  const trades = [
    closed('A', 115, 95),   // ran to +3R, then stopped
    closed('B', 110, 108),  // +2R best, EOD +1.6R
    closed('C', 101, 95),   // stopped
    closed('D', 125, 120),  // +5R best, EOD +4R
    closed('E', 0 as never, 95, { best_price: null }), // no best price: left out
  ]

  it('takes the target when the best price reached it, otherwise the end-of-day result', () => {
    const s = targetSweep(trades, [1, 2, 3, 5])
    expect(s.closed).toBe(5)
    expect(s.n).toBe(4)
    const at = (x: number) => s.rows.find(r => r.target === x)!
    expect(at(1)).toMatchObject({ reached: 3, winRate: 0.75, avgR: 0.5, per100: 50, totalR: 2 })
    expect(at(2).avgR).toBeCloseTo((2 + 2 - 1 + 2) / 4)
    expect(at(3)).toMatchObject({ reached: 2, totalR: 3 + 1.6 - 1 + 3 })
    expect(at(5).winRate).toBe(0.5)        // B closed green at EOD, D reached 5R
    expect(s.best).toBe(3)
    expect(s.actualAvgR).toBeCloseTo((-1 + 1.6 - 1 + 4) / 4)
  })

  it('filters by strategy, stop distance and price', () => {
    const ts = [closed('A', 110, 95), closed('B', 110, 95, { setup: null }), closed('C', 110, 95, { stop_loss: 90 }), closed('D', 110, 95, { entry_price: 12, stop_loss: 11.5, best_price: 13, eod_price: 11.5, exit_price: 11.5 })]
    expect(filterTrades(ts, { ...NO_FILTER, setup: 'UNTAGGED' }).map(t => t.id)).toEqual(['B'])
    expect(filterTrades(ts, { ...NO_FILTER, maxStopPct: 0.05 }).map(t => t.id)).toEqual(['D'])   // 5% exactly is not under 5%
    expect(filterTrades(ts, { ...NO_FILTER, minPrice: 15 }).map(t => t.id)).toEqual(['A', 'B', 'C'])
    expect(stopPct(ts[2])).toBeCloseTo(0.1)
    expect(setupsInUse([...ts, closed('E', 110, 95, { setup: 'SCR' }), closed('F', 110, 95, { setup: 'SCR' }), closed('G', 110, 95, { setup: 'SCR' })])).toEqual(['Gap', 'SCR'])   // 3 each: ties sort by name
  })

  it('maps typed setups to strategy keys in either language', () => {
    const he = (k: string) => ({ Gap: 'גאפ', 'Day after': 'היום שאחרי' }[k] ?? k)
    expect(canonicalSetup('  gap ', he)).toBe('Gap')
    expect(canonicalSetup('היום  שאחרי', he)).toBe('Day after')
    expect(canonicalSetup('my own setup', he)).toBe('my own setup')
    expect(canonicalSetup('   ', he)).toBeNull()
  })
})
