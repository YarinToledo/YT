import {
  ACESFilmicToneMapping, ExtrudeGeometry, Group, IcosahedronGeometry, Mesh, MeshPhysicalMaterial, PerspectiveCamera,
  PMREMGenerator, Scene, Shape, SRGBColorSpace, WebGLRenderer, type BufferAttribute,
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { BULL_BOX, BULL_OUTLINE, smoothOutline } from '../../lib/bullShape'

/** The chrome bull (redesign part B): the site's bull outline, extruded with a deep rounded bevel, in a mirror-like
 * metal with an iridescent film, turning slowly with drops of the same metal floating around it. Loaded only by a
 * dynamic import from BullStage, on wide screens, so three.js stays out of the first download. */

/** The outline as a solid two units wide, centred on the origin. The bevel is deep and round and pulled inward by
 * its own width, so the silhouette stays the outline while the whole rim curves like poured chrome. */
export const BEVEL = { size: 0.045, thickness: 0.09, segments: 10 }
export function buildBullGeometry(): ExtrudeGeometry {
  const s = 2 / BULL_BOX.w
  const shape = new Shape()
  smoothOutline(BULL_OUTLINE).forEach(([x, y], i) => {
    const px = (x - BULL_BOX.w / 2) * s, py = (BULL_BOX.h / 2 - y) * s
    if (i) shape.lineTo(px, py); else shape.moveTo(px, py)
  })
  shape.closePath()
  const g = new ExtrudeGeometry(shape, {
    depth: 0.12, steps: 1, curveSegments: 1,
    bevelEnabled: true, bevelSize: BEVEL.size, bevelThickness: BEVEL.thickness, bevelOffset: -BEVEL.size, bevelSegments: BEVEL.segments,
  })
  g.center()
  g.computeBoundingBox()
  const w = g.boundingBox!.max.x - g.boundingBox!.min.x
  g.scale(2 / w, 2 / w, 2 / w)
  g.computeVertexNormals()
  domeFaces(g)
  return g
}

/** The front and back faces are flat, so they would mirror one colour. Leaning their normals outward from the middle
 * makes them reflect like a shallow dome, and the light slides across them as the bull turns. */
function domeFaces(g: ExtrudeGeometry, lean = 0.55): void {
  g.computeBoundingBox()
  const zmax = g.boundingBox!.max.z, zmin = g.boundingBox!.min.z
  const p = g.getAttribute('position'), nr = g.getAttribute('normal')
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i)
    const side = Math.abs(z - zmax) < 1e-5 ? 1 : Math.abs(z - zmin) < 1e-5 ? -1 : 0
    if (!side) continue
    const x = p.getX(i) * lean, y = p.getY(i) * lean, k = 1 / Math.hypot(x, y, 1)
    nr.setXYZ(i, x * k, y * k, side * k)
  }
  nr.needsUpdate = true
}

/** Mirror metal, tinted to the site's accent, with a thin iridescent film over it. */
export function bullMaterial(): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    color: 0x9aa4ff, metalness: 1, roughness: 0.1,
    iridescence: 1, iridescenceIOR: 1.7, iridescenceThicknessMinimum: 160, iridescenceThicknessMaximum: 760,
    clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 1.25,
  })
}

/** A drop's surface at time t: each point pushed in or out along its direction by at most `amp` of its distance. */
export function wobble(base: ArrayLike<number>, out: Float32Array, t: number, amp: number): void {
  for (let i = 0; i < base.length; i += 3) {
    const x = base[i], y = base[i + 1], z = base[i + 2]
    const n = 0.5 * Math.sin(2.1 * x + 1.7 * y + 1.1 * t) + 0.5 * Math.sin(2.4 * z + x - 0.8 * t)
    const k = 1 + amp * n
    out[i] = x * k; out[i + 1] = y * k; out[i + 2] = z * k
  }
}

const DROPS: readonly { at: [number, number, number]; r: number; phase: number }[] = [
  { at: [-1.35, 0.72, -0.4], r: 0.13, phase: 0 },
  { at: [1.3, 0.85, -0.2], r: 0.17, phase: 1.7 },
  { at: [-1.2, -0.75, 0.3], r: 0.1, phase: 3.2 },
  { at: [1.15, -0.8, 0.4], r: 0.08, phase: 4.4 },
  { at: [0.15, 1.05, -0.6], r: 0.07, phase: 5.6 },
]

/** Draws the bull into `host` until the returned function is called. `onReady` runs after the first frame. */
export function mountBull(host: HTMLElement, onReady: () => void): () => void {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = SRGBColorSpace
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.domElement.setAttribute('aria-hidden', 'true')
  host.appendChild(renderer.domElement)

  const scene = new Scene()
  const pmrem = new PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const env = pmrem.fromScene(room, 0.04)
  scene.environment = env.texture
  const camera = new PerspectiveCamera(28, 1, 0.1, 50)

  const mat = bullMaterial()
  const bull = new Mesh(buildBullGeometry(), mat)
  const group = new Group()
  group.add(bull)
  scene.add(group)
  const drops = DROPS.map(d => {
    const g = new IcosahedronGeometry(1, 4)
    const m = new Mesh(g, mat)
    m.scale.setScalar(d.r)
    m.position.set(...d.at)
    scene.add(m)
    return { mesh: m, geo: g, base: Float32Array.from(g.getAttribute('position').array), d }
  })

  const fit = () => {
    const w = host.clientWidth || 1, h = host.clientHeight || 1
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // The bull fills about two thirds of the frame's width, and its drops stay inside it at any width.
    const half = Math.tan((camera.fov * Math.PI) / 360)
    camera.position.set(0, 0.05, Math.max(1.0 / half, 1.5 / (half * camera.aspect)))
    camera.updateProjectionMatrix()
  }
  fit()
  const resize = new ResizeObserver(fit)
  resize.observe(host)

  let px = 0, py = 0, tx = 0, ty = 0
  const onMove = (e: PointerEvent) => { tx = (e.clientX / window.innerWidth) * 2 - 1; ty = (e.clientY / window.innerHeight) * 2 - 1 }
  window.addEventListener('pointermove', onMove, { passive: true })

  let ready = false
  const frame = (ms: number) => {
    const t = ms / 1000
    px += (tx - px) * 0.04; py += (ty - py) * 0.04
    group.rotation.y = Math.sin(t * 0.32) * 0.55 + px * 0.3
    group.rotation.x = py * 0.12
    group.position.y = Math.sin(t * 0.8) * 0.05
    for (const { mesh, geo, base, d } of drops) {
      const pos = geo.getAttribute('position') as BufferAttribute
      wobble(base, pos.array as Float32Array, t + d.phase, 0.12)
      pos.needsUpdate = true
      geo.computeVertexNormals()
      mesh.position.y = d.at[1] + Math.sin(t * 0.9 + d.phase) * 0.08
    }
    renderer.render(scene, camera)
    if (!ready) { ready = true; onReady() }
  }
  // Draw only while the stage is on screen.
  const seen = new IntersectionObserver(([e]) => renderer.setAnimationLoop(e?.isIntersecting ? frame : null))
  seen.observe(host)

  return () => {
    renderer.setAnimationLoop(null)
    seen.disconnect(); resize.disconnect()
    window.removeEventListener('pointermove', onMove)
    bull.geometry.dispose()
    for (const { geo } of drops) geo.dispose()
    mat.dispose(); env.dispose(); pmrem.dispose(); room.dispose()
    renderer.dispose()
    renderer.domElement.remove()
  }
}
