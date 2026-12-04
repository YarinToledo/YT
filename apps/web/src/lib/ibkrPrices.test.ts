import { describe, expect, it } from 'vitest'
import { etInstant } from './marketClock'
import { fetchIbkrPrices, ibkrFreshFrom, ibkrLabel, ibkrLabelText, IBKR_MAX_AGE_DAYS, mergeIbkr, needsFallback, pickIbkrPrice, withIbkrFallback, type IbkrPrice, type IbkrRow } from './ibkrPrices'
import { translate } from './i18n'
import type { Quote } from './market'

// Friday 2026-12-04, 12:00 ET (in the session).
const now = etInstant('2026-12-04', '12:00')
const daily = (symbol: string, day: string, bars: unknown[]): IbkrRow => ({ kind: 'daily_scan', symbol, trading_day: day, payload: { bars } })
const session = (symbol: string, day: string, m5: unknown[], extra: Record<string, unknown> = {}): IbkrRow =>
  ({ kind: 'session_bars', symbol, trading_day: day, payload: { v: 1, fetched_at: `${day}T12:00:00-05:00`, m5, ...extra } })
const bar5 = (time: string, close: number) => [time, close, close, close, close, 1000]

describe('pickIbkrPrice', () => {
  it('takes the intraday bar when it is newer than the last daily close', () => {
    const rows = [
      daily('DRUG', '2026-12-02', [['2026-12-01', 1, 1, 1, 2.0, 10], ['2026-12-02', 1, 1, 1, 2.1, 10]]),
      session('DRUG', '2026-12-03', [bar5('09:30', 2.2), bar5('10:40', 2.35)], { delayed: true }),
    ]
    const p = pickIbkrPrice('DRUG', rows, now)!
    expect(p).toMatchObject({ symbol: 'DRUG', price: 2.35, kind: 'intraday', day: '2026-12-03', time: '10:45', delayed: true, source: 'session_bars' })
    expect(p.dataAt).toBe(etInstant('2026-12-03', '10:45'))
  })

  it('takes the daily close when it is newer than the session bars', () => {
    const rows = [
      session('X', '2026-12-02', [bar5('15:00', 5)], { delayed: true }),
      daily('X', '2026-12-03', [['2026-12-02', 1, 1, 1, 5.1, 10], ['2026-12-03', 1, 1, 1, 5.4, 10]]),
    ]
    expect(pickIbkrPrice('X', rows, now)).toMatchObject({ price: 5.4, kind: 'close', day: '2026-12-03', time: null, source: 'daily_scan' })
  })

  it('a session that ran to 16:00 counts as that day\'s close; a tie with the daily close keeps a close', () => {
    const rows = [session('X', '2026-12-03', [bar5('15:55', 7)]), daily('X', '2026-12-03', [['2026-12-03', 1, 1, 1, 7.01, 10]])]
    const p = pickIbkrPrice('X', rows, now)!
    expect(p.kind).toBe('close')
    expect(p.day).toBe('2026-12-03')
  })

  it('uses the previous daily bar inside a session row that has no completed bar yet', () => {
    const rows = [session('VSXY', '2026-12-04', [], { daily: [['2026-12-03', 3.3, 3.3, 3.3, 3.3, 10]] })]
    expect(pickIbkrPrice('VSXY', rows, now)).toMatchObject({ price: 3.3, kind: 'close', day: '2026-12-03' })
  })

  it('ignores data older than the age limit', () => {
    const old = '2026-11-20'
    const rows = [daily('X', old, [[old, 1, 1, 1, 4, 10]]), session('X', old, [bar5('10:00', 4)])]
    expect(IBKR_MAX_AGE_DAYS).toBe(10)
    expect(pickIbkrPrice('X', rows, now)).toBeNull()
  })

  it('ignores a close older than the last session whose evening scan should be in (a broken scan is not a current price)', () => {
    const close = (day: string) => daily('X', day, [[day, 1, 1, 1, 4, 10]])
    // Friday 12:00: Thursday's close is current, Wednesday's is stale.
    expect(ibkrFreshFrom(now)).toBe('2026-12-03')
    expect(pickIbkrPrice('X', [close('2026-12-03')], now)?.price).toBe(4)
    expect(pickIbkrPrice('X', [close('2026-12-02')], now)).toBeNull()
    expect(pickIbkrPrice('X', [close('2026-11-25')], now)).toBeNull()
    // Friday 18:00 (scan grace after the 16:00 close): Thursday still counts; from 20:00 only Friday's close does.
    expect(ibkrFreshFrom(etInstant('2026-12-04', '18:00'))).toBe('2026-12-03')
    expect(ibkrFreshFrom(etInstant('2026-12-04', '20:00'))).toBe('2026-12-04')
    expect(pickIbkrPrice('X', [close('2026-12-03')], etInstant('2026-12-04', '21:00'))).toBeNull()
    // Over the weekend and on Monday morning Friday's close is current.
    expect(ibkrFreshFrom(etInstant('2026-12-06', '12:00'))).toBe('2026-12-04')
    expect(ibkrFreshFrom(etInstant('2026-12-07', '09:00'))).toBe('2026-12-04')
    // Thanksgiving (closed) and the early close after it (13:00, so its scan is due by 17:00).
    expect(ibkrFreshFrom(etInstant('2026-11-30', '09:00'))).toBe('2026-11-27')
    expect(ibkrFreshFrom(etInstant('2026-11-27', '17:30'))).toBe('2026-11-27')
    expect(ibkrFreshFrom(etInstant('2026-11-27', '12:00'))).toBe('2026-11-25')
  })

  it('on an early-close day (13:00) the bar ending at 13:00 is the close, and a daily close is timed 13:00', () => {
    const day = '2026-11-27'
    const at = etInstant(day, '14:00')
    const p = pickIbkrPrice('X', [session('X', day, [bar5('12:50', 6.1), bar5('12:55', 6.2)], { delayed: true })], at)!
    expect(p).toMatchObject({ price: 6.2, kind: 'close', day, time: null, delayed: false })
    expect(p.dataAt).toBe(etInstant(day, '13:00'))
    const d = pickIbkrPrice('X', [daily('X', day, [[day, 1, 1, 1, 6.3, 10]])], at)!
    expect(d).toMatchObject({ price: 6.3, kind: 'close' })
    expect(d.dataAt).toBe(etInstant(day, '13:00'))
    // A regular day's close is still 16:00.
    expect(pickIbkrPrice('X', [daily('X', '2026-12-03', [['2026-12-03', 1, 1, 1, 4, 10]])], now)!.dataAt).toBe(etInstant('2026-12-03', '16:00'))
  })

  it('ignores data dated after now', () => {
    expect(pickIbkrPrice('X', [session('X', '2026-12-04', [bar5('12:30', 9)])], now)).toBeNull()
  })

  it('returns null when nothing is there or rows are for another symbol', () => {
    expect(pickIbkrPrice('X', [], now)).toBeNull()
    expect(pickIbkrPrice('X', [daily('Y', '2026-12-03', [['2026-12-03', 1, 1, 1, 4, 10]])], now)).toBeNull()
  })

  it('never returns 0 or a bad number from a bad payload', () => {
    const rows: IbkrRow[] = [
      { kind: 'daily_scan', symbol: 'X', trading_day: '2026-12-03', payload: null },
      { kind: 'daily_scan', symbol: 'X', trading_day: '2026-12-03', payload: { bars: 'nope' } },
      daily('X', '2026-12-03', [['2026-12-03', 1, 1, 1, 0, 10], ['2026-12-02', 1, 1, 1, 'x', 10], ['bad', 1, 1, 1, 3, 10], [1, 2]]),
      session('X', '2026-12-04', [['10:00', 1, 1, 1, -2, 1], ['xx', 1, 1, 1, 3, 1]]),
      { kind: 'session_bars', symbol: 'X', trading_day: 'not-a-day', payload: { m5: [bar5('10:00', 3)] } },
      { kind: 'session_bars', symbol: 'X', trading_day: '2026-12-04', payload: [] },
    ]
    expect(pickIbkrPrice('X', rows, now)).toBeNull()
  })
})

