import type { Ref } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../../lib/i18n'
import { PORTFOLIO } from '../../lib/navSection'
import Icon from '../Icon'

export const BOARD_LINKS = [
  { to: '/', label: 'Home', icon: 'overview' },
  { to: '/opportunities?src=scan', label: 'Strategy Scanner', icon: 'watch' },
  { to: '/research', label: 'Company Research', icon: 'research' },
  { to: '/analyze', label: 'Stock Analysis', icon: 'analyze' },
  { to: '/journal', label: 'Trade Journal', icon: 'journal' },
  { to: '/plan', label: "Today's plan", icon: 'plan' },
  { to: PORTFOLIO, label: 'My portfolio', icon: 'positions' },
] as const

const SCENES: Record<string, { art: string; en: string; he: string }> = {
  '/opportunities': { art: 'scanner', en: 'Strategy filters, market signals, and results in one view.', he: 'מסנני אסטרטגיה, איתותי שוק ותוצאות במסך אחד.' },
  '/research': { art: 'research', en: 'Evidence, sources, and the investment thesis.', he: 'ראיות, מקורות ותזת ההשקעה.' },
  '/analyze': { art: 'analysis', en: 'Price action, fundamentals, and the context behind them.', he: 'תנועת המחיר, נתוני החברה וההקשר שמאחוריהם.' },
  '/journal': { art: 'journal', en: 'Review trades and learn from your results.', he: 'סקירת העסקאות ולמידה מהתוצאות שלך.' },
  '/plan': { art: 'plan', en: 'Session priorities, entries, and risk checks.', he: 'סדר העדיפויות ליום המסחר, כניסות ובדיקות סיכון.' },
  [PORTFOLIO]: { art: 'portfolio', en: 'Holdings, allocation, and performance.', he: 'החזקות, חלוקת התיק וביצועים.' },
}

export const boardScene = (route: string) => SCENES[route] ?? null
export const boardNavRoute = (to: string) => to.split('?')[0]

export function BoardHeader({ current, children }: { current: string; children: React.ReactNode }) {
  const { t } = useLang()
  return <header className="board-top">
    <Link className="board-lockup" aria-label={t('Home')} to="/" dir="ltr">
      <b>TTT</b><span>THE TRADING TEAM</span>
    </Link>
    <nav className="board-top-nav" aria-label={t('Main navigation')}>
      {BOARD_LINKS.map(({ to, label, icon }) => <Link key={to} to={to} aria-current={boardNavRoute(to) === current ? 'page' : undefined}>
        <Icon name={icon} size={15}/>{t(label)}
      </Link>)}
    </nav>
    <div className="top-actions">{children}</div>
  </header>
}

export function BoardHero({ scene, title, headingRef }: { scene: NonNullable<ReturnType<typeof boardScene>>; title: string; headingRef: Ref<HTMLHeadingElement> }) {
  const { lang } = useLang()
  return <div className="board-hero" data-scene={scene.art}>
    <div aria-hidden="true" className="board-art" />
    <div className="board-title"><h1 className="page-title" ref={headingRef} tabIndex={-1}>{title}</h1><p>{lang === 'he' ? scene.he : scene.en}</p></div>
  </div>
}
