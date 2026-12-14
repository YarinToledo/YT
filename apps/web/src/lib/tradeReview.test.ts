import { describe, expect, it, vi } from 'vitest'
import { withExcursionFallback } from './data'
import { CHECKLIST_RULES, EMOTIONS, MISTAKES, checklistRows, checklistScore, cleanRow, hasReview, parseChecklist, parseTags, tagRows, toggleTag } from './tradeReview'
import type { Trade } from './types'

const base: Trade = {
  id: '', symbol: 'ABC', company: null, direction: 'LONG', status: 'CLOSED', entry_price: 100, stop_loss: 99, take_profit: null,
  quantity: 10, exit_price: 102, fees: 0, opened_at: '2026-12-01T14:35:00Z', closed_at: '2026-12-01T15:35:00Z', setup: null, notes: null,
  created_at: '2026-12-01T00:00:00Z',
}
const allMet = { v: 1, items: Object.fromEntries(CHECKLIST_RULES.map(r => [r.id, true])) }
const oneMissed = { v: 1, items: { ...allMet.items, no_chase: false } }

describe('parsing', () => {
  it('tags: string arrays, deduplicated; anything else is empty', () => {
    expect(parseTags(['chased', 'chased', 'revenge'])).toEqual(['chased', 'revenge'])
    expect(parseTags(null)).toEqual([])
    expect(parseTags(['ok', 3])).toEqual([])
  })

  it('checklist: keeps boolean items only; malformed is null', () => {
    expect(parseChecklist({ v: 1, items: { stop_set: true, risk_ok: 'yes' } })).toEqual({ v: 1, items: { stop_set: true } })
    expect(parseChecklist({ items: [] })).toBeNull()
    expect(parseChecklist('x')).toBeNull()
  })

  it('toggle keeps the option order and unknown ids', () => {
    expect(toggleTag(['revenge'], 'early_entry', MISTAKES)).toEqual(['early_entry', 'revenge'])
    expect(toggleTag(['early_entry', 'old_id'], 'early_entry', MISTAKES)).toEqual(['old_id'])
  })

  it('score counts only the current rules', () => {
    expect(checklistScore(oneMissed)).toEqual({ met: CHECKLIST_RULES.length - 1, answered: CHECKLIST_RULES.length, total: CHECKLIST_RULES.length })
    expect(checklistScore({ v: 1, items: { gone: true } })).toEqual({ met: 0, answered: 0, total: CHECKLIST_RULES.length })
    expect(hasReview({ mistakes: [], emotions: [], checklist: null })).toBe(false)
    expect(hasReview({ emotions: ['calm'] })).toBe(true)
  })
})

describe('what the review says', () => {
  const trades: Trade[] = [
    { ...base, id: 'a', exit_price: 98, mistakes: ['chased', 'oversized'], emotions: ['fomo'], checklist: oneMissed },  // −20
    { ...base, id: 'b', exit_price: 99, mistakes: ['chased'], emotions: ['fomo'] },                                    // −10
    { ...base, id: 'c', exit_price: 103, mistakes: [], emotions: ['calm'], checklist: allMet },                         // +30
    { ...base, id: 'd', exit_price: 104 },                                                                              // no review
    { ...base, id: 'e', status: 'OPEN', exit_price: null, mistakes: ['chased'] },                                       // open: left out
  ]

  it('mistakes: worst net first, only tags that occur', () => {
    const rows = tagRows(trades, 'mistakes', MISTAKES)
    expect(rows.map(r => [r.id, r.trades, r.net])).toEqual([['chased', 2, -30], ['oversized', 1, -20]])
    expect(rows[0].avgR).toBeCloseTo(-1.5)
    expect(rows[0].winRate).toBe(0)
  })

  it('emotions', () => {
    expect(tagRows(trades, 'emotions', EMOTIONS).map(r => [r.id, r.net])).toEqual([['fomo', -30], ['calm', 30]])
  })

  it('reviewed trades without a mistake', () => {
    const r = cleanRow(trades)
    expect([r.trades, r.net]).toEqual([1, 30])
  })

  it('checklist: all rules met vs some missed, full checklists only', () => {
    const r = checklistRows(trades)
    expect([r.all.trades, r.all.net, r.some.trades, r.some.net, r.reviewed, r.closed]).toEqual([1, 30, 1, -20, 2, 4])
  })
})

describe('saving before the trade_review migration', () => {
  const missing = (col: string) => ({ data: null, error: { message: `Could not find the '${col}' column of 'trades' in the schema cache` } })

  it('an empty review is dropped and the write retried', async () => {
    const send = vi.fn()
      .mockResolvedValueOnce(missing('mistakes'))
      .mockResolvedValueOnce({ data: { id: '1' }, error: null })
    await expect(withExcursionFallback({ symbol: 'ABC', mistakes: [], emotions: [], checklist: null }, send)).resolves.toEqual({ id: '1' })
    expect(send.mock.calls[1][0]).toEqual({ symbol: 'ABC' })
  })

  it('a filled review explains the migration instead of losing it', async () => {
    const send = vi.fn().mockResolvedValue(missing('emotions'))
    await expect(withExcursionFallback({ symbol: 'ABC', emotions: ['calm'] }, send)).rejects.toThrow('Run the trade_review migration')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('both missing groups are dropped in turn', async () => {
    const send = vi.fn()
      .mockResolvedValueOnce(missing('best_price'))
      .mockResolvedValueOnce(missing('checklist'))
      .mockResolvedValueOnce({ data: { id: '2' }, error: null })
    await expect(withExcursionFallback({ symbol: 'ABC', best_price: null, eod_price: null, checklist: null }, send)).resolves.toEqual({ id: '2' })
    expect(send.mock.calls[2][0]).toEqual({ symbol: 'ABC' })
  })

  it('other errors pass through', async () => {
    const send = vi.fn().mockResolvedValue({ data: null, error: { message: 'permission denied' } })
    await expect(withExcursionFallback({ symbol: 'ABC' }, send)).rejects.toThrow('permission denied')
  })
})
