import { useEffect, useRef, useState } from 'react'
import { BULL_BOX, bullSvgPath, canUse3D } from '../../lib/bullShape'

const D = bullSvgPath()

/** What the browser offers, read once on the client. Creating a WebGL context is the only sure test of it. */
function readEnv() {
  const mq = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches
  let webgl = false
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null
    webgl = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch { webgl = false }
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return { wide: mq('(min-width: 761px)'), reducedMotion: mq('(prefers-reduced-motion: reduce)'), webgl, saveData: !!conn?.saveData }
}

/** The hero's stage: the bull as an iridescent SVG at once, everywhere; on wide screens, with motion allowed, the chrome
 * bull in 3D takes its place once its first frame is drawn. Decoration only, so hidden from screen readers. */
export default function BullStage() {
  const host = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(false)

  useEffect(() => {
    if (!canUse3D(readEnv())) return
    let stop: (() => void) | null = null
    let gone = false
    import('./bullScene')
      .then(m => { if (!gone && host.current) stop = m.mountBull(host.current, () => setLive(true)) })
      .catch(() => { /* the SVG bull stays */ })
    return () => { gone = true; stop?.() }
  }, [])

  return (
    <div className={`ttt-stage${live ? ' is-3d' : ''}`} aria-hidden="true">
      <svg className="ttt-bull" viewBox={`-2 -2 ${BULL_BOX.w + 4} ${BULL_BOX.h + 4}`} focusable="false">
        <defs>
          <linearGradient id="ttt-bull-fill" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#3a2fb8" />
            <stop offset="0.22" stopColor="#5b6cff" />
            <stop offset="0.42" stopColor="#b07bff" />
            <stop offset="0.58" stopColor="#6ee7ff" />
            <stop offset="0.76" stopColor="#8f5cff" />
            <stop offset="1" stopColor="#2b2fd9" />
          </linearGradient>
          <radialGradient id="ttt-bull-shine" cx="0.62" cy="0.18" r="0.55">
            <stop offset="0" stopColor="#fff" stopOpacity="0.75" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <path d={D} fill="url(#ttt-bull-fill)" />
        <path d={D} fill="url(#ttt-bull-shine)" stroke="#dfe3ff" strokeOpacity="0.55" strokeWidth="0.5" />
      </svg>
      <span className="ttt-blob b1" /><span className="ttt-blob b2" /><span className="ttt-blob b3" /><span className="ttt-blob b4" />
      <div ref={host} className="ttt-bull-3d" />
    </div>
  )
}
