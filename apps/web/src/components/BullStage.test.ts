import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BULL_BOX, bullSvgPath } from '../lib/bullShape'
import BullStage from './living/BullStage'
import { BEVEL, buildBullGeometry, bullMaterial, wobble } from './living/bullScene'

// The hero's stage (redesign part B): the bull as an SVG first, and the 3D bull only after it, on wide screens.
describe('the stage, before any script runs', () => {
  const out = renderToStaticMarkup(h(BullStage))
  it('is decoration only, hidden from screen readers', () => {
    expect(out).toMatch(/^<div class="ttt-stage" aria-hidden="true">/)
  })
  it('draws the bull as an SVG with the same outline as the 3D one, and no canvas yet', () => {
    expect(out).toContain('class="ttt-bull"')
    expect(out).toContain(`<path d="${bullSvgPath()}" fill="url(#ttt-bull-fill)">`)
    expect(out.split(`d="${bullSvgPath()}"`).length - 1).toBe(2)
    expect(out).not.toContain('<canvas')
    expect(out).not.toContain('ttt-orb')
  })
})

describe('the 3D bull', () => {
  it('is centred and finite, so it turns in place', () => {
    const g = buildBullGeometry()
    g.computeBoundingBox()
    const b = g.boundingBox!
    for (const v of [b.min.x + b.max.x, b.min.y + b.max.y, b.min.z + b.max.z]) expect(Math.abs(v)).toBeLessThan(0.02)
    expect(b.max.x - b.min.x).toBeCloseTo(2, 1)
    expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true)
  })
  it('keeps the outline as its silhouette, with a deep rounded rim front and back', () => {
    const g = buildBullGeometry()
    g.computeBoundingBox()
    const b = g.boundingBox!
    // Two units wide and as tall as the outline's box in proportion: the inward bevel adds nothing outside it.
    expect(b.max.y - b.min.y).toBeCloseTo(2 * (BULL_BOX.h - 1) / BULL_BOX.w, 1)
    // The rim is a curve, not a flat edge: many distinct depths between the side wall and the face.
    const z = g.getAttribute('position').array
    const depths = new Set<number>()
    for (let i = 2; i < z.length; i += 3) depths.add(Math.round(z[i] * 1e4))
    expect(depths.size).toBeGreaterThanOrEqual(2 * BEVEL.segments)
    expect(b.max.z - b.min.z).toBeGreaterThan(0.25)
  })
  it('the flat faces reflect like a shallow dome: their normals face the viewer and lean outward from the middle', () => {
    const g = buildBullGeometry()
    g.computeBoundingBox()
    const zmax = g.boundingBox!.max.z
    const p = g.getAttribute('position').array, nr = g.getAttribute('normal').array
    let n = 0, leanOut = 0
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 2] - zmax) > 1e-5) continue
      n++
      expect(nr[i + 2]).toBeGreaterThan(0.6)
      if (p[i] * nr[i] + p[i + 1] * nr[i + 1] > 0) leanOut++
    }
    expect(n).toBeGreaterThan(50)
    expect(leanOut / n).toBeGreaterThan(0.9)
  })
  it('is chrome with an iridescent film, like the brief', () => {
    const m = bullMaterial()
    expect(m.metalness).toBe(1)
    expect(m.roughness).toBeLessThanOrEqual(0.25)
    expect(m.iridescence).toBe(1)
    expect(m.clearcoat).toBeGreaterThan(0)
  })
  it('the drops wobble within their size and come back to it', () => {
    const base = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1])
    const out = new Float32Array(9)
    for (const t of [0, 0.7, 3.1, 12]) {
      wobble(base, out, t, 0.12)
      for (let i = 0; i < 9; i += 3) {
        const r = Math.hypot(out[i], out[i + 1], out[i + 2])
        expect(r).toBeGreaterThanOrEqual(0.88 - 1e-6); expect(r).toBeLessThanOrEqual(1.12 + 1e-6)
      }
    }
    wobble(base, out, 0, 0)
    expect([...out]).toEqual([...base])
  })
})

describe('the wiring', () => {
  const src = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
  const files = (d: string): string[] => readdirSync(d).flatMap(f => {
    const p = join(d, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) ? [p] : []
  })
  it('three.js is imported by the scene file alone, and the scene only by a dynamic import', () => {
    const three = files(src).filter(f => /from 'three(\/[^']*)?'/.test(readFileSync(f, 'utf8')))
    expect(three.map(f => f.slice(src.length + 1))).toEqual(['components/living/bullScene.ts'])
    const stage = readFileSync(join(src, 'components/living/BullStage.tsx'), 'utf8')
    expect(stage).toMatch(/import\('\.\/bullScene'\)/)
    expect(stage).not.toMatch(/^import .*'\.\/bullScene'/m)
  })
  it('the hero shows the stage', () => {
    expect(readFileSync(join(src, 'components/living/HomeHero.tsx'), 'utf8')).toContain('<BullStage />')
  })
})
