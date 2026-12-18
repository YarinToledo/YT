import { describe, expect, it, vi } from 'vitest'
import { fromSec, parseFmpQqq, refreshMonthlyTop10 } from './monthlyTop10.ts'
import type { Store } from './store.ts'

const today = '2026-12-13'
const feed = () => Array.from({ length: 100 }, (_, i) => ({
  symbol: 'QQQ', asset: i === 0 ? 'GOOG' : i === 21 ? 'GOOGL' : `T${i}`,
  updatedAt: '2026-12-11 17:20:00',
  weightPercentage: i < 10 ? 5 : 50 / 90,
}))
const mockStore = (rows: object[] = []) => ({
  select: vi.fn(async () => rows),
  insertNew: vi.fn(async (_: string, v: object[]) => v),
  upsert: vi.fn(async () => {}),
})
const secList = { source: 'sec' as const, asOf: '2026-11-30', holdings: [{ symbol: 'AAPL', weight: 9 }] }
const statusRow = (s: ReturnType<typeof mockStore>) => (s.upsert.mock.calls as unknown as [string, { key: string; data: Record<string, unknown> }[]][])
  .map(c => c[1][0]).find(r => r.key === 'qqq_top10_status')

describe('monthly QQQ source validation', () => {
  it('ranks by aggregated fund weights and validates the actual date', () => {
    const result = parseFmpQqq(feed(), today)!
    expect(result.asOf).toBe('2026-12-11')
    expect(result.holdings).toHaveLength(10)
    expect(result.holdings[0]).toEqual({ symbol: 'GOOGL', weight: 5 + 50 / 90 })
    expect(parseFmpQqq(feed().slice(0, 20), today)).toBeNull()
    expect(parseFmpQqq(feed(), '2026-12-29')).toBeNull()
    expect(parseFmpQqq(feed(), '2026-12-01')).toBeNull()
  })

  it('refuses an SEC fallback if unknown positions could be in the top ten', () => {
    const holdings = parseFmpQqq(feed(), today)!.holdings.map(h => ({ s: h.symbol, pctVal: h.weight }))
    expect(fromSec('2026-09-30', today, holdings, 1)?.source).toBe('sec')
    expect(fromSec('2026-09-30', today, holdings, 6)).toBeNull()
    expect(fromSec('2026-01-01', today, holdings, 0)).toBeNull()
  })

  it('saves only one verified snapshot in each month; does not call FMP again within the month', async () => {
    const s = mockStore()
    const fetcher = vi.fn(async () => Response.json(feed()))
    expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', null))
      .toMatchObject({ state: 'saved', asOf: '2026-12-11' })
    const row = s.insertNew.mock.calls[0][1][0]
    expect(row).toMatchObject({ key: 'qqq_top10:2026-12', data: { holdings: [{ symbol: 'GOOGL', weight: 5 + 50 / 90 }, ...parseFmpQqq(feed(), today)!.holdings.slice(1)] } })
    s.select.mockResolvedValueOnce([{ key: 'qqq_top10:2026-12', as_of: '2026-12-11' }])
    expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', null)).toEqual({ state: 'already_saved' })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(s.insertNew).toHaveBeenCalledTimes(1)
  })

  it('never overwrites a last-good snapshot when a new feed fails', async () => {
    const s = mockStore([{ key: 'qqq_top10:2026-11', as_of: '2026-11-30' }])
    const fetcher = async () => Response.json([], { status: 403 })
    const sec = { source: 'sec' as const, asOf: '2026-09-30', holdings: [] }
    expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', sec))
      .toEqual({ state: 'no_data', reason: 'fmp:http_403,sec:older_than_saved' })
    expect(s.insertNew).not.toHaveBeenCalled()
  })

  it('falls back to SEC when FMP refuses the key, and records why', async () => {
    const s = mockStore()
    const fetcher = vi.fn(async () => Response.json({ 'Error Message': 'not in plan' }, { status: 403 }))
    expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', secList))
      .toEqual({ state: 'saved', source: 'sec', asOf: '2026-11-30' })
    expect(s.insertNew.mock.calls[0][1][0]).toMatchObject({ key: 'qqq_top10:2026-12', data: { source: 'sec', fmpError: 'http_403' } })
    expect(statusRow(s)).toMatchObject({ as_of: today, data: { state: 'saved', source: 'sec', fmp: 'http_403', checkedOn: today } })
  })

  it('falls back to SEC when the FMP list fails validation or the request fails', async () => {
    for (const [fetcher, why] of [
      [async () => Response.json(feed().slice(0, 20)), 'invalid'],
      [async () => { throw new TypeError('redirect') }, 'request_failed'],
    ] as const) {
      const s = mockStore()
      expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', secList))
        .toMatchObject({ state: 'saved', source: 'sec' })
      expect(statusRow(s)?.data).toMatchObject({ fmp: why })
    }
  })

  it('uses SEC without calling FMP when no key is set', async () => {
    const s = mockStore()
    const fetcher = vi.fn()
    expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, ' ', secList))
      .toMatchObject({ state: 'saved', source: 'sec' })
    expect(fetcher).not.toHaveBeenCalled()
    expect(statusRow(s)?.data).toMatchObject({ fmp: 'no_key' })
  })

  it('reports no_data, never an empty list, when both sources fail', async () => {
    const s = mockStore()
    const fetcher = async () => Response.json([], { status: 500 })
    expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', null))
      .toEqual({ state: 'no_data', reason: 'fmp:http_500,sec:unavailable' })
    expect(s.insertNew).not.toHaveBeenCalled()
    expect(statusRow(s)).toMatchObject({ key: 'qqq_top10_status', as_of: today, data: { state: 'no_data', fmp: 'http_500', sec: 'unavailable', checkedOn: today } })
  })

  it('refuses redirects on the FMP call, so the key in the URL is never sent elsewhere', async () => {
    const s = mockStore()
    const fetcher = vi.fn(async () => Response.json(feed()))
    await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', null)
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: 'error' })
  })
  it('keeps a saved snapshot when the status row fails to write, and logs it without the key', async () => {
    const s = mockStore()
    s.upsert.mockRejectedValue(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fetcher = vi.fn(async () => Response.json(feed()))
    try {
      expect(await refreshMonthlyTop10(s as unknown as Store, today, fetcher as unknown as typeof fetch, 'test-key', null))
        .toMatchObject({ state: 'saved', asOf: '2026-12-11' })
      expect(s.insertNew).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0])).toContain('qqq_top10_status')
      expect(String(warn.mock.calls[0])).not.toContain('test-key')
      expect(await refreshMonthlyTop10(s as unknown as Store, today, (async () => Response.json([], { status: 500 })) as unknown as typeof fetch, 'test-key', null))
        .toMatchObject({ state: 'no_data' })
      expect(warn).toHaveBeenCalledTimes(2)
    } finally { warn.mockRestore() }
  })
})
