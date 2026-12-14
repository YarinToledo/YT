import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Every screen that shows the course calculator passes the same inputs, so a check present on one screen (growth the
// company can fund: m.gs) is not missing on another (learning's in-product gap 1: the stock analysis screen).
const root = new URL('./', import.meta.url)
const files = (readdirSync(root, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
  .filter(d => d.isFile() && d.name.endsWith('.tsx'))
  .map(d => `${(d as unknown as { parentPath?: string; path?: string }).parentPath ?? (d as unknown as { path: string }).path}/${d.name}`)

describe('ValueCard callers', () => {
  const calls = files.flatMap(f => [...readFileSync(f, 'utf8').matchAll(/<ValueCard\b[^>]*\/>/g)].map(m => ({ f: f.replace(/.*\/src\//, 'src/'), tag: m[0] })))
  it('finds the stock tab and the stock analysis screen', () => {
    expect(calls.map(c => c.f).sort()).toEqual(['src/components/analyze/LongTermSections.tsx', 'src/components/longterm/StockTab.tsx'])
  })
  it('each passes the growth the company can fund (sustain={sustainProp(m?.gs)})', () => {
    for (const c of calls) expect(c.tag, c.f).toContain('sustain={sustainProp(m?.gs)}')
  })
})
