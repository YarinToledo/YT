import { useEffect, useRef } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { useStore } from '../lib/store'
import { LangToggle, useT } from '../lib/i18n'
import Icon from './Icon'
import SystemStatus from './SystemStatus'
import TradingWordmark from './living/TradingWordmark'
import WorkspaceHeading from './living/WorkspaceHeading'
import HomeMasthead from './living/HomeMasthead'
import { loadErrorReason } from '../lib/loadState'
import { dateTime } from '../lib/format'
import { navSection, PRIMARY } from '../lib/navSection'

/**
 * Every page the shell knows. `label` is the full navigation name, `short` the bottom-bar name on phones,
 * `title` the one heading shown in the header. Pages that are not in PRIMARY are reached from "More" (/more);
 * /watch, /scanner and /hot also live inside /opportunities but keep their own URLs.
 */
export const PAGES = [
  { path: '/', label: 'My portfolio', short: 'My portfolio', title: 'My portfolio', ico: 'overview' },
  { path: '/plan', label: "Today's plan", short: 'Today', title: "Today's trading plan", ico: 'plan' },
  { path: '/long-term', label: 'Long-term plan', short: 'Long term', title: 'Long-term portfolio plan', ico: 'longterm' },
  { path: '/opportunities', label: 'Opportunities & watch', short: 'Opportunities', title: 'Opportunities & watch', ico: 'watch' },
  { path: '/analyze', label: 'Stock Analysis', short: 'Analysis', title: 'Stock Analysis', ico: 'analyze' },
  { path: '/more', label: 'More', short: 'More', title: 'More', ico: 'more' },
  { path: '/positions', label: 'Open Positions', short: 'Open Positions', title: 'Open Positions', ico: 'positions' },
  { path: '/journal', label: 'Trade Journal', short: 'Trade Journal', title: 'Trade Journal', ico: 'journal' },
  { path: '/watch', label: 'Market Watch', short: 'Market Watch', title: 'Market Watch', ico: 'watch' },
  { path: '/agents', label: 'Research Desk', short: 'Research Desk', title: 'Seven-specialist Research Desk', ico: 'research' },
  { path: '/scanner', label: 'Strategy Scanner', short: 'Strategy Scanner', title: 'Strategy Scanner', ico: 'hot' },
  { path: '/hot', label: 'Hot Stocks', short: 'Hot Stocks', title: 'Hot Stocks', ico: 'hot' },
  { path: '/research', label: 'Research', short: 'Research', title: 'Company Research', ico: 'research' },
  { path: '/risk', label: 'Risk Management', short: 'Risk Management', title: 'Risk Management', ico: 'risk' },
  { path: '/analytics', label: 'Analytics', short: 'Analytics', title: 'Analytics', ico: 'analytics' },
  { path: '/settings', label: 'Settings', short: 'Settings', title: 'Settings', ico: 'settings' },
] as const

const PRIMARY_PAGES = PRIMARY.map(path => PAGES.find(p => p.path === path)!)

/** My portfolio shows its own load card and stale-data note. Settings, Risk and Today's plan replace the whole page with the
 * "data did not load" card until the first load succeeds. The shell banner would repeat those. */
const OWN_LOAD_CARD = new Set(['/settings', '/risk', '/plan'])

function Brand() {
  return (
    <div className="brand ttt-brand">
      <TradingWordmark eager />
    </div>
  )
}

export default function Layout({ email }: { email: string | null }) {
  const { pathname, hash } = useLocation()
  const { toast, loading, error, hasData, loadedAt, retry, status } = useStore()
  const t = useT()
  const isHome = pathname === '/'
  const page = PAGES.find(p => p.path === pathname) ?? PAGES[0]
  const initials = email ? email.slice(0, 2) : 'DM'
  const section = navSection(pathname)
  // The active item comes from the section, not from exact URL matching: secondary pages mark "More", /watch, /scanner
  // and /hot mark "Opportunities & watch". (Plain Links: NavLink only sets aria-current when its own URL matches.)
  const navProps = (path: string, extra = '') => ({
    className: [extra, section === path ? 'active' : ''].filter(Boolean).join(' ') || undefined,
    'aria-current': section === path ? ('page' as const) : undefined,
  })

  const previousPath = useRef(pathname)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const changed = previousPath.current !== pathname
    previousPath.current = pathname
    if (hash || !changed) return
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [pathname, hash])

  return (
    <div className={`app ttt-shell${isHome ? ' ttt-home-shell' : ''}`}>
      <a className="skip-link" href="#workspace">{t('Skip to content')}</a>
      {!isHome && <aside className="sidebar">
        <Link className="workspace-brand-link" to="/" aria-label={t('Home')}><Brand /></Link>
        <nav className="nav primary-nav" aria-label={t('Main navigation')}>
          {PRIMARY_PAGES.map(p => (
            <Link key={p.path} to={p.path} {...navProps(p.path)}>
              <span className="ico"><Icon name={p.ico} /></span>{t(p.label)}
            </Link>
          ))}
        </nav>
        <nav className="nav side-more" aria-label={t('More')}>
          <Link to="/more" {...navProps('/more')}><span className="ico"><Icon name="more" /></span>{t('More')}</Link>
        </nav>
      </aside>}
      <main id="workspace" className="ttt-workspace" tabIndex={-1}>
        {isHome ? <HomeMasthead email={email} atPortfolio={hash === '#portfolio-detail' || hash === '#holdings'} /> : <header className="topbar">
          <WorkspaceHeading title={t(page.title)} icon={page.ico} headingRef={heading} />
          <div className="top-actions">
            {/* System status slot: the shared status component (service / TWS / market data) renders here. */}
            <SystemStatus compact />
            <LangToggle />
            <Link to="/more" {...navProps('/more', 'header-more')} aria-label={t('More')}><Icon name="more" size={20} /><span>{t('More')}</span></Link>
            <div className="avatar" title={email ?? t('Demo user')}>{initials}</div>
          </div>
        </header>}
        {error && pathname !== '/' && !(OWN_LOAD_CARD.has(pathname) && !hasData) && (
          <div className="risk-note load-banner" role="alert">
            {hasData && loadedAt != null ? t('The last refresh failed. Showing data loaded at {time}.', { time: dateTime(new Date(loadedAt).toISOString()) }) : t('Data did not load')}{' '}
            {t(loadErrorReason(error))}{' '}
            <button className="btn secondary sm" disabled={status === 'loading'} onClick={() => { retry() }}>{t('Try again')}</button>
            <details className="load-error-details"><summary className="subtle">{t('Details')}</summary><code dir="ltr">{error}</code></details>
          </div>
        )}
        {loading ? <div className="subtle">{t('Loading…')}</div> : <Outlet />}
      </main>
      <nav className="bottom-nav" aria-label={t('Main navigation')}>
        {PRIMARY_PAGES.map(p => (
          <Link key={p.path} to={p.path} {...navProps(p.path)}>
            <Icon name={p.ico} size={22} /><span>{t(p.short)}</span>
          </Link>
        ))}
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}
