import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { buildId, CHECK_EVERY_MS, CHECK_GAP_MS, mayReload } from '../lib/appUpdate'
import { useT } from '../lib/i18n'

// Read once at startup: lazy pages add their own /assets/ links to <head> later.
const CURRENT = buildId(document.documentElement.outerHTML)
const TRIED_KEY = 'ttt-reloaded-for'

async function liveBuild(): Promise<string | null> {
  try {
    const r = await fetch('/', { cache: 'no-store', credentials: 'same-origin' })
    return r.ok ? buildId(await r.text()) : null
  } catch { return null }                                    // offline: try again at the next check
}

/** Remembers the build before reloading for it. False when it was already tried or cannot be remembered. */
function firstTry(build: string): boolean {
  try {
    if (sessionStorage.getItem(TRIED_KEY) === build) return false
    sessionStorage.setItem(TRIED_KEY, build)
    return true
  } catch { return false }
}
function alreadyTried(build: string): boolean {
  try { return sessionStorage.getItem(TRIED_KEY) === build } catch { return true }
}

/** Moves an open page to a newer build: by itself when idle, otherwise through a notice with a Refresh button. */
export default function UpdateWatcher() {
  const t = useT()
  const { pathname } = useLocation()
  const [next, setNext] = useState<string | null>(null)
  const typed = useRef(false)
  const lastActive = useRef(Date.now())
  useEffect(() => { typed.current = false }, [pathname])     // leaving a page already dropped what was typed in it

  useEffect(() => {
    if (!CURRENT) return
    let lastCheck = Date.now()
    let pending: string | null = null
    const step = () => {
      if (!pending) return
      const ok = mayReload({
        typed: typed.current,
        dialogOpen: !!document.querySelector('[role="dialog"]'),
        idleMs: Date.now() - lastActive.current,
        alreadyTried: alreadyTried(pending),
      })
      if (ok && firstTry(pending)) window.location.reload()
    }
    const check = async () => {
      lastCheck = Date.now()
      const live = await liveBuild()
      if (!live) return
      pending = live === CURRENT ? null : live               // back to null after a rollback to this build
      setNext(pending)
      step()
    }
    const tick = window.setInterval(() => {
      if (Date.now() - lastCheck >= CHECK_EVERY_MS) void check()
      else step()
    }, 15_000)
    const onReturn = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck >= CHECK_GAP_MS) void check()
    }
    // A page not opened yet can fail to load once its file was replaced by a newer build.
    const onMissingChunk = async () => {
      const live = await liveBuild()
      if (live && live !== CURRENT && firstTry(live)) window.location.reload()
    }
    const onActive = () => { lastActive.current = Date.now() }
    const onTyped = () => { typed.current = true; onActive() }
    const active = ['pointerdown', 'keydown', 'wheel', 'scroll', 'touchmove'] as const
    const opts = { capture: true, passive: true }
    active.forEach(e => window.addEventListener(e, onActive, opts))
    window.addEventListener('input', onTyped, opts)
    window.addEventListener('change', onTyped, opts)
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('vite:preloadError', onMissingChunk)
    return () => {
      window.clearInterval(tick)
      active.forEach(e => window.removeEventListener(e, onActive, opts))
      window.removeEventListener('input', onTyped, opts)
      window.removeEventListener('change', onTyped, opts)
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('vite:preloadError', onMissingChunk)
    }
  }, [])

  if (!next) return null
  return (
    <div className="toast update-note" role="status">
      <span>{t('A new version is available.')}</span>
      <button type="button" className="btn" onClick={() => window.location.reload()}>{t('Refresh')}</button>
    </div>
  )
}
