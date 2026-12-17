import { describe, expect, it } from 'vitest'
import { BULL_BOX, BULL_OUTLINE, bullSvgPath, canUse3D, smoothOutline, type Pt } from './bullShape'

// The bull (redesign part B): one outline, drawn as an SVG on phones and extruded in 3D on wide screens.
const cross = (a: Pt, b: Pt, c: Pt, d: Pt) => {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0
}
/** Edges that cross each other (not counting neighbours, which share a point). */
const crossings = (pts: Pt[]) => {
  const n = pts.length, hits: number[][] = []
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue
    if (cross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) hits.push([i, j])
  }
  return hits
}
const area = (pts: Pt[]) => pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1] }, 0) / 2

describe('the bull outline', () => {
  const raw = BULL_OUTLINE.map(p => [p[0], p[1]] as Pt)
  const smooth = smoothOutline(BULL_OUTLINE)
  it('is one closed shape that never crosses itself, before and after smoothing', () => {
    expect(raw.length).toBeGreaterThan(40)
    expect(crossings(raw)).toEqual([])
    expect(crossings(smooth)).toEqual([])
  })
  it('stays in its box, and fills a good part of it', () => {
    for (const p of [...raw, ...smooth]) {
      expect(p[0]).toBeGreaterThanOrEqual(0); expect(p[0]).toBeLessThanOrEqual(BULL_BOX.w)
      expect(p[1]).toBeGreaterThanOrEqual(0); expect(p[1]).toBeLessThanOrEqual(BULL_BOX.h)
    }
    expect(Math.abs(area(smooth))).toBeGreaterThan(BULL_BOX.w * BULL_BOX.h * 0.35)
  })
  it('smoothing rounds the body but keeps the horn tip and the hooves sharp', () => {
    expect(smooth.length).toBeGreaterThan(raw.length * 2)
    for (const p of BULL_OUTLINE.filter(p => p[2])) expect(smooth).toContainEqual([p[0], p[1]])
    // The horn tip, the tail's tip and the eight corners of the four hooves, by name.
    expect(BULL_OUTLINE.filter(p => p[2]).map(p => `${p[0]},${p[1]}`)).toEqual(
      ['95,1', '80,61', '75,61', '64,61', '59,61', '35,61', '30,61', '16,60', '11,59', '1,33'])
    const round = BULL_OUTLINE.find(p => !p[2])!
    expect(smooth).not.toContainEqual([round[0], round[1]])
  })
  it('as an SVG path: one closed figure', () => {
    const d = bullSvgPath()
    expect(d.startsWith('M')).toBe(true)
    expect(d.endsWith('Z')).toBe(true)
    expect(d.match(/[ML]/g)!.length).toBe(smooth.length)
    expect(d).not.toMatch(/NaN|e-/)
  })
})

describe('when the 3D bull may load', () => {
  const ok = { wide: true, reducedMotion: false, webgl: true, saveData: false }
  it('only on a wide screen, with motion allowed, WebGL working and data not being saved', () => {
    expect(canUse3D(ok)).toBe(true)
    expect(canUse3D({ ...ok, wide: false })).toBe(false)
    expect(canUse3D({ ...ok, reducedMotion: true })).toBe(false)
    expect(canUse3D({ ...ok, webgl: false })).toBe(false)
    expect(canUse3D({ ...ok, saveData: true })).toBe(false)
  })
})
