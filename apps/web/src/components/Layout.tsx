import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { isDemo } from '../lib/data'
import { loadHeartbeat, workerChip, type Heartbeat } from '../lib/sessionData'
import { useStore } from '../lib/store'
import { LangToggle, useT } from '../lib/i18n'
import Icon from './Icon'

export const PAGES = [
  { path: '/', label: 'My portfolio', title: 'My portfolio', ico: 'overview', group: 'WORKSPACE' },
  { path: '/plan', label: "Today's plan", title: "Today's trading plan", ico: 'plan', group: 'WORKSPACE' },
  { path: '/long-term', label: 'Long-term plan', title: 'Long-term portfolio plan', ico: 'analytics', group: 'WORKSPACE' },
  { path: '/positions', label: 'Open Positions', title: 'Open Positions', ico: 'positions', group: 'WORKSPACE' },
  { path: '/journal', label: 'Trade Journal', title: 'Trade Journal', ico: 'journal', group: 'WORKSPACE' },
  { path: '/watch', label: 'Market Watch', title: 'Market Watch', ico: 'watch', group: 'WORKSPACE' },
  { path: '/agents', label: 'Research Desk', title: 'Seven-specialist Research Desk', ico: 'research', group: 'WORKSPACE' },
  { path: '/scanner', label: 'Strategy Scanner', title: 'Strategy Scanner', ico: 'hot', group: 'WORKSPACE' },
  { path: '/hot', label: 'Hot Stocks', title: 'Hot Stocks', ico: 'hot', group: 'WORKSPACE' },
  { path: '/analyze', label: 'Stock Analysis', title: 'Stock Analysis', ico: 'analyze', group: 'WORKSPACE' },
  { path: '/research', label: 'Research', title: 'Company Research', ico: 'research', group: 'WORKSPACE' },
  { path: '/risk', label: 'Risk Management', title: 'Risk Management', ico: 'risk', group: 'MANAGEMENT' },
  { path: '/analytics', label: 'Analytics', title: 'Analytics', ico: 'analytics', group: 'MANAGEMENT' },
  { path: '/settings', label: 'Settings', title: 'Settings', ico: 'settings', group: 'MANAGEMENT' },
] as const

/** Always-visible links; the rest sit under "More tools". */
const PRIMARY: string[] = ['/', '/plan', '/long-term', '/journal', '/scanner', '/watch', '/analyze']

export function Brand() {
  const t = useT()
  return (
    <div className="brand">
      <img className="brand-mark" src="/logo-mark.png" alt="" width="40" height="40" />
      <div><div className="brand-name">TRADEPILOT</div><div className="brand-sub">{t('PERSONAL TRADING DESK')}</div></div>
    </div>
  )
}

/** The IBKR worker's newest heartbeat, re-read every minute (read-only; null in demo mode or without one). */
function useHeartbeat(): { hb: Heartbeat | null; now: number; loaded: boolean } {
  const [state, setState] = useState<{ hb: Heartbeat | null; now: number; loaded: boolean }>({ hb: null, now: Date.now(), loaded: false })
  useEffect(() => {
    if (isDemo) return
    let alive = true
    const tick = () => { loadHeartbeat().then(hb => { if (alive) setState({ hb, now: Date.now(), loaded: true }) }) }
    tick()
    const id = setInterval(tick, 60_000)
    return () => { alive = false; clearInterval(id) }
  }, [])
  return state
}

export default function Layout({ email }: { email: string | null }) {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const { toast, loading, error } = useStore()
  const t = useT()
  const page = PAGES.find(p => p.path === pathname) ?? PAGES[0]
  const initials = email ? email.slice(0, 2) : 'DM'
  const beat = useHeartbeat()
  const chip = isDemo || !beat.loaded ? null : workerChip(beat.hb, beat.now)
  // Same texts as the SessionBar's worker chip
  const status = isDemo ? t('DEMO DATA · STORED IN THIS BROWSER')
    : !chip ? t('Loading…')
      : chip.state === 'online' ? t('Worker online')
        : chip.state === 'offline' ? t('Worker offline for {min} min', { min: chip.ageMin ?? 0 })
          : chip.state === 'idle' ? t('Worker idle')
            : chip.state === 'disconnected' ? t('TWS disconnected')
              : t('No worker heartbeat')
  const dot = isDemo ? ' demo' : chip?.state === 'online' ? '' : ' demo'
  const bad = chip?.state === 'offline' || chip?.state === 'disconnected'

  return (
    <div className="app">
      <aside className={`sidebar${open ? ' open' : ''}`}>
        <Brand />
        <nav className="nav primary-nav" aria-label={t('Main navigation')}>
          {PAGES.filter(p => PRIMARY.includes(p.path)).map(p => (
            <NavLink key={p.path} to={p.path} end onClick={() => setOpen(false)}>
              <span className="ico"><Icon name={p.ico} /></span>{t(p.label)}
            </NavLink>
          ))}
        </nav>
        <div className="side-tools">
          <NavLink className="settings-link" to="/settings" onClick={() => setOpen(false)}><Icon name="settings" />{t('Settings')}</NavLink>
          <details className="advanced-nav"><summary>{t('More tools')}</summary><nav className="nav">
            {PAGES.filter(p => !PRIMARY.includes(p.path) && p.path !== '/settings').map(p => (
              <NavLink key={p.path} to={p.path} onClick={() => setOpen(false)}>{t(p.label)}</NavLink>
            ))}
          </nav></details>
        </div>
        <div className="side-bottom">
          {t('PERSONAL TRADING TERMINAL')}<br />
          <span className="ver">VERSION 0.2 · {isDemo ? t('DEMO MODE') : 'SUPABASE'}</span>
        </div>
      </aside>
      <div className={`scrim${open ? ' open' : ''}`} onClick={() => setOpen(false)} />
      <main>
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu" aria-label={t('Open menu')} onClick={() => setOpen(o => !o)}>☰</button>
            <div>
              <div className="eyebrow">TRADEPILOT / {t(page.label)}</div>
              <h1 className="page-title">{t(page.title)}</h1>
            </div>
          </div>
          <div className="top-actions">
            <div className="market-status">
              <span className={`live-dot${dot}`} style={bad ? { background: 'var(--red)', boxShadow: 'none' } : undefined} />
              {status}
            </div>
            <LangToggle />
            <div className="avatar" title={email ?? t('Demo user')}>{initials}</div>
          </div>
        </header>
        {error && <div className="risk-note danger" style={{ marginBottom: 16 }}>{t('Could not load data: {msg}', { msg: error })}</div>}
        {loading ? <div className="subtle">{t('Loading…')}</div> : <Outlet />}
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}
