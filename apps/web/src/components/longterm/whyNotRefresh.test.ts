import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('./ShortlistTab.tsx', import.meta.url), 'utf8')
const whyNot = src.slice(src.indexOf('function WhyNot('), src.indexOf('\n  return (\n', src.indexOf('function WhyNot(')))

describe('Why not?: a symbol is refreshed only on submit, once (backend review, 18.12)', () => {
  it('typing only updates the text; the symbol is set only by the form submit', () => {
    expect(src).toMatch(/id="lt-why"[^>]*onChange=\{e => setText\(/)
    expect(whyNot.match(/setS\(/g)?.length).toBe(1)
    expect(whyNot).toMatch(/function go\(e: FormEvent\)[\s\S]*?setS\(x\)/)
  })
  it('the refresh effect does not re-run when reload changes after a refresh', () => {
    const deps = whyNot.slice(whyNot.lastIndexOf('}, ['))
    expect(deps).toMatch(/^\}, \[s, shouldFetch\]\)/)
    expect(whyNot).toContain('reloadRef.current()')
  })
})
