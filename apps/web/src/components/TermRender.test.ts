import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { GLOSSARY, type TermId } from '../lib/glossary'
import { translate } from '../lib/i18n'

// A render test for the wiring that TermGlossary2 only checks in the source (qa on #115): StrategyScanCard's strategy
// rules with a scan of no stocks (the rules section shows; no hits, so the store's account data is not read).
const store = vi.hoisted(() => ({ hasData: false, status: 'ready', error: '', loadedAt: null, settings: { risk_per_trade_pct: 1 }, usage: {} }))
vi.mock('../lib/store', () => ({ useStore: () => store }))

const strip = (s: string) => s.replace(/[⁦-⁩]/g, '')
// As React writes text into the markup.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
const NAMES: [string, TermId][] = [['SC Swing', 'sc_swing'], ['Day after', 'day_after'], ['Bollinger', 'bollinger'], ['Gap', 'gap'], ['SCM', 'scm'], ['SCR', 'scr']]
// The text after a name's "?" up to the next name: each definition must sit with its own name (qa on #120).
const after = (rules: string, name: string) => { const i = rules.indexOf(`<dt><span class="term">${name}<button`); return i < 0 ? '' : rules.slice(i, rules.indexOf('</dd>', i)) }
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
    for (const [name, id] of NAMES) {
      expect(rules, name).toContain(`<dt><span class="term">${name}<button type="button" class="term-q" aria-expanded="false"`)
      expect(rules, name).toContain(`aria-label="What is ${name}?"`)
      expect(after(rules, name), name).toContain(esc(GLOSSARY[id].def))
    }
    expect(rules.match(/class="term-q"/g)?.length).toBe(6)
  })
  it('in Hebrew: the button names and the definitions are Hebrew', async () => {
    const rules = await render('he')
    expect(rules).toContain('aria-label="מה זה SC SWING?"')
    expect(rules).toContain('aria-label="מה זה גאפ?"')
    for (const [name, id] of NAMES) {
      const he = translate('he', GLOSSARY[id].def)
      expect(he, name).toMatch(/[֐-׿]/)
      expect(rules, name).toContain(esc(he))
    }
  })
})
