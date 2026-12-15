import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

// StrategyScanCard reads the store only for settings and account data; none of it is shown without scan hits.
const store = vi.hoisted(() => ({ hasData: false, status: 'ready', error: '', loadedAt: null, settings: { risk_per_trade_pct: 1 }, usage: {} }))
vi.mock('../lib/store', () => ({ useStore: () => store }))

const { LangProvider } = await import('../lib/i18n')
const { default: StrategyScanCard } = await import('./StrategyScanCard')

const strip = (s: string) => s.replace(/[⁦-⁩]/g, '')
const render = (scan: Parameters<typeof StrategyScanCard>[0]['scan'], lang: 'en' | 'he' = 'en') => {
  if (typeof localStorage !== 'undefined') localStorage.setItem('lang', lang)
  return strip(renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, h(StrategyScanCard, { scan, bars: new Map() })))))
}

describe('StrategyScanCard renders without a scan (qa on #89)', () => {
  it('no scan: the not-run state, no rules section, no error', () => {
    const out = render(null)
    expect(out).toContain('strat-scan')
    expect(out).not.toContain('res-rules')
    expect(out).not.toContain('lesson-wr')
  })
  it('a scan with no stocks: the rules section shows both lesson win rates with the "n not known" line', () => {
    const out = render({ fetchedAt: '2026-12-14T21:00:00Z', candidates: [], errors: {}, requests: 0 })
    expect(out).toContain('res-rules')
    expect(out.match(/class="lesson-wr"/g)?.length).toBe(2)
    expect(out).toContain('Lesson: 56% · <span class="wr-range small">n not known. For example, at n=20 the range is 35%–75%, at n=50 42%–69%, at n=100 46%–65%.')
    expect(out).toContain('Lesson: 61% · <span class="wr-range small">n not known. For example, at n=20 the range is 40%–79%, at n=50 47%–73%, at n=100 51%–70%.')
    expect(out).not.toContain('53')
  })
})
