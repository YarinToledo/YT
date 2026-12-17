import { existsSync, readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

// Redesign C2 (Yarin, 18.12: "every page in the same line, not each page its own way"): one shell for every screen but
// home. The six "board" screens (plan, opportunities, research, analyze, journal, portfolio) had their own top bar, a
// big picture title and a flat side list; now they get the glass header, the five-group side panel and the bottom nav
// like the rest.
vi.mock('../lib/store', () => ({ useStore: () => ({ toast: null, loading: false, error: null, hasData: true, loadedAt: null, retry: () => {}, status: 'ready' }) }))
vi.mock('./SystemStatus', () => ({ default: () => null }))

const { LangProvider } = await import('../lib/i18n')
const { default: Layout } = await import('./Layout')
const at = (url: string) => renderToStaticMarkup(h(MemoryRouter, { initialEntries: [url] }, h(LangProvider, null,
  h(Routes, null, h(Route, { path: '*', element: h(Layout, { email: null }) })))))

/** The parts of the shell around the page, with the route-specific words taken out. */
function frame(html: string) {
  return {
    shell: (html.match(/<div class="(app ttt-shell[^"]*)"/) ?? [])[1],
    header: html.includes('<header class="topbar"><div class="topbar-left ttt-workspace-title">'),
    brand: html.includes('class="workspace-brand-link board-lockup"'),
    sideLinks: (html.match(/<nav class="nav primary-nav"[\s\S]*?<\/nav>/)?.[0].match(/<a /g) ?? []).length,
    board: /board-top|board-hero|board-art|ttt-board-shell/.test(html),
    bottom: html.includes('<nav class="bottom-nav"'),
    // the avatar sat in the board top bar on six screens; now it is in the header of every one (qa on #133)
    avatar: /<header class="topbar">[\s\S]*?<div class="avatar" title="Demo user">DM<\/div>[\s\S]*?<\/header>/.test(html),
  }
}

const ROUTES = ['/today', '/plan', '/opportunities', '/opportunities?src=scan', '/research', '/analyze', '/journal', '/risk', '/forward-test',
  '/long-term', '/alerts', '/settings', '/more', '/positions', '/watch', '/analytics', '/hot', '/agents', '/#portfolio-detail']

describe('one shell for every screen but home (redesign C2)', () => {
  it('every screen has the same frame: the glass header, the brand, the five-group side panel, the bottom nav, no board parts', () => {
    const want = frame(at('/risk'))
    expect(want).toEqual({ shell: 'app ttt-shell', header: true, brand: true, sideLinks: 5, board: false, bottom: true, avatar: true })
    for (const r of ROUTES) expect(frame(at(r)), r).toEqual(want)
  })
  it('the board screens keep their own titles in the header', () => {
    expect(at('/plan')).toMatch(/<h1[^>]*>Today&#x27;s trading plan<\/h1>/)
    expect(at('/opportunities?src=scan')).toMatch(/<h1[^>]*>Strategy Scanner<\/h1>/)
    expect(at('/opportunities')).toMatch(/<h1[^>]*>Opportunities &amp; watch<\/h1>/)
  })
  it('home is untouched: its own shell class and masthead, no side panel', () => {
    const home = at('/')
    expect(home).toContain('class="app ttt-shell ttt-home-shell"')
    expect(home).not.toContain('class="sidebar"')
  })
  it('the board shell is gone from the code: no masthead module, no board rules left but the chart controls', () => {
    expect(existsSync(new URL('./living/BoardMasthead.tsx', import.meta.url))).toBe(false)
    const css = readFileSync(new URL('../board-fidelity.css', import.meta.url), 'utf8') + readFileSync(new URL('../redesign-shell.css', import.meta.url), 'utf8')
    expect(css).not.toMatch(/ttt-board-shell|\.board-(top|hero|art|title)/)
  })
  it('the analysis candles keep their colors after the board scope went (qa on #133)', () => {
    const css = readFileSync(new URL('../board-fidelity.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.candle-up\{fill:#6eebac;stroke:#6eebac\}/)
    expect(css).toMatch(/\.candle-down\{fill:#ff849b;stroke:#ff849b\}/)
  })
})
