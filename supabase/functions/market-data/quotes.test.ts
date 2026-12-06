import { describe, expect, it, vi } from 'vitest'
import { finnhubQuote, quoteWithFallback, redact } from './quotes'

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
/** A fetcher that answers FMP and Finnhub URLs with the given responses and records the calls. */
function fake(fmp: () => Response, finnhub: () => Response) {
  return vi.fn(async (url: string | URL | Request) => (String(url).includes('finnhub.io') ? finnhub() : fmp())) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}
const fh = { c: 37.02, d: 4, dp: 12.11, pc: 33.02, t: 1796404740 }

describe('quotes with the Finnhub fallback', () => {
  it('keeps the FMP quote and never calls Finnhub when FMP prices the symbol', async () => {
    const f = fake(() => res(200, [{ price: 348.21, change: 1.36, changePercentage: 0.39, timestamp: 1 }]), () => res(200, fh))
    const q = await quoteWithFallback('AAPL', { fmp: 'k1', finnhub: 'k2' }, f)
    expect(q).toMatchObject({ price: 348.21, changePct: 0.39 })
    expect(q.source).toBeUndefined()
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('falls back to Finnhub when FMP answers 402 and marks the source', async () => {
    const f = fake(() => res(402, { error: 'plan' }), () => res(200, fh))
    expect(await quoteWithFallback('DRUG', { fmp: 'k1', finnhub: 'k2' }, f)).toEqual({ symbol: 'DRUG', price: 37.02, change: 4, changePct: 12.11, timestamp: 1796404740, source: 'Finnhub' })
  })
  it('sends the Finnhub key in a header, not in the URL', async () => {
    const f = fake(() => res(402, {}), () => res(200, fh))
    await finnhubQuote('DRUG', 'secret-key', f)
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(String(url)).not.toContain('secret-key')
    expect((init as RequestInit).headers).toEqual({ 'X-Finnhub-Token': 'secret-key' })
  })
  it('treats Finnhub’s zero answer for an unknown symbol as no price and keeps both errors', async () => {
    const f = fake(() => res(402, {}), () => res(200, { c: 0, d: null, dp: null, pc: 0, t: 0 }))
    const q = await quoteWithFallback('NOPE', { fmp: 'k1', finnhub: 'k2' }, f)
    expect(q.price).toBeUndefined()
    expect(q.error).toBe('402; Finnhub no price')
  })
  it('without a Finnhub key behaves as before (FMP error only)', async () => {
    const f = fake(() => res(402, {}), () => res(200, fh))
    expect(await quoteWithFallback('DRUG', { fmp: 'k1' }, f)).toEqual({ symbol: 'DRUG', error: '402' })
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('works with only a Finnhub key', async () => {
    const f = fake(() => res(500, {}), () => res(200, fh))
    expect((await quoteWithFallback('DRUG', { finnhub: 'k2' }, f)).source).toBe('Finnhub')
  })
  it('a Finnhub rate limit is an error, not a price', async () => {
    const f = fake(() => res(402, {}), () => res(429, { error: 'limit' }))
    expect((await quoteWithFallback('DRUG', { fmp: 'k1', finnhub: 'k2' }, f)).error).toBe('402; Finnhub 429')
  })
})

describe('error text sent to the browser', () => {
  it('masks the FMP key that Deno quotes in a failed request URL', async () => {
    const f = vi.fn(async () => { throw new TypeError('error sending request for url (https://financialmodelingprep.com/stable/quote?symbol=DRUG&apikey=SECRET123456): dns error') }) as unknown as typeof fetch
    const q = await quoteWithFallback('DRUG', { fmp: 'SECRET123456' }, f)
    expect(q.error).not.toContain('SECRET123456')
    expect(q.error).toContain('apikey=[redacted]')
  })
  it('masks a known secret wherever it appears', () => {
    expect(redact('bad key SECRET123456 in body', ['SECRET123456'])).toBe('bad key [redacted] in body')
  })
  it('leaves ordinary errors readable', () => {
    expect(redact('402')).toBe('402')
  })
})