describe('fallback merge', () => {
  const ib: IbkrPrice = { symbol: 'DRUG', price: 2.1, kind: 'close', day: '2026-12-03', time: null, delayed: false, dataAt: etInstant('2026-12-03', '16:00'), source: 'daily_scan' }
  const fmp = (price: number | null, extra: Partial<Quote> = {}): Quote => ({ symbol: 'DRUG', price, change: null, changePct: null, at: now, ...extra })

  it('needs a fallback only when FMP has no usable price', () => {
    expect(needsFallback(undefined, now)).toBe(true)
    expect(needsFallback(fmp(null, { error: 'HTTP 402' }), now)).toBe(true)
    expect(needsFallback(fmp(0), now)).toBe(true)
    expect(needsFallback(fmp(10), now)).toBe(false)
    // A failed refresh that kept an expired older price.
    expect(needsFallback(fmp(10, { at: now - 20 * 60_000, error: 'failed' }), now)).toBe(true)
    // A 402 that kept the cache's old FMP price: no error on the quote, but the price has expired.
    expect(needsFallback(fmp(10, { at: now - 20 * 60_000 }), now)).toBe(true)
    expect(needsFallback(fmp(10, { at: now - 14 * 60_000 }), now)).toBe(false)
  })

  it('keeps FMP as primary and fills only the missing symbols, with the retrieval time as `at`', () => {
    const out = mergeIbkr({ DRUG: fmp(null, { error: 'HTTP 402' }), A: { ...fmp(50), symbol: 'A' } }, ['DRUG', 'A'], { DRUG: ib, A: { ...ib, symbol: 'A', price: 1 } }, now, now)
    expect(out.A.price).toBe(50)
    expect(out.A.source).toBeUndefined()
    expect(out.DRUG).toMatchObject({ price: 2.1, source: 'IBKR', at: now, ibkr: ib })
    expect(out.DRUG.error).toBeUndefined()
  })

  it('leaves a symbol without a price when IBKR has none', async () => {
    const q = { DRUG: fmp(null, { error: 'HTTP 402' }) }
    const out = await withIbkrFallback(q, ['DRUG'], async () => ({}))
    expect(out.DRUG.price).toBeNull()
    expect(out.DRUG.error).toBe('HTTP 402')
  })

  it('replaces an old cached FMP price (kept through a 402, no error) with the IBKR price', async () => {
    const realNow = Date.now()
    const q = { DRUG: fmp(10, { at: realNow - 60 * 60_000 }) }
    const out = await withIbkrFallback(q, ['DRUG'], async () => ({ DRUG: ib }))
    expect(out.DRUG).toMatchObject({ price: 2.1, source: 'IBKR', ibkr: ib })
  })

  it('gives up a slow IBKR lookup after the timeout and returns the quotes unchanged', async () => {
    const q = { DRUG: fmp(null, { error: 'HTTP 402' }) }
    const out = await withIbkrFallback(q, ['DRUG'], () => new Promise(() => {}), 10)
    expect(out).toBe(q)
  })

  it('does not query when every symbol has an FMP price', async () => {
    let called = false
    const q = { DRUG: fmp(3, { at: Date.now() }) }
    expect(await withIbkrFallback(q, ['DRUG'], async () => { called = true; return {} })).toBe(q)
    expect(called).toBe(false)
  })
})

