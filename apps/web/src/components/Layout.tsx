import { useEffect, useRef } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { useStore } from '../lib/store'
import { LangToggle, useT } from '../lib/i18n'
import Icon from './Icon'
import SystemStatus from './SystemStatus'
import TradingWordmark from './living/TradingWordmark'
import WorkspaceHeading from './living/WorkspaceHeading'
import { BOARD_LINKS, BoardHeader, BoardHero, boardNavRoute, boardScene } from './living/BoardMasthead'
import HomeMasthead from './living/HomeMasthead'
import { loadErrorReason } from '../lib/loadState'
import { dateTime } from '../lib/format'
import { navSection, PORTFOLIO, PRIMARY, WORKSPACE_LINKS, workspacePage } from '../lib/navSection'

const PAGES = [
  { path: '/', title: 'My portfolio', ico: 'overview' },
  { path: '/today', title: 'Today', ico: 'plan' },
  { path: '/plan', title: "Today's trading plan", ico: 'plan' },
  { path: '/long-term', title: 'Long-term portfolio plan', ico: 'longterm' },
  { path: '/opportunities', title: 'Opportunities & watch', ico: 'watch' },
  { path: '/analyze', title: 'Stock Analysis', ico: 'analyze' },
  { path: '/more', title: 'Tools', ico: 'more' },
  { path: '/positions', title: 'Open Positions', ico: 'positions' },
  { path: '/journal', title: 'Trade Journal', ico: 'journal' },
  { path: '/forward-test', title: 'Forward test', ico: 'analytics' },
  { path: '/watch', title: 'Market Watch', ico: 'watch' },
  { path: '/agents', title: 'Seven-specialist Research Desk', ico: 'research' },
  { path: '/hot', title: 'Hot Stocks', ico: 'hot' },
  { path: '/research', title: 'Company Research', ico: 'research' },
  { path: '/risk', title: 'Risk Management', ico: 'risk' },
  { path: '/analytics', title: 'Analytics', ico: 'analytics' },
  { path: '/settings', title: 'Settings', ico: 'settings' },
  { path: '/alerts', title: 'Alerts sent', ico: 'plan' },
] as const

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
  const { pathname, hash, search } = useLocation()
  const { toast, loading, error, hasData, loadedAt, retry, status } = useStore()
  const t = useT()
  const section = navSection(pathname, hash, search)
  const current = workspacePage(pathname, hash, search)
  const scene = boardScene(current)
  const isHome = section === '/'
  const page = PAGES.find(p => p.path === pathname) ?? PAGES[0]
  const contextLinks = section === '/' || section === '/more' ? [] : WORKSPACE_LINKS[section]
  const navProps = (to: string) => ({
    className: section === to ? 'active' : undefined,
    'aria-current': section === to ? (to === current ? 'page' as const : 'location' as const) : undefined,
  })

  const screen = pathname === '/' && section === PORTFOLIO ? PORTFOLIO : pathname
  const previousScreen = useRef({ screen, hash })
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const previous = previousScreen.current
    previousScreen.current = { screen, hash }
    const returningToPortfolio = hash === '#portfolio-detail' && ['#holdings', '#open-positions'].includes(previous.hash)
    if (!returningToPortfolio && (previous.screen === screen || (hash && hash !== '#portfolio-detail'))) return
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [screen, hash])

  return (
    <div className={`app ttt-shell${isHome ? ' ttt-home-shell' : scene ? ' ttt-board-shell' : ''}`}>
      <a className="skip-link" href="#workspace">{t('Skip to content')}</a>
      {scene && <BoardHeader current={current}>
        <SystemStatus compact /><LangToggle />
        <div className="avatar" title={email ?? t('Demo user')}>{email ? email.slice(0, 2) : 'DM'}</div>
      </BoardHeader>}
      {!isHome && <aside className="sidebar">
        {!scene && <Link className="workspace-brand-link" to="/" aria-label={t('Home')}><Brand /></Link>}
        <nav className="nav primary-nav" aria-label={t('Main navigation')}>
          {(scene ? BOARD_LINKS : PRIMARY).map(({ to, label, icon }) => (
            <Link key={to} to={to} {...(scene ? { className: boardNavRoute(to) === current ? 'active' : undefined, 'aria-current': boardNavRoute(to) === current ? 'page' as const : undefined } : navProps(to))}>
              <span className="ico"><Icon name={icon} /></span>{t(label)}
            </Link>
          ))}
          {scene && <Link to="/more"><span className="ico"><Icon name="more" /></span>{t('Tools')}</Link>}
        </nav>
      </aside>}
      <main id="workspace" className="ttt-workspace" tabIndex={-1}>
        {isHome ? <HomeMasthead headingRef={heading} /> : scene ? <BoardHero scene={scene} title={current === '/opportunities' && new URLSearchParams(search).get('src') === 'scan' ? t('Strategy Scanner') : t(page.title)} headingRef={heading}/> : <header className="topbar">
          <WorkspaceHeading title={t(page.title)} icon={page.ico} headingRef={heading} />
          <div className="top-actions">
            {/* System status slot: the shared status component (service / TWS / market data) renders here. */}
            <SystemStatus compact />
            <LangToggle />
            <div className="avatar" title={email ?? t('Demo user')}>{email ? email.slice(0, 2) : 'DM'}</div>
          </div>
        </header>}
        {contextLinks.length > 0 && (
          <nav className="workspace-context-nav" aria-label={t('Workspace pages')}>
            {contextLinks.map(({ to, label }) => (
              <Link to={to} key={to} aria-current={current === to ? 'page' : undefined}>{t(label)}</Link>
            ))}
          </nav>
        )}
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
        {PRIMARY.map(({ to, label, icon }) => (
          <Link key={to} to={to} {...navProps(to)}>
            <Icon name={icon} size={22} /><span>{t(label)}</span>
          </Link>
        ))}
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}
