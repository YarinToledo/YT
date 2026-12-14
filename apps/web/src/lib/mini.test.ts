import { describe, expect, it } from 'vitest'
import { miniPlans, realizedOnEtDay } from './mini'
import type { PlanSection } from './sessionData'
import type { Trade } from './types'

const base = { id: '', company: null, status: 'CLOSED' as const, take_profit: null, fees: 1, opened_at: '2026-12-14T15:00:00Z', setup: null, notes: null, created_at: '2026-12-14T15:00:00Z', direction: 'LONG' as const, stop_loss: 99, quantity: 10, entry_price: 100 }
const tr = (id: string, exit: number | null, closed: string | null, extra: Partial<Trade> = {}): Trade =>
  ({ ...base, id, symbol: id.toUpperCase(), exit_price: exit, closed_at: closed, ...extra }) as Trade

describe('realizedOnEtDay', () => {
  it('sums trades closed on the New York day, net of fees', () => {
    const r = realizedOnEtDay([tr('a', 102, '2026-12-14T18:00:00Z'), tr('b', 99, '2026-12-14T20:30:00Z')], '2026-12-14')
    expect(r).toEqual({ pnl: 19 + -11, n: 2 })
  })
  it('uses the New York day, not the UTC or local day', () => {
    // 23:30 NY on 14.12 is 04:30Z on 15.12: still the 14th's session day.
    expect(realizedOnEtDay([tr('late', 101, '2026-12-15T04:30:00Z')], '2026-12-14')).toEqual({ pnl: 9, n: 1 })
    expect(realizedOnEtDay([tr('late', 101, '2026-12-15T04:30:00Z')], '2026-12-15')).toEqual({ pnl: 0, n: 0 })
  })
  it('leaves out open trades, unknown exits and bad dates', () => {
    const trades = [
      tr('open', null, null, { status: 'OPEN' }),
      tr('noexit', null, '2026-12-14T18:00:00Z'),
      tr('bad', 105, 'not a date'),
    ]
    expect(realizedOnEtDay(trades, '2026-12-14')).toEqual({ pnl: 0, n: 0 })
  })
})

describe('miniPlans', () => {
  const item = (key: string) => ({ row: {} as never, plan: { key } as never })
  const sec = (id: PlanSection['id'], keys: string[]): PlanSection => ({ id, title: id, collapsed: false, items: keys.map(item) })
  it('flattens the sections in order and drops near misses', () => {
    const plans = miniPlans([sec('now', ['a']), sec('open', ['b', 'c']), sec('near', ['x']), sec('closed', ['d'])])
    expect(plans.map(p => p.key)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('is empty without a view', () => {
    expect(miniPlans(null)).toEqual([])
  })
})
