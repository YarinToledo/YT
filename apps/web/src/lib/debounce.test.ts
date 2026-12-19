import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { debouncer, SYMBOL_DEBOUNCE_MS } from './debounce'

describe('debouncer', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('typing N, NV, NVD, NVDA quickly sends one request, for NVDA', () => {
    const sent: string[] = []
    const d = debouncer((s: string) => { sent.push(s) }, SYMBOL_DEBOUNCE_MS)
    for (const s of ['N', 'NV', 'NVD', 'NVDA']) { d.push(s); vi.advanceTimersByTime(120) }
    expect(sent).toEqual([])
    vi.advanceTimersByTime(SYMBOL_DEBOUNCE_MS)
    expect(sent).toEqual(['NVDA'])
  })

  it('waits the full delay after the last keystroke', () => {
    const sent: string[] = []
    const d = debouncer((s: string) => { sent.push(s) }, 500)
    d.push('MSFT')
    vi.advanceTimersByTime(499)
    expect(sent).toEqual([])
    vi.advanceTimersByTime(1)
    expect(sent).toEqual(['MSFT'])
  })

  it('a pause longer than the delay sends each settled value', () => {
    const sent: string[] = []
    const d = debouncer((s: string) => { sent.push(s) }, 500)
    d.push('AAPL'); vi.advanceTimersByTime(600)
    d.push('MSFT'); vi.advanceTimersByTime(600)
    expect(sent).toEqual(['AAPL', 'MSFT'])
  })

  it('cancel drops the pending value (unmount)', () => {
    const sent: string[] = []
    const d = debouncer((s: string) => { sent.push(s) }, 500)
    d.push('NVDA'); d.cancel(); vi.advanceTimersByTime(1000)
    expect(sent).toEqual([])
  })

  it('the delay is in the 400 to 600 ms range', () => {
    expect(SYMBOL_DEBOUNCE_MS).toBeGreaterThanOrEqual(400)
    expect(SYMBOL_DEBOUNCE_MS).toBeLessThanOrEqual(600)
  })
})

describe('Research uses the settled symbol, not every keystroke', () => {
  const src = readFileSync(new URL('../pages/Research.tsx', import.meta.url), 'utf8')
  const card = src.slice(src.indexOf('<div className="research-grid">'), src.indexOf("{t('What are we looking at?')}"))

  it('debounces the ticker once', () => {
    expect(src).toMatch(/useDebounced\(draft\.ticker\.trim\(\)\.toUpperCase\(\)/)
  })

  it('the thesis, the outlook and the rules line read the debounced symbol', () => {
    expect(card).toMatch(/<ResearchThesis key=\{symbol\} ticker=\{symbol\}/)
    expect(card).toMatch(/<StockOutlook key=\{symbol\} symbol=\{symbol\}/)
    expect(card).toMatch(/<RulesVerdictLine symbol=\{symbol\}/)
    expect(card).not.toMatch(/draft\.ticker/)
  })
})
