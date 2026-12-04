import { describe, expect, it } from 'vitest'
import { clockLabel, quoteTimeOf, requestTimeAfter, WATCH_REASON_KEYS, watchRow, watchRows, watchSource, type WatchRequest } from './watchView'
import type { Quote } from './market'
import type { Trade, WatchItem } from './types'

const now = Date.parse('2026-11-30T15:00:00Z')
const item = (symbol: string, patch: Partial<WatchItem> = {}): WatchItem => ({ symbol, company: null, note: null, created_at: '2026-11-01', ...patch })
const quote = (symbol: string, price: number | null, patch: Partial<Quote> & { timestamp?: unknown } = {}): Quote => ({ symbol, price, change: 1, changePct: 0.5, at: now - 60_000, ...patch })
const req = (patch: Partial<WatchRequest> = {}): WatchRequest => ({ demo: false, busy: false, failed: false, settled: true, requestedAt: now - 60_000, now, ...patch })
const trade = (symbol: string): Trade => ({ id: symbol + Math.random(), symbol, company: null, direction: 'LONG', status: 'OPEN', entry_price: 10, quantity: 1, stop_loss: 9, take_profit: 20, exit_price: null, fees: 0, opened_at: "2026-11-01", closed_at: null, setup: null, notes: null, created_at: "2026-11-01" } as unknown as Trade)

describe('watchRow', () => {
  it('shows the service price and change as given, fresh when retrieved by the last request', () => {
    const r = watchRow(item('A'), [trade('A'), trade('B')], quote('A', 12.5, { change: -0.3, changePct: -2.34 }), req())
    expect(r).toMatchObject({ state: 'ok', price: 12.5, change: -0.3, changePct: -2.34, direction: 'down', origin: 'fresh', old: false, trades: 1, fetchedAt: now - 60_000 })
  })
  it('a price retrieved before the last request is marked cached, and old after the validity window', () => {
    const r = watchRow(item('A'), [], quote('A', 10, { at: now - 20 * 60_000 }), req())
    expect(r.origin).toBe('cached'); expect(r.old).toBe(true)
  })
  it('keeps showing earlier prices when the refresh failed, marked cached', () => {
    const r = watchRow(item('A'), [], quote('A', 10, { at: now - 5 * 60_000 }), req({ failed: true, requestedAt: null }))
    expect(r).toMatchObject({ state: 'ok', origin: 'cached' })
  })
  it('never turns a missing price into 0', () => {
    expect(watchRow(item('A'), [], quote('A', null, { error: '429' }), req())).toMatchObject({ state: 'missing', price: null, quoteError: '429' })
    expect(watchRow(item('A'), [], quote('A', 0), req())).toMatchObject({ state: 'invalid', price: null })
    expect(watchRow(item('A'), [], quote('A', -1), req()).state).toBe('invalid')
  })
  it('no quote: loading, failed or missing (never a list-length "limit")', () => {
    expect(watchRow(item('A'), [], undefined, req({ settled: false })).state).toBe('loading')
    expect(watchRow(item('A'), [], undefined, req({ busy: true })).state).toBe('loading')
    expect(watchRow(item('A'), [], undefined, req({ failed: true })).state).toBe('failed')
    expect(watchRow(item('A'), [], undefined, req()).state).toBe('missing')
  })
  it('demo mode never shows prices', () => {
    expect(watchRow(item('A'), [], quote('A', 10), req({ demo: true }))).toMatchObject({ state: 'demo', price: null })
  })
  it('change direction comes from the sign; a missing change stays null', () => {
    expect(watchRow(item('A'), [], quote('A', 10, { changePct: 0, change: 0 }), req()).direction).toBe('flat')
    expect(watchRow(item('A'), [], quote('A', 10, { changePct: null, change: 2 }), req()).direction).toBe('up')
    expect(watchRow(item('A'), [], quote('A', 10, { changePct: null, change: null }), req())).toMatchObject({ direction: null, change: null, changePct: null })
  })
})

describe('watchRow price source', () => {
  it('carries the Finnhub and IBKR fallback sources; an FMP price has none', () => {
    const at = now - 30_000
    expect(watchRow(item('AAPL'), [], { symbol: 'AAPL', price: 1, change: 0, changePct: 0, at }, req()).source).toBeNull()
    expect(watchRow(item('DRUG'), [], { symbol: 'DRUG', price: 37, change: 4, changePct: 12, at, source: 'Finnhub' }, req()).source).toBe('Finnhub')
    const ibkr = { symbol: 'VSXY', price: 75.5, kind: 'close' as const, at: '2026-12-03T21:00:00Z', day: '2026-12-03' }
    const r = watchRow(item('VSXY'), [], { symbol: 'VSXY', price: 75.5, change: null, changePct: null, at, source: 'IBKR', ibkr: ibkr as never }, req())
    expect([r.state, r.source, r.ibkr]).toEqual(['ok', 'IBKR', ibkr])
  })
})

