/** The TTT bull (redesign part B): one side-on outline of a charging bull, head down, drawn for this site. The same
 * points are drawn as an SVG on phones and under reduced motion, and extruded into the chrome bull on wide screens. */

export type Pt = [number, number]
/** x, y in a 100 x 62 box (y down, as in SVG); true marks a point that stays sharp when the outline is smoothed. */
export type OutlinePt = [number, number, boolean?]

export const BULL_BOX = { w: 100, h: 62 }
const S = true

// Clockwise from the top of the tail: the back and hump, the horn, the lowered head, the legs, the rump and the tail.
export const BULL_OUTLINE: readonly OutlinePt[] = [
  [14, 15], [24, 12], [36, 11], [48, 9], [58, 5], [64, 4], [70, 7],
  [76, 12], [80, 15], [82, 13], [86, 8], [91, 3], [95, 1, S], [92, 6], [88, 13], [86, 17],
  [90, 22], [94, 30], [97, 37], [96, 41], [92, 43], [86, 41], [80, 39],
  [76, 42], [73, 46], [76, 52], [79, 58], [80, 61, S], [75, 61, S], [72, 54], [68, 49],
  [66, 53], [64, 61, S], [59, 61, S], [61, 52], [56, 47], [46, 47], [38, 46],
  [36, 52], [35, 61, S], [30, 61, S], [30, 52], [26, 46],
  [22, 52], [16, 60, S], [11, 59, S], [16, 50], [14, 42], [11, 34], [10, 25], [11, 19],
  [9, 20], [5, 24], [3, 29], [1, 33, S], [0, 28], [3, 21], [7, 16], [10, 13],
]

/** Corner cutting (Chaikin), twice: every point but the sharp ones becomes two, a quarter of the way to each
 * neighbour, so the body reads as one rounded form while the horn tip and the hooves keep their points. */
export function smoothOutline(pts: readonly OutlinePt[], rounds = 2): Pt[] {
  let cur: OutlinePt[] = pts.map(p => [p[0], p[1], p[2]])
  for (let r = 0; r < rounds; r++) {
    const next: OutlinePt[] = []
    const n = cur.length
    for (let i = 0; i < n; i++) {
      const p = cur[i], a = cur[(i + n - 1) % n], b = cur[(i + 1) % n]
      if (p[2]) { next.push(p); continue }
      next.push([0.75 * p[0] + 0.25 * a[0], 0.75 * p[1] + 0.25 * a[1]], [0.75 * p[0] + 0.25 * b[0], 0.75 * p[1] + 0.25 * b[1]])
    }
    cur = next
  }
  return cur.map(p => [p[0], p[1]])
}

const n2 = (v: number) => String(Math.round(v * 100) / 100)

/** The smoothed outline as one closed SVG path, in the 100 x 62 box. */
export function bullSvgPath(): string {
  return smoothOutline(BULL_OUTLINE).map((p, i) => `${i ? 'L' : 'M'}${n2(p[0])} ${n2(p[1])}`).join('') + 'Z'
}

/** The 3D bull loads only where it pays for itself: a wide screen, motion allowed, WebGL working, data not saved. */
export function canUse3D(env: { wide: boolean; reducedMotion: boolean; webgl: boolean; saveData: boolean }): boolean {
  return env.wide && !env.reducedMotion && env.webgl && !env.saveData
}
