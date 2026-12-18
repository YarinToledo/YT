import { describe, expect, it, vi } from 'vitest'
import { planHistory } from './planHistory.ts'

const NOW = Date.parse('2026-12-18T15:00:00Z')
const bars = [{ date: '2026-12-17', close: 100 }, { date: '2026-12-16', close: 99 }]

describe('planHistory', () => {
  it('refuses redirects, so the key in the URL is never sent to another host', async () => {
    const fetcher = vi.fn(async () => Response.json(bars))
    await planHistory(['RDR1'], 'k', fetcher as unknown as typeof fetch, NOW)
    expect(fetcher.mock.calls[0][1]).toMatchObject({ redirect: 'error' })
  })

  it('caps the request at eight symbols and serves a repeat from the cache', async () => {
    const fetcher = vi.fn(async () => Response.json(bars))
    const syms = Array.from({ length: 10 }, (_, i) => `CAP${i}`)
    const out = await planHistory(syms, 'k', fetcher as unknown as typeof fetch, NOW)
    expect(Object.keys(out)).toHaveLength(8)
    expect(fetcher).toHaveBeenCalledTimes(8)
    await planHistory(syms.slice(0, 3), 'k', fetcher as unknown as typeof fetch, NOW + 60_000)
    expect(fetcher).toHaveBeenCalledTimes(8)
  })
  it('reads lower-case and padded symbols as the same upper-case symbol', async () => {
    const fetcher = vi.fn(async () => Response.json(bars))
    const out = await planHistory(['low1', ' LOW1 ', 'Low2'], 'k', fetcher as unknown as typeof fetch, NOW)
    expect(Object.keys(out).sort()).toEqual(['LOW1', 'LOW2'])
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('refreshing a symbol that is already cached does not push another symbol out of a full cache', async () => {
    const fetcher = vi.fn(async () => Response.json(bars))
    const full = Array.from({ length: 128 }, (_, i) => `EV${i}`)
    for (let i = 0; i < full.length; i += 8) await planHistory(full.slice(i, i + 8), 'k', fetcher as unknown as typeof fetch, NOW)
    const before = fetcher.mock.calls.length
    // EV127 is stale two hours later and fetched again; EV0, the oldest entry, must stay.
    await planHistory(['EV127'], 'k', fetcher as unknown as typeof fetch, NOW + 2 * 3600_000)
    expect(fetcher.mock.calls.length).toBe(before + 1)
    await planHistory(['EV0'], 'k', fetcher as unknown as typeof fetch, NOW + 60_000)
    expect(fetcher.mock.calls.length).toBe(before + 1)
  })
})
