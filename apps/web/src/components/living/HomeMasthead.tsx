import { Appearance } from "./Appearance"
import type { Ref } from 'react'
import { Link } from 'react-router-dom'
import { LangToggle, useLang } from '../../lib/i18n'
import { PRIMARY } from '../../lib/navSection'
import Icon from '../Icon'
import SystemStatus from '../SystemStatus'

export default function HomeMasthead({ headingRef }: { headingRef: Ref<HTMLHeadingElement> }) {
  const { t, lang } = useLang()
  return (
    <>
      <header className="ttt-home-mast">
        <Link to="/" className="ttt-home-brand" aria-label={t('Home')} dir="ltr">
          <b aria-hidden="true">TTT</b><span>THE TRADING TEAM</span>
        </Link>
        <h1 className="ttt-home-sr" ref={headingRef} tabIndex={-1}>{t('Home')}</h1>
        <nav dir={lang === 'he' ? 'rtl' : 'ltr'} className="ttt-home-mainnav" aria-label={t('Main navigation')}>
          {PRIMARY.map(({ to, label, icon }) => (
            <Link to={to} key={to} aria-current={to === '/' ? 'page' : undefined}>
              <Icon name={icon} size={17} />{t(label)}
            </Link>
          ))}
        </nav>
        <div className="ttt-home-tools"><Appearance /><LangToggle /></div>
      </header>
      <div className="ttt-home-service"><SystemStatus compact /></div>
    </>
  )
}
