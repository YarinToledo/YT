import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { translate } from '../lib/i18n'

vi.mock('../lib/i18n', async orig => ({ ...(await orig<typeof import('../lib/i18n')>()), useT: () => (s: string) => s }))

describe('Explain', () => {
  it('keeps the note in the page, collapsed behind an ⓘ summary', async () => {
    const { default: Explain } = await import('./Explain')
    const html = renderToStaticMarkup(createElement(Explain, null, createElement('p', null, 'How it is computed')))
    expect(html).toMatch(/^<details class="explain"><summary>/)
    expect(html).not.toContain('open')
    expect(html).toContain('ⓘ')
    expect(html).toContain('Explanation')
    expect(html).toContain('<p>How it is computed</p>')
  })
  it('has a Hebrew label', () => {
    expect(translate('he', 'Explanation')).toBe('הסבר')
  })
})
