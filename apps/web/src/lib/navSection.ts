export const PORTFOLIO = '/#portfolio-detail'

export const PRIMARY = [
  { to: '/', label: 'Home', icon: 'overview' },
  { to: '/plan', label: 'Trading', icon: 'plan' },
  { to: '/journal', label: 'Journal', icon: 'journal' },
  { to: '/analyze', label: 'Research', icon: 'research' },
  { to: PORTFOLIO, label: 'My portfolio', icon: 'positions' },
  { to: '/more', label: 'Tools', icon: 'more' },
] as const

export type Section = typeof PRIMARY[number]['to']

export const WORKSPACE_LINKS = {
  '/plan': [
    { to: '/today', label: 'Today' },
    { to: '/plan', label: "Today's plan" },
    { to: '/opportunities', label: 'Opportunities & watch' },
    { to: '/forward-test', label: 'Forward test' },
    { to: '/risk', label: 'Risk Management' },
  ],
  '/journal': [],
  '/analyze': [
    { to: '/analyze', label: 'Stock Analysis' },
    { to: '/research', label: 'Company Research' },
    { to: '/agents', label: 'Research Desk' },
  ],
  [PORTFOLIO]: [
    { to: PORTFOLIO, label: 'Holdings' },
    { to: '/long-term', label: 'Long-term plan' },
    { to: '/analytics', label: 'Analytics' },
  ],
} as const

export function isPortfolioView(hash: string, search: string) {
  const params = new URLSearchParams(search)
  return hash === '#portfolio-detail' || hash === '#holdings' || hash === '#open-positions' || params.has('symbol') || params.has('buy')
}

/** Direct links for standalone tools inherit the workspace of their main screen. */
const PARENT_PAGE: Readonly<Record<string, string>> = {
  '/watch': '/opportunities',
  '/scanner': '/opportunities',
  '/hot': '/opportunities',
  '/positions': PORTFOLIO,
}

export function workspacePage(pathname: string, hash = '', search = '') {
  const path = pathname.replace(/\/+$/, '') || '/'
  if (path === '/' && isPortfolioView(hash, search)) return PORTFOLIO
  return PARENT_PAGE[path] ?? path
}

export function navSection(pathname: string, hash = '', search = ''): Section {
  const page = workspacePage(pathname, hash, search)
  if (page === '/') return '/'
  if (page === '/journal') return '/journal'
  if (WORKSPACE_LINKS['/plan'].some(link => link.to === page)) return '/plan'
  if (WORKSPACE_LINKS['/analyze'].some(link => link.to === page)) return '/analyze'
  if (WORKSPACE_LINKS[PORTFOLIO].some(link => link.to === page)) return PORTFOLIO
  return '/more'
}