describe('quoteTimeOf', () => {
  it('reads the FMP timestamp in seconds or ms', () => {
    const ts = Math.floor((now - 30 * 60_000) / 1000)
    expect(quoteTimeOf(quote('A', 1, { timestamp: ts }))).toBe(ts * 1000)
    expect(quoteTimeOf(quote('A', 1, { timestamp: ts * 1000 }))).toBe(ts * 1000)
  })
  it('ignores a missing, invalid or future timestamp', () => {
    expect(quoteTimeOf(quote('A', 1))).toBeNull()
    expect(quoteTimeOf(quote('A', 1, { timestamp: 'x' }))).toBeNull()
    expect(quoteTimeOf(quote('A', 1, { timestamp: 5 }))).toBeNull()
    expect(quoteTimeOf(quote('A', 1, { timestamp: Math.floor((now + 3600_000) / 1000) }))).toBeNull()
    expect(quoteTimeOf(undefined)).toBeNull()
  })
})

describe('watchSource', () => {
  it('reports demo, none, loading, failed and ready', () => {
    const rows = watchRows([item('A')], [], { A: quote('A', 10) }, req())
    expect(watchSource(rows, req({ demo: true })).state).toBe('demo')
    expect(watchSource([], req()).state).toBe('none')
    expect(watchSource(rows, req({ busy: true })).state).toBe('loading')
    expect(watchSource(rows, req({ failed: true }))).toMatchObject({ state: 'failed', shown: 1 })
    expect(watchSource(rows, req())).toMatchObject({ state: 'ready', requestedAt: now - 60_000, })
  })
  it('a cache-only answer is not a request: the request time stays, and the line can show the newest retrieval (review S3-3)', () => {
    const startedAt = now
    const cached = { A: quote('A', 10, { at: now - 7 * 60_000 }), B: quote('B', 20, { at: now - 3 * 60_000 }) }
    expect(requestTimeAfter(null, startedAt, cached)).toBeNull()
    expect(requestTimeAfter(now - 30 * 60_000, startedAt, cached)).toBe(now - 30 * 60_000)
    const fetched = { ...cached, C: quote('C', 5, { at: now + 800 }) }
    expect(requestTimeAfter(null, startedAt, fetched)).toBe(startedAt)
    const r = req({ requestedAt: null })
    const rows = watchRows([item('A'), item('B')], [], cached, r)
    expect(watchSource(rows, r)).toMatchObject({ state: 'ready', requestedAt: null, newestAt: now - 3 * 60_000 })
    expect(rows.every(x => x.origin === 'cached')).toBe(true)
  })
  it('a list longer than 30 symbols, all priced by the chunked fetchQuotes: every row ok, no "no price" claim (review F1)', () => {
    const list = Array.from({ length: 31 }, (_, i) => item('S' + i))
    const quotes = Object.fromEntries(list.map(w => [w.symbol, quote(w.symbol, 10)]))
    const rows = watchRows(list, [], quotes, req())
    expect(rows.every(r => r.state === 'ok')).toBe(true)
    const src = watchSource(rows, req())
    expect(src).toMatchObject({ state: 'ready', shown: 31 })
    expect(src).not.toHaveProperty('overLimit')
  })
  it('a symbol in a failed request chunk is missing with that chunk\'s error, not a list-length limit (review F1)', () => {
    const list = Array.from({ length: 31 }, (_, i) => item('S' + i))
    const quotes: Record<string, Quote> = Object.fromEntries(list.slice(0, 30).map(w => [w.symbol, quote(w.symbol, 10)]))
    quotes.S30 = { symbol: 'S30', price: null, change: null, changePct: null, error: 'Edge Function returned 500' }
    const rows = watchRows(list, [], quotes, req())
    expect(rows[30]).toMatchObject({ state: 'missing', price: null, quoteError: 'Edge Function returned 500' })
    expect(watchRows(list, [], {}, req()).every(r => r.state === 'missing')).toBe(true)
  })
})

describe('clockLabel', () => {
  it('time only on the same day, date and time otherwise', () => {
    const d = new Date(now)
    expect(clockLabel(now, now)).toMatch(/^\d\d:\d\d$/)
    expect(clockLabel(now - 3 * 86400_000, now)).toMatch(/^\d\d\.\d\d \d\d:\d\d$/)
    expect(clockLabel(now, now)).toBe(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
  })
  it('has a reason for every no-price state', () => {
    expect(Object.keys(WATCH_REASON_KEYS).sort()).toEqual(['demo', 'failed', 'invalid', 'loading', 'missing'])
  })
})
