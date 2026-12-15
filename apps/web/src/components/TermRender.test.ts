import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

// A render test for the wiring that TermGlossary2 only checks in the source (qa on #115): StrategyScanCard's strategy
// rules with a scan of no stocks (the rules section shows; no hits, so the store's account data is not read).
const store = vi.hoisted(() => ({ hasData: false, status: 'ready', error: '', loadedAt: null, settings: { risk_per_trade_pct: 1 }, usage: {} }))
vi.mock('../lib/store', () => ({ useStore: () => store }))

const strip = (s: string) => s.replace(/[⁦-⁩]/g, '')
// The language is read once when i18n loads (from localStorage), so each language gets fresh modules.
const render = async (lang: 'en' | 'he') => {
  vi.stubGlobal('localStorage', { getItem: () => lang, setItem: () => {} })
  vi.resetModules()
  const { LangProvider } = await import('../lib/i18n')
  const { default: StrategyScanCard } = await import('./StrategyScanCard')
  const out = strip(renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null,
    h(StrategyScanCard, { scan: { fetchedAt: '2026-12-14T21:00:00Z', candidates: [], errors: {}, requests: 0 }, bars: new Map() })))))
  vi.unstubAllGlobals()
  return out.slice(out.indexOf('res-rules'))
}

describe('Term rendered: the six strategy names in the scan’s rules', () => {
  it('each strategy name has its "?" and its definition, in the rules list', async () => {
    const rules = await render('en')
    for (const name of ['SC Swing', 'Day after', 'Bollinger', 'Gap', 'SCM', 'SCR']) {
      expect(rules, name).toContain(`<dt><span class="term">${name}<button type="button" class="term-q" aria-expanded="false"`)
      expect(rules, name).toContain(`aria-label="What is ${name}?"`)
    }
    expect(rules.match(/class="term-q"/g)?.length).toBe(6)
    expect(rules).toContain('A multi-day strategy: after a sharp jump in a small stock')
  })
  it('in Hebrew: the button names and the definitions are Hebrew', async () => {
    const rules = await render('he')
    expect(rules).toContain('aria-label="מה זה SC SWING?"')
    expect(rules).toContain('aria-label="מה זה גאפ?"')
    expect(rules).toContain('אסטרטגיה של כמה ימים: אחרי זינוק חד במניה קטנה')
  })
})
