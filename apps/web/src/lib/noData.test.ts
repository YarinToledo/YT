import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { withTimeout, SERVER_WAIT_MS } from './withTimeout'
import { top10EmptyText } from '../components/Top10Card'
import { translate } from './i18n'

afterEach(() => vi.useRealTimers())

describe('no answer from the server shows "no data", never an endless loading (plan item 3)', () => {
  it('a request that never answers rejects after the wait', async () => {
    vi.useFakeTimers()
    const p = withTimeout(new Promise<never>(() => {}), SERVER_WAIT_MS)
    const seen = p.catch(e => (e as Error).message)
    await vi.advanceTimersByTimeAsync(SERVER_WAIT_MS)
    expect(await seen).toBe('Timeout')
  })
  it('an answer in time passes through', async () => {
    await expect(withTimeout(Promise.resolve(7), SERVER_WAIT_MS)).resolves.toBe(7)
  })
  it('Top10: loading, then no data when the server failed, else the empty-month text', () => {
    expect(top10EmptyText(true, false)).toBe('Loading…')
    expect(top10EmptyText(false, true)).toBe('No data')
    expect(top10EmptyText(false, false)).toMatch(/^No verified monthly snapshot/)
    expect(translate('he', 'No data')).toBe('אין נתונים')
  })
  it('StockOutlook waits a bounded time and shows no data without a server answer', () => {
    const src = readFileSync(new URL('../components/analyze/StockOutlook.tsx', import.meta.url), 'utf8')
    expect(src).toContain('withTimeout(fetchStockOutlook(symbol), SERVER_WAIT_MS)')
    expect(src.match(/result\.data === null \? <p className="subtle">\{t\('No data'\)\}<\/p>/g)?.length).toBe(2)
  })
  it('the Top10 hook waits a bounded time and reports a failure', () => {
    const src = readFileSync(new URL('./useMonthlyTop10.ts', import.meta.url), 'utf8')
    expect(src).toContain('withTimeout(')
    expect(src).toContain('setFailed(true)')
  })
})
