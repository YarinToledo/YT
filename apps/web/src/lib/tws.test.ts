import { describe, expect, it } from 'vitest'
import { parseTws, toOpening } from './tws'

describe('TWS scanner symbols', () => {
  it('takes the newest snapshot first, adds ORB candidates and skips bad symbols', () => {
    const s = parseTws([
      { kind: 'heartbeat', trading_day: '2026-11-30', symbol: null, payload: {}, created_at: '2026-11-30T20:00:00Z' },
      { kind: 'hot_snapshot', trading_day: '2026-11-30', symbol: null, payload: { items: [{ symbol: 'ABCD', sources: ['TOP_PERC_GAIN'], change_pct: 31.5 }, { symbol: 'bad sym' }] }, created_at: '2026-11-30T19:50:00Z' },
      { kind: 'orb', trading_day: '2026-11-30', symbol: 'XYZ', payload: {}, created_at: '2026-11-30T14:36:00Z' },
      { kind: 'hot_snapshot', trading_day: '2026-11-27', symbol: null, payload: { items: [{ symbol: 'ABCD', change_pct: 5 }, { symbol: 'OLD' }] }, created_at: '2026-11-27T19:50:00Z' },
    ])
    expect(s.picks).toEqual([
      { symbol: 'ABCD', sources: ['TOP_PERC_GAIN'], changePct: 31.5, day: '2026-11-30' },
      { symbol: 'XYZ', sources: ['ORB'], changePct: null, day: '2026-11-30' },
      { symbol: 'OLD', sources: [], changePct: null, day: '2026-11-27' },
    ])
    expect(s.at).toBe('2026-11-30T19:50:00Z')
    expect(s.lastBeat).toBe('2026-11-30T20:00:00Z')
  })
})

describe('IBKR daily scan', () => {
  it('turns daily_scan rows into a scan, dropping malformed bars', async () => {
    const { toDailyScan } = await import('./tws')
    const d = toDailyScan('2026-11-27', [
      { symbol: 'QQQ', payload: { sources: ['INDEX'], at: '2026-11-27T16:20:00-05:00', bars: [['2026-11-26', 1, 2, 0.5, 1.5, 100], ['bad'], ['2026-11-27', 1.5, 2, 1, 1.8, 200]] }, created_at: 'x' },
      { symbol: null, payload: {}, created_at: 'x' },
    ])
    expect(d.scan.candidates).toEqual([{ symbol: 'QQQ', name: null, source: ['INDEX'], bars: [['2026-11-26', 1, 2, 0.5, 1.5, 100], ['2026-11-27', 1.5, 2, 1, 1.8, 200]] }])
    expect(d.at).toBe('2026-11-27T16:20:00-05:00')
  })
})

describe('opening bars', () => {
  it('builds candles per symbol and skips bad rows', () => {
    const bars = [['09:30', 10, 11, 9.5, 10.5, 1], ['09:35', 10.5, 11.2, 10.4, 11, 1], ['09:40', 11, 11.1, 10.8, 10.9, 1], ['09:45', 10.9, 11, 10.6, 10.7, 1], ['09:50', 10.7, 10.9, 10.5, 10.8, 1], ['09:55', 10.8, 11, 10.7, 10.95, 1]]
    const o = toOpening('2026-12-01', [{ symbol: 'AAA', payload: { bars } }, { symbol: null, payload: { bars } }, { symbol: 'BBB', payload: {} }])
    expect([...o.candles.keys()]).toEqual(['AAA'])
    expect(o.candles.get('AAA')!.first30).toEqual({ open: 10, high: 11.2, low: 9.5, close: 10.95 })
  })
})
