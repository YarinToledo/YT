import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Every screen that shows the course calculator passes the same inputs, so a check present on one screen (growth the
// company can fund: m.gs) is not missing on another (learning's in-product gap 1: the stock analysis screen).
const root = new URL('./', import.meta.url)
const files = (readdirSync(root, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
  .filter(d => d.isFile() && d.name.endsWith('.tsx'))
  .map(d => `${(d as unknown as { parentPath?: string; path?: string }).parentPath ?? (d as unknown as { path: string }).path}/${d.name}`)

/** The `<ValueCard … />` tags in a source, and how many `<ValueCard` openings it has. An arrow (`=>`) inside a prop
 * does not end the tag (qa on #81); a tag the pattern still cannot read shows up as opens > tags. */
export function valueCardTags(src: string): { tags: string[]; opens: number } {
  return {
    tags: [...src.matchAll(/<ValueCard\b(?:=>|[^>])*\/>/g)].map(m => m[0]),
    opens: [...src.matchAll(/<ValueCard\b/g)].length,
  }
}

describe('valueCardTags (qa on #81)', () => {
  it('reads a tag with an arrow function in a prop', () => {
    const r = valueCardTags('<ValueCard onPick={() => go(1)} sustain={sustainProp(m?.gs)} />')
    expect(r).toEqual({ tags: ['<ValueCard onPick={() => go(1)} sustain={sustainProp(m?.gs)} />'], opens: 1 })
  })
  it('a tag it cannot read is counted: opens > tags', () => {
    const r = valueCardTags('<ValueCard show={a > b} />')
    expect(r.opens).toBe(1)
    expect(r.tags.length).toBe(0)
  })
})

describe('ValueCard callers', () => {
  const found = files.map(f => ({ f: f.replace(/.*\/src\//, 'src/'), ...valueCardTags(readFileSync(f, 'utf8')) }))
  const calls = found.flatMap(x => x.tags.map(tag => ({ f: x.f, tag })))
  it('every <ValueCard opening is read as a whole tag', () => {
    for (const x of found) expect(x.tags.length, x.f).toBe(x.opens)
  })
  it('finds the stock tab and the stock analysis screen', () => {
    expect(calls.map(c => c.f).sort()).toEqual(['src/components/analyze/LongTermSections.tsx', 'src/components/longterm/StockTab.tsx'])
  })
  it('each passes the growth the company can fund (sustain={sustainProp(m?.gs)})', () => {
    for (const c of calls) expect(c.tag, c.f).toContain('sustain={sustainProp(m?.gs)}')
  })
})
