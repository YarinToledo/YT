import { describe, expect, it } from 'vitest'
import { addSessions } from '../_shared/scan/marketClock.ts'
import type { DayPlanRow, Plan } from '../_shared/scan/planTypes.ts'
import {
  cacheUsable, earningsAlert, unsentEarnRows, earningsMessage, fetchRange, MULTI_SPAN, NOTE_KEY, parseCached, parseFmpEarnings, reportFor, reportsIn, RETRY_MS, withEarnings,
} from './earnings.ts'

const DAY = '2026-12-02'
const plan = (symbol: string, strategy: Plan['strategy'], status: Plan['status'] = 'waiting') =>
  ({ key: `${DAY}:${strategy}:${symbol}:long:1`, symbol, strategy, status, notes: [] }) as unknown as Plan
const row = (symbol: string, plans: Plan[]) => ({ symbol, day: DAY, plans }) as unknown as DayPlanRow

describe('parseFmpEarnings', () => {
  it('keeps symbol and date, upper-cases, dedupes and sorts; skips malformed rows', () => {
    const cal = parseFmpEarnings([
      { symbol: 'abc', date: '2026-12-09', epsEstimated: 1 }, { symbol: 'ABC', date: '2026-12-03' }, { symbol: 'ABC', date: '2026-12-03' },
      { symbol: 'X', date: 'soon' }, { symbol: 'bad symbol', date: '2026-12-03' }, null, 7,
    ])
    expect(cal).toEqual({ ABC: ['2026-12-03', '2026-12-09'] })
    expect(parseFmpEarnings([{ symbol: 'X', date: 'soon' }])).toEqual({})
  })

  it('an FMP error body (HTTP 200, not a list) or an empty list is null: cached as a failure and retried', () => {
    expect(parseFmpEarnings({ 'Error Message': 'Limit Reach . Please upgrade your plan or visit our documentation for more details' })).toBeNull()
    expect(parseFmpEarnings({ error: 'limit' })).toBeNull()
    expect(parseFmpEarnings(null)).toBeNull()
    expect(parseFmpEarnings([])).toBeNull()
  })
})

describe('unsentEarnRows', () => {
  const fresh = [{ plan_key: `earn:${DAY}:A` }, { plan_key: `${DAY}:gap:A:long:1` }, { plan_key: `earn:${DAY}:B` }]
  it('removes the earnings rows when the last message (the warning) did not go out, e.g. the daily cap', () => {
    expect(unsentEarnRows(fresh, 2, 3).map(a => a.plan_key)).toEqual([`earn:${DAY}:A`, `earn:${DAY}:B`])
    expect(unsentEarnRows(fresh, 0, 3)).toHaveLength(2)
  })
  it('keeps them when every message went out', () => {
    expect(unsentEarnRows(fresh, 3, 3)).toEqual([])
    expect(unsentEarnRows([], 0, 0)).toEqual([])
  })
})

describe('cache', () => {
  const now = Date.parse('2026-12-02T22:00:00Z')
  const ok = { ...fetchRange(DAY), fetched_at: now - 60_000, ok: true, cal: {} }

  it('is used when fetched today for a range that covers the window', () => {
    expect(cacheUsable(parseCached(ok), DAY, DAY, now)).toBe(true)
    expect(cacheUsable(parseCached(ok), addSessions(DAY, 5), DAY, now)).toBe(false)   // range too short for that day
    expect(cacheUsable(parseCached({ ...ok, fetched_at: Date.parse('2026-12-01T12:00:00Z') }), DAY, DAY, now)).toBe(false)
  })

  it('a failure waits RETRY_MS before the next call', () => {
    const failed = { ...ok, ok: false, fetched_at: now - RETRY_MS / 2 }
    expect(cacheUsable(parseCached(failed), DAY, DAY, now)).toBe(true)
    expect(cacheUsable(parseCached({ ...failed, fetched_at: now - RETRY_MS - 1 }), DAY, DAY, now)).toBe(false)
  })

  it('malformed cache data is ignored', () => {
    expect(parseCached(null)).toBeNull()
    expect(parseCached({ from: DAY })).toBeNull()
    expect(cacheUsable(null, DAY, DAY, 0)).toBe(false)
  })
})

describe('reportFor', () => {
  const next = addSessions(DAY, 1)
  it('same-day plan: its session and the next one', () => {
    expect(reportFor(plan('A', 'gap'), DAY, { A: [next] })).toBe(next)
    expect(reportFor(plan('A', 'gap'), DAY, { A: [addSessions(DAY, 2)] })).toBeNull()
    expect(reportFor(plan('A', 'gap'), DAY, { A: ['2026-11-20'] })).toBeNull()
  })
  it('multi-day plan: up to MULTI_SPAN + 1 sessions ahead', () => {
    expect(reportFor(plan('A', 'boll2'), DAY, { A: [addSessions(DAY, MULTI_SPAN + 1)] })).toBe(addSessions(DAY, MULTI_SPAN + 1))
    expect(reportFor(plan('A', 'boll2'), DAY, { A: [addSessions(DAY, MULTI_SPAN + 2)] })).toBeNull()
  })
})

describe('withEarnings and the message', () => {
  const cal = { A: [DAY], B: [addSessions(DAY, 1)] }
  const rows = [row('A', [plan('A', 'gap'), plan('A', 'gap', 'stopped')]), row('B', [plan('B', 'gap', 'triggered')]), row('C', [plan('C', 'gap')])]

  it('notes open plans with a report in their window, once, and leaves the rest as they are', () => {
    const out = withEarnings(rows, DAY, cal)
    expect(out[0].plans[0].notes).toEqual([{ key: NOTE_KEY, vars: { date: DAY } }])
    expect(out[0].plans[1].notes).toEqual([])
    expect(out[1].plans[0].notes[0].vars).toEqual({ date: addSessions(DAY, 1) })
    expect(out[2]).toBe(rows[2])
    expect(withEarnings(out, DAY, cal)[0].plans[0].notes).toHaveLength(1)
    expect(withEarnings(rows, DAY, null)).toEqual(rows)
    expect([...reportsIn(out)]).toEqual([['A', DAY], ['B', addSessions(DAY, 1)]])
  })

  it('one Hebrew message listing the reports by date; none for none', () => {
    const [m] = earningsMessage(new Map([['B', '2026-12-04'], ['A', '2026-12-03']]))
    expect(m.indexOf('A: דוח ב־2026-12-03')).toBeLessThan(m.indexOf('B: דוח ב־2026-12-04'))
    expect(m).toContain('לא המלצה')
    expect(earningsMessage(new Map())).toEqual([])
    expect(earningsAlert(DAY, 'A')).toEqual({ plan_key: `earn:${DAY}:A`, event: 'warn', trading_day: DAY })
  })
})
