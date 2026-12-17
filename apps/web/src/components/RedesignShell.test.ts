import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Redesign part C1: the shared shell of every screen except home (header, side nav, tabs, cards, buttons, tables) as
// the glowing glass Yarin picked: a dark dashboard with lit blue-violet cards. Home must not change, so every rule is
// scoped away from it.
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

  it('drops the picture banner for a title on the night glow, in a plain sans face like the reference', () => {
    expect(bodyFor('.board-art')).toMatch(/display:\s*none/)
    expect(bodyFor('.page-title')).toMatch(/font-family:\s*var\(--font-ui\)/)
    expect(css).toMatch(/--font-ui:\s*'Heebo'/)
    const page = all.find(r => r.media === null && r.selectors.includes(`${SCOPE} > .ttt-workspace`))
    expect(page?.body).toMatch(/radial-gradient\([^;]*#[0-9a-f]{6}/)
  })

  it('lights the current page and tab as a glowing accent pill', () => {
    for (const needle of ['.workspace-context-nav a[aria-current', 'button.active', '.board-top-nav a[aria-current', '.nav a.active']) {
      const body = bodyFor(needle)
      expect(body, needle).toMatch(/linear-gradient\([^;]*var\(--accent\)/)
      expect(body, needle).toMatch(/box-shadow:[^;]*0 0 \d+px/)
      expect(body, needle).toMatch(/border-radius:\s*999px/)
    }
  })

  it('draws cards as glowing glass: see-through, a lit rim, rounded, blurred behind', () => {
    const card = all.find(r => r.media === null && r.selectors.some(sel => sel.endsWith(':is(.card, .ttt-glass, .more-link):not(.danger, .warning, .risk-note, .pf-header)')))?.body ?? ''
    expect(card).toMatch(/background:\s*linear-gradient\([^;]*#[0-9a-f]{8}/)
    expect(card).toMatch(/border:\s*1px solid #[0-9a-f]{8}/)
    expect(card).toMatch(/border-radius:\s*1[4-9]px/)
    expect(card).toMatch(/box-shadow:[^;]*0 0 \d+px #[0-9a-f]{6}/)
    expect(card).toMatch(/backdrop-filter:\s*blur\(\d+px\)/)
  })

  it('turns the glass solid when the reader asks for less transparency', () => {
    const rule = all.find(r => r.media?.includes('prefers-reduced-transparency: reduce') && r.selectors.some(s => s.includes('.card')))
    expect(rule?.body).toMatch(/backdrop-filter:\s*none/)
    expect(rule?.body).toMatch(/background:\s*#[0-9a-f]{6}\b/)
  })

  it('sets numbers bold with even digits, and labels quiet', () => {
    const num = bodyFor('.num')
    expect(num).toMatch(/font-variant-numeric:\s*tabular-nums/)
    expect(num).toMatch(/font-weight:\s*7\d\d/)
    expect(bodyFor('.card-title')).toMatch(/color:\s*#[0-9a-f]{6,8}/)
    expect(bodyFor('th')).toMatch(/font-size:\s*\.\d+rem/)
  })

  it('gives the main button a glowing accent pill and the secondary one a glass outline', () => {
    const rule = all.find(r => r.media === null && r.selectors.some(s => /\.btn:not\(/.test(s)) && !r.selectors.some(s => s.includes(':hover')))
    expect(rule?.body).toMatch(/background:\s*linear-gradient\([^;]*var\(--accent\)/)
    expect(rule?.body).toMatch(/border-radius:\s*999px/)
    expect(rule?.body).toMatch(/box-shadow:[^;]*0 0 \d+px/)
    expect(bodyFor('.btn.secondary')).toMatch(/background:\s*#[0-9a-f]{8}/)
  })

  it('puts the text lockup of the top bar in the side panel, not the old picture logo', () => {
    const layout = readFileSync(`${src}components/Layout.tsx`, 'utf8')
    expect(layout).not.toMatch(/TradingWordmark/)
    expect(layout).toMatch(/<Link className="workspace-brand-link board-lockup" to="\/" aria-label=\{t\('Home'\)\} dir="ltr">\s*<b>TTT<\/b><span>THE TRADING TEAM<\/span>\s*<\/Link>/)
  })

  it('gives dark fields light text, so a select never reads black on black', () => {
    const field = all.find(r => r.media === null && r.selectors.some(s => s.includes('select') && s.includes('textarea') && !s.includes(':focus')))
    expect(field?.body).toMatch(/background:\s*#0[0-9a-f]{5,7}\b/)
    expect(field?.body).toMatch(/(^|[;{\s])color:\s*#f/)
  })

  it('keeps a phone layout, with the current tab of the bottom bar in a glowing circle', () => {
    expect(all.some(r => r.media?.includes('max-width: 760px'))).toBe(true)
    const active = all.find(r => r.media?.includes('max-width: 760px') && r.selectors.some(s => s.includes('.bottom-nav a.active svg')))
    expect(active?.body).toMatch(/border-radius:\s*50%/)
    expect(active?.body).toMatch(/box-shadow:[^;]*0 0 \d+px/)
  })

  it('styles the /today dashboard only inside the scope, with tiles in a row of four', () => {
    expect(bodyFor('.dash-kpis')).toMatch(/grid-template-columns:\s*repeat\(4,/)
    expect(bodyFor('.dash-ring-arc')).toMatch(/stroke-linecap:\s*round/)
    expect(bodyFor('.dash-check')).toMatch(/border-radius:\s*50%/)
  })
  it('reduced transparency: one block, after every blur, covering each blurred surface, the phone nav too (qa on #130)', () => {
    const at = css.indexOf('@media (prefers-reduced-transparency: reduce)')
    expect(at).toBeGreaterThan(-1)
    expect(css.indexOf('@media (prefers-reduced-transparency', at + 1)).toBe(-1)
    const lastBlur = css.lastIndexOf('backdrop-filter: blur(')
    expect(at).toBeGreaterThan(lastBlur)
    const block = css.slice(at)
    for (const sel of ['.card', '.board-top', '.bottom-nav']) expect(block).toContain(sel)
    expect(block).toMatch(/\.bottom-nav[^{]*\{[^}]*backdrop-filter: none/)
  })
  it('no new outside font: index.html loads only what main loaded (Heebo), the serif comes from the system (qa on #130)', () => {
    const html = readFileSync(`${src}../index.html`, 'utf8')
    expect(html).not.toContain('Frank+Ruhl')
    expect(html).toContain('https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;600;700;800&display=swap')
    expect(css).not.toContain("'Frank Ruhl Libre'")
  })
})
