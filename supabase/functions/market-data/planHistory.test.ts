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
})
