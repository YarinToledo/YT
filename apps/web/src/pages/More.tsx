import { Link } from 'react-router-dom'
import { useT } from '../lib/i18n'
import Icon from '../components/Icon'
import SystemStatus from '../components/SystemStatus'

/** "More": the secondary area. A plain grouped list of the pages that are not in the primary navigation. */
type Item = { to: string; label: string; desc: string; ico: string }
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Settings and data',
    items: [
      { to: '/settings', label: 'Settings', desc: 'Starting capital, fractional shares and sign-out.', ico: 'settings' },
      { to: '/settings#data', label: 'Data & backups', desc: 'Export trades as CSV or download a full JSON backup.', ico: 'journal' },
    ],
  },
  {
    title: 'Trading tools',
    items: [
      { to: '/watch', label: 'Watchlist', desc: 'Screen and monitor stocks', ico: 'watch' },
      { to: '/opportunities?src=scan', label: 'Strategy Scanner', desc: 'Strategy scans by source.', ico: 'hot' },
      { to: '/hot', label: 'Hot Stocks', desc: 'Unusual activity and saved scans.', ico: 'analytics' },
      { to: '/journal', label: 'Trade Journal', desc: 'Every trade you recorded, open and closed.', ico: 'journal' },
      { to: '/risk', label: 'Risk Management', desc: 'Risk limits and position-size rules.', ico: 'risk' },
      { to: '/alerts', label: 'Alerts sent', desc: 'Telegram alerts from Today’s plan, the watchdog state.', ico: 'plan' },
    ],
  },
  {
    title: 'Portfolio tools',
    items: [
      { to: '/positions', label: 'Open Positions', desc: 'Open and planned trades, with close and edit.', ico: 'positions' },
      { to: '/analytics', label: 'Analytics', desc: 'How your closed trades performed.', ico: 'analytics' },
      { to: '/long-term', label: 'Long-term plan', desc: 'Holdings and performance', ico: 'longterm' },
    ],
  },
  {
    title: 'Advanced research tools',
    items: [
      { to: '/agents', label: 'Research Desk', desc: 'Strategy tester, portfolio risk and journal review.', ico: 'research' },
      { to: '/research', label: 'Company Research', desc: 'Company search, reported figures and your decision rules.', ico: 'research' },
      { to: '/analyze?lens=news', label: 'Events and reports', desc: 'Financial reports and events', ico: 'journal' },
      { to: '/research?tab=principles', label: 'Learning', desc: 'Knowledge and research tools', ico: 'research' },
    ],
  },
]

export default function More() {
  const t = useT()
  return (
    <div className="more-page">
      {GROUPS.map((g, i) => (
        <section key={g.title} className="more-group" aria-labelledby={`more-group-${i}`}>
          <h2 className="more-group-title" id={`more-group-${i}`}>{t(g.title)}</h2>
          <ul className="more-list">
            {g.items.map(it => (
              <li key={it.to}>
                <Link to={it.to} className="more-link">
                  <span className="more-ico"><Icon name={it.ico} /></span>
                  <span className="more-copy"><b>{t(it.label)}</b><small>{t(it.desc)}</small></span>
                  <span className="more-chev" aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section className="more-group" aria-labelledby="more-system">
        <h2 className="more-group-title" id="more-system">{t('System status')}</h2>
        <div className="card more-status"><SystemStatus /></div>
      </section>
    </div>
  )
}
