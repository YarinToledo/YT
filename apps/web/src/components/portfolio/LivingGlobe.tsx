import { useEffect, useRef, useState } from 'react'
import { useLang } from '../../lib/i18n'
import rawPoints from './livingGlobeDots.json'
import TradingWordmark from '../living/TradingWordmark'

const RAD = Math.PI / 180
const ISRAEL = { lon: 34.78 * RAD, lat: 32.08 * RAD }
const TAU = Math.PI * 2
const xyz = (a: number, b: number) => [Math.cos(b * RAD) * Math.cos(a * RAD), Math.sin(b * RAD), Math.cos(b * RAD) * Math.sin(a * RAD)]
const points = rawPoints.map(([a, b, k]) => [...xyz(a, b), k])
const cities = [[34.78, 32.08], [-74, 40.7], [-.12, 51.5], [139.7, 35.7], [103.8, 1.3]].map(([a, b]) => xyz(a, b))
const grid = [
  ...Array.from({ length: 12 }, (_, i) => Array.from({ length: 61 }, (_, j) => xyz(i * 30 - 180, j * 3 - 90))),
  ...Array.from({ length: 5 }, (_, i) => Array.from({ length: 121 }, (_, j) => xyz(j * 3 - 180, i * 30 - 60))),
]
const limitLat = (v: number) => Math.max(-1.2, Math.min(1.2, v))

function paint(ctx: CanvasRenderingContext2D, w: number, h: number, dpr: number, lon: number, lat: number) {
  const cx = w / 2, cy = h / 2, r = Math.min(h * .43, w * .35)
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat)
  const project = ([x, y, z]: number[]) => {
    const a = x * cl + z * sl
    return [cx + r * (z * cl - x * sl), cy - r * (y * cp - a * sp), a * cp + y * sp]
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const glow = ctx.createRadialGradient(cx, cy, r * .45, cx, cy, r * 1.45)
  glow.addColorStop(0, '#bc60ff70')
  glow.addColorStop(.45, '#842dec55')
  glow.addColorStop(1, '#802aff00')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, TAU)
  ctx.clip()
  const sea = ctx.createRadialGradient(cx - r * .35, cy - r * .5, 0, cx, cy, r * 1.35)
  sea.addColorStop(0, '#442771')
  sea.addColorStop(.65, '#1b1039')
  sea.addColorStop(1, '#09071b')
  ctx.fillStyle = sea
  ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r)
  ctx.strokeStyle = '#bd8dff29'
  ctx.lineWidth = .65
  for (const line of grid) {
    ctx.beginPath()
    let visible = false
    for (const p of line) {
      const [x, y, d] = project(p)
      if (d < 0) { visible = false; continue }
      if (visible) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
      visible = true
    }
    ctx.stroke()
  }
  for (const p of points) {
    const [x, y, d] = project(p)
    if (d <= 0) continue
    ctx.fillStyle = p[3] > .94 ? `rgba(255,219,175,${.25 + d * .65})` : `rgba(192,128,255,${.12 + d * .74 * p[3]})`
    const size = p[3] > .94 ? 1.55 : 1.2
    ctx.fillRect(x, y, size, size)
  }
  cities.forEach((city, i) => {
    const [x, y, d] = project(city)
    if (d < .1) return
    ctx.beginPath()
    ctx.arc(x, y, i === 0 ? 3.2 : 2, 0, TAU)
    ctx.fillStyle = i === 0 ? '#fff' : '#e8b6ff'
    ctx.shadowColor = '#d04aff'
    ctx.shadowBlur = 10
    ctx.fill()
    ctx.shadowBlur = 0
    if (i === 0) {
      ctx.strokeStyle = '#e2a1ff'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.arc(x, y, 8, 0, TAU)
      ctx.stroke()
      ctx.font = "bold 10px Arial"
      ctx.fillText("ISRAEL", x + 12, y - 8)
    }
  })
  ctx.restore()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, TAU)
  ctx.strokeStyle = '#d0a1ff'
  ctx.lineWidth = 1.15
  ctx.shadowColor = '#b13cff'
  ctx.shadowBlur = 13
  ctx.stroke()
  ctx.shadowBlur = 0
  ctx.beginPath()
  ctx.ellipse(cx, cy, r * 1.44, r * .32, -.27, .12, Math.PI - .12)
  ctx.strokeStyle = '#b461ff89'
  ctx.stroke()
}

