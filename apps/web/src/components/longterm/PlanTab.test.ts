import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// LS-1: before the account data loads (or after the first load failed) the store holds placeholders (starting capital
// 1,000). The long-term plan must not compute or show any amount from them.
const store = { hasData: false, status: 'error', error: 'Failed to fetch', loadedAt: null, retry: async () => {} }
vi.mock('../../lib/store', () => ({ useStore: () => store }))
vi.mock('../../lib/i18n', () => ({ useT: () => (s: string) => s }))

describe('PlanTab without account data', () => {
  it('shows the unavailable card and no $ amount', async () => {
    const { default: PlanTab } = await import('./PlanTab')
    const html = renderToStaticMarkup(createElement(PlanTab, { ctx: {} as never }))
    expect(html).toContain('No amounts are shown until the account data loads.')
    expect(html).not.toMatch(/\$\s?\d/)
    expect(html).not.toContain('Model amount')
  })
  it('shows the loading card during the first load', async () => {
    store.status = 'loading'; store.error = ''
    const { default: PlanTab } = await import('./PlanTab')
    const html = renderToStaticMarkup(createElement(PlanTab, { ctx: {} as never }))
    expect(html).toContain('Loading account data…')
    expect(html).not.toMatch(/\$\s?\d/)
  })
})
