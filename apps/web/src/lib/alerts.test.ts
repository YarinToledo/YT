import { describe, expect, it } from 'vitest'
import { closeAlert, nextSessionHits, openAlert, openingCandles, type RawBar } from './alerts'

function dayAfterBars(): RawBar[] {
  const out: RawBar[] = []
  const d0 = Date.UTC(2026, 7, 1)
  for (let i = 0; i < 80; i++) out.push([new Date(d0 + i * 86_400_000).toISOString().slice(0, 10), 12, 12.3, 11.8, 12, 1_000_000])
  out.push(['2026-11-27', 12, 16, 12, 15.6, 5_000_000])
  return out
}
const flat = (): RawBar[] => Array.from({ length: 60 }, (_, i) => [`2026-09-${String((i % 28) + 1).padStart(2, '0')}`, 50, 50.5, 49.5, 50, 2_000_000] as RawBar)
const open5: RawBar[] = [['09:30', 15, 15.5, 14.8, 15.2, 1], ['09:35', 15.2, 15.9, 15.1, 15.8, 1], ['09:40', 15.8, 15.85, 15.4, 15.5, 1], ['09:45', 15.5, 15.6, 15.0, 15.1, 1], ['09:50', 15.1, 15.3, 14.9, 15.2, 1], ['09:55', 15.2, 15.4, 15.1, 15.3, 1]]

describe('alerts', () => {
  it('lists the day-after setup after the close', () => {
    const rows = [{ symbol: 'AAA', bars: dayAfterBars() }, { symbol: 'BBB', bars: flat() }]
    expect(nextSessionHits(rows).map(h => h.symbol + ':' + h.strategy)).toEqual(['AAA:dayAfter'])
    const msg = closeAlert('2026-11-27', rows, 'https://app')
    expect(msg).toContain('<b>AAA</b> · היום שאחרי')
    expect(msg).toContain('מחר יום 2')
    expect(msg).toContain('https://app/scanner')
  })
  it('says so when nothing passes', () => {
    expect(closeAlert('2026-11-27', [{ symbol: 'BBB', bars: flat() }], 'https://app')).toContain('אין היום מניה')
  })
  it('builds the first 5- and 30-minute candles', () => {
    expect(openingCandles(open5)).toEqual({ first5: { open: 15, high: 15.5, low: 14.8, close: 15.2 }, first30: { open: 15, high: 15.9, low: 14.8, close: 15.3 } })
    expect(openingCandles(open5.slice(0, 3))?.first30).toBeNull()
  })
  it('sends day-after levels from the first 30-minute candle', () => {
    const msg = openAlert('2026-11-27', [{ symbol: 'AAA', bars: dayAfterBars() }], new Map([['AAA', open5]]), '2026-11-30', 'https://app')
    // entry 15.91, stop 14.79, risk 1.12, target 15.91 + 1.7 × 1.12 = 17.81
    expect(msg).toContain('כניסה $15.91 · סטופ $14.79 · יעד 1.7R $17.81')
  })
  it('stays quiet without opening bars or on the same day', () => {
    const rows = [{ symbol: 'AAA', bars: dayAfterBars() }]
    expect(openAlert('2026-11-27', rows, new Map(), '2026-11-30', 'x')).toBeNull()
    expect(openAlert('2026-11-27', rows, new Map([['AAA', open5]]), '2026-11-27', 'x')).toBeNull()
  })
})