describe('fetchIbkrPrices', () => {
  it('reads the newest row per symbol and kind and never throws on a failed query', async () => {
    const calls: Record<string, unknown>[] = []
    const db = {
      from: () => {
        const f: Record<string, unknown> = {}
        const q = {
          select: () => q,
          eq: (k: string, v: unknown) => { f[k] = v; return q },
          gte: (k: string, v: unknown) => { f[`${k}>=`] = v; return q },
          order: () => q,
          limit: async () => {
            calls.push({ ...f })
            if (f.symbol === 'BAD') throw new Error('network')
            if (f.kind === 'daily_scan' && f.symbol === 'DRUG') return { data: [daily('DRUG', '2026-12-03', [['2026-12-03', 1, 1, 1, 2.1, 10]])], error: null }
            return { data: [], error: null }
          },
        }
        return q
      },
    }
    const out = await fetchIbkrPrices(db as never, ['DRUG', 'BAD'], now)
    expect(Object.keys(out)).toEqual(['DRUG'])
    expect(out.DRUG.price).toBe(2.1)
    expect(calls).toHaveLength(4)
    expect(calls.every(c => c['trading_day>='] === '2026-11-23')).toBe(true)
  })
})

describe('labels', () => {
  const base: IbkrPrice = { symbol: 'X', price: 1, kind: 'intraday', day: '2026-12-04', time: '10:45', delayed: true, dataAt: 0, source: 'session_bars' }
  const he = (k: string, v?: Record<string, string | number>) => translate('he', k, v)
  it('says close with the date, or delayed with the NY bar time (and the date when not today)', () => {
    expect(ibkrLabelText({ ...base, kind: 'close', day: '2026-12-03', time: null }, now, he, 'he')).toBe('סגירה 3 בדצמבר')
    expect(ibkrLabelText(base, now, he, 'he')).toBe('בעיכוב · ⁦10:45⁩ בניו יורק')
    expect(ibkrLabel({ ...base, day: '2026-12-03' }, now)).toEqual({ key: 'delayed · {date} {time} NY', vars: { date: '2026-12-03', time: '10:45' } })
    expect(ibkrLabel({ ...base, delayed: false }, now)).toEqual({ key: '{time} NY', vars: { time: '10:45' } })
  })
})
