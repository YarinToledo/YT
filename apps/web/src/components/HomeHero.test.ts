import { readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { translate } from '../lib/i18n'
import { HERO_KEYS, headline, statusWord, type HeroProps } from './living/HomeHero'

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const strip = (s: string) => s.replace(/[⁦-⁩]/g, '')

const LIVE: HeroProps = {
  day: '2026-12-17',
  count: 11,
  quotes: [
    { symbol: 'SPY', price: 612.4, changePct: 0.84 },
    { symbol: 'QQQ', price: 531.02, changePct: -1.2 },
    { symbol: 'IWM', price: null, changePct: null },
  ],
  quoteTime: '16:05',
  stats: { plans: 11, tradesToday: 2, status: 'ok', net: 312.5, winRate: 0.58 },
}

const render = async (lang: 'en' | 'he', p: HeroProps) => {
  vi.stubGlobal('localStorage', { getItem: () => lang, setItem: () => {} })
  vi.resetModules()
  const { LangProvider } = await import('../lib/i18n')
  const { HomeHeroView: View } = await import('./living/HomeHero')
  const out = renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, h(View, p))))
  vi.unstubAllGlobals()
  return out
}

describe('the home hero headline', () => {
  it('names the number of plans, with the number apart for the accent colour', () => {
    expect(headline(11)).toEqual({ key: '{n} opportunities.', n: 11 })
    expect(headline(1)).toEqual({ key: 'One opportunity.', n: null })
    expect(headline(0)).toEqual({ key: 'No opportunities yet.', n: null })
    expect(headline(null)).toEqual({ key: 'Loading the plan…', n: null })
  })
  it('a status word for every system state, never "ok" without a check', () => {
    expect(statusWord('ok')).toBe('Working')
    expect(statusWord('warn')).toBe('Needs a look')
    expect(statusWord('unknown')).toBe('Not checked')
    expect(statusWord('demo')).toBe('Demo')
    expect(statusWord('loading')).toBe('Checking…')
  })
})

describe('the home hero, rendered', () => {
  it('English: headline, the three index prices, the stats and the link to the plan', async () => {
    const out = strip(await render('en', LIVE))
    expect(out).toContain("Today&#x27;s plan.")
    expect(out).toMatch(/<em class="ttt-accent">11<\/em> opportunities\./)
    for (const s of ['SPY', 'QQQ', 'IWM']) expect(out).toContain(`<b dir="ltr">${s}</b>`)
    expect(out).toContain('612.40')
    expect(out).toContain('class="ttt-up"')
    expect(out).toContain('class="ttt-down"')
    expect(out).toContain('No price')
    expect(out).toContain('Working')
    expect(out).toContain('+$312.50')
    expect(out).toContain('58%')
    expect(out).toContain('href="/plan"')
    // The central element is decoration: hidden from screen readers.
    expect(out).toMatch(/class="ttt-stage"[^>]*aria-hidden="true"/)
  })
  it('demo: no prices are invented, and no results are shown before the account loads', async () => {
    const out = strip(await render('en', { ...LIVE, quotes: null, quoteTime: null, stats: { plans: 3, tradesToday: 0, status: 'demo', net: null, winRate: null } }))
    expect(out).toContain('No live prices in demo mode')
    expect(out).not.toContain('612.40')
    // Both results wait for the account: neither the net P&L nor the win rate shows a made-up zero.
    expect(out.split('Not loaded').length - 1).toBe(2)
    expect(out).not.toContain('$0.00')
    expect(out).toContain('Demo')
  })
  it('Hebrew: every key translates, numbers sit in LTR isolates, the tickers stay LTR', async () => {
    for (const k of HERO_KEYS) expect(translate('he', k), k).not.toBe(k)
    const out = await render('he', LIVE)
    expect(out).toContain('תוכנית היום.')
    expect(out).toContain('<em class="ttt-accent">⁦11⁩</em> הזדמנויות.')
    expect(out).toContain('⁦+$312.50⁩')
    expect(out).toContain('<b dir="ltr">SPY</b>')
    expect(out).toContain('תקין')
    // The date in the section label and on the ticket sits in its own isolate (qa on #127).
    expect(out).toContain('01 / היום · ⁦2026-12-17⁩')
    expect(out).toContain('היום · ⁦2026-12-17⁩</small>')
  })
})

describe('the redesign is wired', () => {
  it('the home masthead shows the hero, and the theme loads after every other style sheet', () => {
    expect(src('./living/HomeMasthead.tsx')).toContain('<HomeHero />')
    const main = src('../main.tsx')
    expect(main.trim().split('\n').filter(l => l.startsWith("import './")).pop()).toBe("import './redesign.css'")
  })
  it('the new fonts are local files under the OFL', () => {
    const css = src('../redesign.css')
    expect(css).toContain("font-family: 'Karantina'")
    expect(css).toContain("font-family: 'JetBrains Mono'")
    expect(css).toMatch(/prefers-reduced-motion/)
    expect(src('../assets/fonts/OFL-Karantina.txt')).toContain('SIL OPEN FONT LICENSE')
    expect(src('../assets/fonts/OFL-JetBrainsMono.txt')).toContain('SIL OPEN FONT LICENSE')
  })
})
