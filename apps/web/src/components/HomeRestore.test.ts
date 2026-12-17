import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Yarin (17.12): the home page as it was before the redesign (#127), without the orb, the drops or the bull. The new
 * tokens and fonts stay for the other screens only. */
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const css = src('../redesign.css')
/** Split on commas outside parentheses, so `:is(a, b)` stays whole. */
const splitTop = (sel: string) => {
  const out: string[] = []; let depth = 0, cur = ''
  for (const ch of sel) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  return [...out, cur.trim()].filter(Boolean)
}
/** Every single selector of every rule (nested @media rules included), the @font-face blocks left out. */
const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}@;]+)\{[^{}]*\}/g)]
  .map(m => m[1].trim()).filter(s => s !== 'font-face').flatMap(splitTop)

describe('the home page is back to its look before the redesign', () => {
  it('the masthead has no hero and no extra plan button', () => {
    const mast = src('./living/HomeMasthead.tsx')
    expect(mast).not.toContain('HomeHero')
    expect(mast).not.toContain('ttt-cta')
    expect(existsSync(new URL('./living/HomeHero.tsx', import.meta.url))).toBe(false)
  })

  it('the redesign sheet styles nothing on the home page: no orb, drops, ticket, hero or home header', () => {
    // what a rule targets, not what it excludes
    const home = selectors.map(s => s.replace(/:(not|has)\([^()]*(\([^()]*\)[^()]*)*\)/g, '')).filter(s => /ttt-home|ttt-hero|ttt-stage|ttt-orb|ttt-blob|ttt-ticket|ttt-cta|ttt-display/.test(s))
    expect(home).toEqual([])
  })

  it('its colours and frame apply to the other screens only', () => {
    expect(selectors.some(s => /^:root\b/.test(s))).toBe(false)
    const tokens = selectors.find(s => s.includes('.ttt-shell:not(.ttt-home-shell)') && /--accent/.test(css.slice(css.indexOf(s))))
    expect(tokens).toBeDefined()
    // every selector on its own reaches only pages with the app shell that are not home: not home, not the login
    // screen, not /mini
    expect(selectors.length).toBeGreaterThan(0)
    expect(selectors.filter(s => !s.includes('.ttt-shell:not(.ttt-home-shell)'))).toEqual([])
  })

  it('the fonts stay local files under the OFL, and the theme and the shell still load after every other sheet', () => {
    expect(css).toContain("font-family: 'Karantina'")
    expect(css).toContain("font-family: 'JetBrains Mono'")
    expect(src('../assets/fonts/OFL-Karantina.txt')).toContain('SIL OPEN FONT LICENSE')
    const main = src('../main.tsx')
    // the C1 shell sheet comes right after it
    expect(main.trim().split('\n').filter(l => l.startsWith("import './")).slice(-2)).toEqual(["import './redesign.css'", "import './redesign-shell.css'"])
  })
})
