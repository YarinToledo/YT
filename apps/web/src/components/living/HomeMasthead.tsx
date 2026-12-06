import { Link } from 'react-router-dom'
import { LangToggle, useLang } from '../../lib/i18n'
import Icon from '../Icon'
import SystemStatus from '../SystemStatus'

const NAV = [
  ['/', 'Home', 'overview'],
  ['/#portfolio-detail', 'My portfolio', 'positions'],
  ['/analyze', 'Stock Analysis', 'analyze'],
  ['/research', 'Research', 'research'],
  ['/scanner', 'Strategy Scanner', 'hot'],
  ['/plan', 'Today', 'plan'],
] as const

/** The prototype's horizontal home navigation; other screens keep their established shell. */
export default function HomeMasthead({ email, atPortfolio }: { email: string | null; atPortfolio: boolean }) {
  const { t, lang } = useLang()
  return (
    <>
      <header className="ttt-home-mast">
        <Link to="/" className="ttt-home-brand" aria-label={t('Home')} dir="ltr">
          <b aria-hidden="true">TTT</b><span>THE TRADING TEAM</span>
        </Link>
        <h1 className="ttt-home-sr">{t('Home')}</h1>
        <nav dir={lang === 'he' ? 'rtl' : 'ltr'} className="ttt-home-mainnav" aria-label={t('Main navigation')}>
          {NAV.map(([to, label, icon]) => {
            const active = atPortfolio ? to === '/#portfolio-detail' : to === '/'
            return <Link to={to} key={to} aria-current={active ? 'page' : undefined}><Icon name={icon} size={17} />{t(label)}</Link>
          })}
        </nav>
        <div className="ttt-home-tools">
          <Link className="ttt-home-iconlink" to="/analyze" aria-label={t('Stock Analysis')}><Icon name="analyze" size={19} /></Link>
          <LangToggle />
          <Link className="ttt-home-iconlink" to="/more" aria-label={t('More')} title={t('More')}><Icon name="more" size={21} /></Link>
        </div>
      </header>
      <div className="ttt-home-service">
        <SystemStatus compact />
        <span className="avatar" title={email ?? t('Demo user')}>{email?.slice(0, 2) ?? 'DM'}</span>
      </div>
    </>
  )
}
