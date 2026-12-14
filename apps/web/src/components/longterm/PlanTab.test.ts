import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
// Imported statically: the module graph loads while the file is collected, not inside the first test's 5 s timeout
// (a dynamic import there timed out about once in 5 runs on a loaded machine).
import PlanTab from './PlanTab'

// LS-1: before the account data loads (or after the first load failed) the store holds placeholders (starting capital
// 1,000). The long-term plan must not compute or show any amount from them.
const store = vi.hoisted(() => ({ hasData: false, status: 'error', error: 'Failed to fetch', loadedAt: null, retry: async () => {} }))
vi.mock('../../lib/store', () => ({ useStore: () => store }))
vi.mock('../../lib/i18n', () => ({ useT: () => (s: string) => s }))

describe('PlanTab without account data', () => {
  it('shows the unavailable card and no $ amount', () => {
    const html = renderToStaticMarkup(createElement(PlanTab, { ctx: {} as never }))
    expect(html).toContain('No amounts are shown until the account data loads.')
    expect(html).not.toMatch(/\$\s?\d/)
    expect(html).not.toContain('Model amount')
  })
  it('shows the loading card during the first load', () => {
    store.status = 'loading'; store.error = ''
    const html = renderToStaticMarkup(createElement(PlanTab, { ctx: {} as never }))
    expect(html).toContain('Loading account data…')
    expect(html).not.toMatch(/\$\s?\d/)
  })
})
