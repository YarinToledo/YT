import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Redesign part C1: the shared shell of every screen except home (header, side nav, tabs, cards, buttons, tables) in
// the language of the home screen. Home must not change, so every rule is scoped away from it.
const src = fileURLToPath(new URL('..', import.meta.url))
const css = readFileSync(`${src}redesign-shell.css`, 'utf8')
const main = readFileSync(`${src}main.tsx`, 'utf8')
const SCOPE = '.ttt-shell:not(.ttt-home-shell)'

type Rule = { selectors: string[]; body: string; media: string | null }

/** A selector list split on its top-level commas only, not those inside :is() or :not(). */
function splitTop(list: string): string[] {
  const parts: string[] = []
  let depth = 0, start = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') depth++
    else if (list[i] === ')') depth--
    else if (list[i] === ',' && depth === 0) { parts.push(list.slice(start, i)); start = i + 1 }
  }
  parts.push(list.slice(start))
  return parts.map(s => s.trim()).filter(Boolean)
}

/** Top-level and @media rules of a plain stylesheet (no nesting beyond one @media level). */
function rules(text: string): Rule[] {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '')
  const out: Rule[] = []
  const walk = (chunk: string, media: string | null) => {
    let i = 0
    while (i < chunk.length) {
      const open = chunk.indexOf('{', i)
      if (open < 0) break
      const head = chunk.slice(i, open).trim()
      let depth = 1, j = open + 1
      while (depth && j < chunk.length) { if (chunk[j] === '{') depth++; else if (chunk[j] === '}') depth--; j++ }
      const body = chunk.slice(open + 1, j - 1)
      if (head.startsWith('@media')) walk(body, head)
      else if (!head.startsWith('@')) out.push({ selectors: splitTop(head), body, media })
      i = j
    }
  }
  walk(clean, null)
  return out
}

const all = rules(css)
const bodyFor = (needle: string) => all.filter(r => r.media === null && r.selectors.some(s => s.includes(needle))).map(r => r.body).join('\n')

describe('redesign part C1: the shared shell', () => {
  it('loads after the home redesign sheet, last of all', () => {
    const imports = [...main.matchAll(/^import '\.\/([\w-]+\.css)'/gm)].map(m => m[1])
    expect(imports.slice(-2)).toEqual(['redesign.css', 'redesign-shell.css'])
  })

  it('never touches the home screen: every selector is scoped away from it', () => {
    expect(all.length).toBeGreaterThan(10)
    const unscoped = all.flatMap(r => r.selectors).filter(s => !s.startsWith(SCOPE))
    expect(unscoped).toEqual([])
  })

  it('drops the picture banner for a plain black header with the display face', () => {
    expect(bodyFor('.board-art')).toMatch(/display:\s*none/)
    expect(bodyFor('.page-title')).toMatch(/font-family:\s*var\(--font-display\)/)
    expect(bodyFor('.board-title p')).toMatch(/font-family:\s*var\(--font-mono\)/)
  })

  it('marks the current page and tab with the accent, not a purple pill', () => {
    expect(bodyFor('.workspace-context-nav a[aria-current')).toMatch(/var\(--accent\)/)
    expect(bodyFor('button.active')).toMatch(/var\(--accent\)/)
    expect(bodyFor('.board-top-nav a[aria-current')).toMatch(/var\(--accent\)/)
  })

  it('draws cards as black panels with a thin line, no glass blur', () => {
    const card = bodyFor('.card')
    expect(card).toMatch(/background:\s*#0[0-9a-f]{5}\b/)
    expect(card).toMatch(/border:\s*1px solid/)
    expect(card).toMatch(/backdrop-filter:\s*none/)
  })

  it('sets numbers, labels and buttons in mono', () => {
    expect(bodyFor('.num')).toMatch(/font-family:\s*var\(--font-mono\)/)
    expect(bodyFor('.card-title')).toMatch(/font-family:\s*var\(--font-mono\)/)
    expect(bodyFor('.btn')).toMatch(/font-family:\s*var\(--font-mono\)/)
    expect(bodyFor('th')).toMatch(/font-family:\s*var\(--font-mono\)/)
  })

  it('gives the main button the accent and the secondary one an outline', () => {
    const rule = all.find(r => r.media === null && r.selectors.some(s => /\.btn:not\(/.test(s)))
    expect(rule?.body).toMatch(/background:\s*var\(--accent\)/)
    expect(bodyFor('.btn.secondary')).toMatch(/background:\s*transparent/)
  })

  it('puts the text lockup of the top bar in the side panel, not the old picture logo', () => {
    const layout = readFileSync(`${src}components/Layout.tsx`, 'utf8')
    expect(layout).not.toMatch(/TradingWordmark/)
    expect(layout).toMatch(/<Link className="workspace-brand-link board-lockup" to="\/" aria-label=\{t\('Home'\)\} dir="ltr">\s*<b>TTT<\/b><span>THE TRADING TEAM<\/span>\s*<\/Link>/)
  })

  it('gives black fields light text, so a select never reads black on black', () => {
    const field = all.find(r => r.media === null && r.selectors.some(s => s.includes('select') && s.includes('textarea') && !s.includes(':focus')))
    expect(field?.body).toMatch(/background:\s*#000/)
    expect(field?.body).toMatch(/(^|[;{\s])color:\s*#f/)
  })

  it('keeps a phone layout', () => {
    expect(all.some(r => r.media?.includes('max-width: 760px'))).toBe(true)
  })
})