/** A geographical illustration only. Does not read account state, quotes, or model data. */
export default function LivingGlobe({ showWordmark = true }: { showWordmark?: boolean }) {
  const { lang } = useLang()
  const he = lang === 'he'
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const view = useRef({ ...ISRAEL })
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const draw = useRef(() => {})
  const [ready, setReady] = useState(false)
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let width = 0, height = 0, dpr = 1
    const render = () => { if (width && height) paint(ctx, width, height, dpr, view.current.lon, view.current.lat) }
    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      width = rect.width
      height = rect.height
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      render()
    }
    draw.current = render
    resize()
    setReady(true)
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    io.observe(canvas)
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => { if (motion.matches) setPaused(true) }
    motion.addEventListener('change', change)
    return () => {
      ro.disconnect()
      io.disconnect()
      motion.removeEventListener('change', change)
      draw.current = () => {}
    }
  }, [])

  useEffect(() => {
    if (!ready || paused || !visible) return
    let frame = 0
    let last = 0
    const animate = (time: number) => {
      // This illustration rotates slowly. Paint at up to 30 FPS even on high-refresh displays.
      if (!last) last = time
      const elapsed = time - last
      if (elapsed >= 32 && !drag.current) {
        view.current.lon = (view.current.lon + Math.min(50, elapsed) * .00008) % TAU
        draw.current()
        last = time
      }
      frame = requestAnimationFrame(animate)
    }
    const syncVisibility = () => {
      cancelAnimationFrame(frame)
      last = 0
      if (!document.hidden) frame = requestAnimationFrame(animate)
    }
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', syncVisibility)
    }
  }, [paused, ready, visible])

  const reset = () => {
    setPaused(true)
    view.current = { ...ISRAEL }
    draw.current()
  }
  return (
    <aside className="ttt-globe" aria-label={he ? 'גלובוס TTT' : 'TTT globe'}>
      {showWordmark && <TradingWordmark alt="" />}
      <div className="ttt-globe-stage">
        <div className="ttt-globe-tag" dir="ltr">GLOBAL NETWORK <b>TTT / 03</b></div>
        <canvas
          ref={canvasRef}
          tabIndex={ready ? 0 : undefined}
          aria-label={he ? 'גלובוס אינטראקטיבי. גררו או השתמשו בחצים כדי לסובב.' : 'Interactive globe. Drag or use the arrow keys to rotate.'}
          onPointerDown={(e) => {
            if (e.button !== 0 || drag.current) return
            drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
            e.currentTarget.setPointerCapture(e.pointerId)
            setPaused(true)
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (d?.id !== e.pointerId) return
            view.current.lon = (view.current.lon - (e.clientX - d.x) * .008) % TAU
            view.current.lat = limitLat(view.current.lat + (e.clientY - d.y) * .008)
            drag.current = { id: d.id, x: e.clientX, y: e.clientY }
            draw.current()
          }}
          onLostPointerCapture={(e) => { if (drag.current?.id === e.pointerId) drag.current = null }}
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
            e.preventDefault()
            setPaused(true)
            if (e.key === 'ArrowLeft') view.current.lon -= .15
            if (e.key === 'ArrowRight') view.current.lon += .15
            if (e.key === 'ArrowUp') view.current.lat = limitLat(view.current.lat + .15)
            if (e.key === 'ArrowDown') view.current.lat = limitLat(view.current.lat - .15)
            draw.current()
          }}
        />
      </div>
      <div className="ttt-globe-controls">
        <button type="button" disabled={!ready} onClick={reset}>{he ? 'מרכז ישראל' : 'Center on Israel'}</button>
        <button type="button" disabled={!ready} onClick={() => setPaused(p => !p)}>
          {paused ? (he ? 'הפעל סיבוב' : 'Play rotation') : (he ? 'השהה סיבוב' : 'Pause rotation')}
        </button>
      </div>
      <p>{he ? 'המחשה גאוגרפית בלבד, לא נתוני שוק' : 'Geographical illustration, not market data'}</p>
    </aside>
  )
}
