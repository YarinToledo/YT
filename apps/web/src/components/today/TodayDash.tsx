import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ltr, pct, px, signedMoney } from '../../lib/format'
import { useT } from '../../lib/i18n'
import { miniPlans } from '../../lib/mini'
import type { PlanView } from '../../lib/sessionData'
import { barHeights, sparkPath, type GreetingKey, type WeekBar } from '../../lib/todayDash'
import Icon from '../Icon'
import { STATUS_LABEL } from '../PlanRow'

/** The /today dashboard pieces (redesign C1, after Yarin's reference: a dark dashboard of glowing glass cards). Views
 * only: the page passes the numbers in. Every number is the app's own; a missing one reads "Not loaded", and a tile
 * with no series draws no line. */

export const NOT_ADVICE = 'Rule check from the lessons, not a recommendation'
export const TAGLINE = 'Plan · Check · Trade · Learn'
export const DASH_KEYS: readonly string[] = [
  'Good morning', 'Good afternoon', 'Good evening', 'Good night', 'The Trading Team', "Today's focus", 'Trades opened of {max} allowed',
  'Quick links', 'Today', 'Plan', 'Journal', 'Risk', 'Plans today', 'Trades opened today', 'Net P&L', 'Win rate', 'Not loaded',
  'All', 'Triggered', 'Waiting', 'No plan rows here.', 'Open risk used',
  'This week', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Full plan', 'Every row, entry, stop and target for today.',
  'Open the full plan', 'Last {n} closed trades', 'P&L, last 14 days', 'Trades per day this week', NOT_ADVICE, TAGLINE,
]

/** A line with a soft fill under it, cyan to violet. */
export function Spark({ values }: { values: readonly number[] | null }) {
  const id = useId().replace(/:/g, '')
  const d = values ? sparkPath(values, 100, 28) : null
  if (!d) return null
  return (
    <svg className="dash-spark" viewBox="-2 -2 104 34" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}s`} x1="0" x2="1"><stop offset="0" stopColor="#5ee0ff" /><stop offset="1" stopColor="#a66bff" /></linearGradient>
        <linearGradient id={`${id}f`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#7d89ff" stopOpacity=".35" /><stop offset="1" stopColor="#7d89ff" stopOpacity="0" /></linearGradient>
      </defs>
      <path d={`${d} L100,30 L0,30 Z`} fill={`url(#${id}f)`} />
      <path d={d} fill="none" stroke={`url(#${id}s)`} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** Small rising bars; a loss is drawn in red. */
export function Bars({ values }: { values: readonly number[] | null }) {
  if (!values || values.length === 0) return null
  return (
    <span className="dash-bars" aria-hidden="true">
      {barHeights(values, 26).map((b, i) => <i key={i} className={b.up ? undefined : 'down'} style={{ height: `${b.h}px` }} />)}
    </span>
  )
}

/** A gradient ring for a share between 0 and 1. */
export function Ring({ share, children }: { share: number | null; children: ReactNode }) {
  const id = useId().replace(/:/g, '')
  const r = 42, c = 2 * Math.PI * r
  return (
    <div className="dash-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs><linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#5ee0ff" /><stop offset="1" stopColor="#a66bff" /></linearGradient></defs>
        <circle cx="50" cy="50" r={r} className="dash-ring-track" />
        {share != null && share > 0 && (
          <circle cx="50" cy="50" r={r} className="dash-ring-arc" stroke={`url(#${id}r)`}
            strokeDasharray={`${(share * c).toFixed(2)} ${c.toFixed(2)}`} transform="rotate(-90 50 50)" />
        )}
      </svg>
      <div className="dash-ring-copy">{children}</div>
    </div>
  )
}

const QUICK = [
  { to: '/today', label: 'Today', icon: 'overview' },
  { to: '/plan', label: 'Plan', icon: 'plan' },
  { to: '/journal', label: 'Journal', icon: 'journal' },
  { to: '/risk', label: 'Risk', icon: 'risk' },
] as const

/** The opening: a greeting, the rule-check line, today's focus (trades opened against the lesson's daily allowance),
 * the TTT lockup, and a column of quick links. */
export function DashHero({ greeting, focus, stage }: { greeting: GreetingKey; focus: { done: number; max: number } | null; stage: ReactNode }) {
  const t = useT()
  const share = focus ? Math.min(1, focus.done / focus.max) : 0
  return (
    <section className="dash-hero" aria-labelledby="dash-hello">
      <div className="dash-hero-copy">
        <p className="dash-tagline">{t(TAGLINE)}</p>
        <h2 id="dash-hello" className="dash-hello"><span>{t(greeting)},</span><b>{t('The Trading Team')} <i aria-hidden="true">✦</i></b></h2>
        <p className="dash-quote">{t(NOT_ADVICE)}</p>
        <div className="dash-focus">
          <p className="dash-focus-title"><span className="dash-ico"><Icon name="risk" size={16} /></span>{t("Today's focus")}</p>
          {focus ? <>
            <p className="dash-focus-text">{t('Trades opened of {max} allowed', { max: ltr(String(focus.max)) })}</p>
            <div className="dash-progress"><span className="dash-progress-bar"><i style={{ width: `${(share * 100).toFixed(0)}%` }} /></span><b dir="ltr">{focus.done} / {focus.max}</b></div>
          </> : <p className="dash-focus-text subtle">{t('Not loaded')}</p>}
        </div>
      </div>
      <div className="dash-stage">{stage}</div>
      <nav className="dash-quick" aria-label={t('Quick links')}>
        {QUICK.map(q => <Link key={q.to} to={q.to}><span className="dash-ico"><Icon name={q.icon} size={16} /></span>{t(q.label)}</Link>)}
      </nav>
    </section>
  )
}

export interface KpiProps {
  plans: number | null
  tradesToday: number | null
  net: number | null
  winRate: number | null
  wave: number[] | null
  results: number[] | null
  /** Trades opened on each session day of this week, Monday first; null when the account did not load. */
  weekTrades?: number[] | null
}

/** Four number tiles: icon, value, label, and a line or bars where the journal has a series. */
export function KpiTiles({ plans, tradesToday, net, winRate, wave, results, weekTrades = null }: KpiProps) {
  const t = useT()
  const tiles: { key: string; icon: string; value: string; tone?: string; art: ReactNode; note?: string }[] = [
    { key: 'Plans today', icon: 'plan', value: plans == null ? t('Not loaded') : ltr(String(plans)), art: null },
    { key: 'Trades opened today', icon: 'positions', value: tradesToday == null ? t('Not loaded') : ltr(String(tradesToday)), art: weekTrades && weekTrades.some(n => n > 0) ? <Bars values={weekTrades} /> : null, note: weekTrades ? t('Trades per day this week') : undefined },
    { key: 'Net P&L', icon: 'analytics', value: net == null ? t('Not loaded') : signedMoney(net), tone: net == null ? undefined : net >= 0 ? 'up' : 'down', art: <Spark values={wave} />, note: wave ? t('P&L, last 14 days') : undefined },
    { key: 'Win rate', icon: 'hot', value: winRate == null ? t('Not loaded') : pct(winRate, 0), art: <Bars values={results} />, note: results ? t('Last {n} closed trades', { n: ltr(String(results.length)) }) : undefined },
  ]
  return (
    <ul className="dash-kpis">
      {tiles.map(k => (
        <li key={k.key} className="dash-kpi">
          <span className="dash-ico ring"><Icon name={k.icon} size={17} /></span>
          <b className={`dash-kpi-val${k.tone ? ` ${k.tone}` : ''}`}>{k.value}</b>
          <span className="dash-kpi-foot">
            <span className="dash-kpi-label">{t(k.key)}</span>
            {k.art && <span className="dash-kpi-art" title={k.note}>{k.art}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

const DONE = new Set(['triggered', 'target', 'stopped', 'eod'])
export type TaskFilter = 'all' | 'triggered' | 'waiting'

/** Whether a plan row shows under a filter: "Triggered" is a plan that filled (open or closed), "Waiting" one still
 * waiting or forming. */
export function inFilter(status: string, filter: TaskFilter): boolean {
  return filter === 'all' || (filter === 'triggered' ? DONE.has(status) : status === 'waiting' || status === 'forming')
}

/** Today's plan as a task list: a check for a plan that triggered, the symbol and side, its levels, and its status. */
export function PlanTasks({ view, max = 5 }: { view: PlanView | null; max?: number }) {
  const t = useT()
  const [filter, setFilter] = useState<TaskFilter>('all')
  if (!view) return <p className="subtle">{t('Loading…')}</p>
  const all = miniPlans(view.sections)
  if (all.length === 0) return <p className="subtle">{t('No plan rows for this session yet.')}</p>
  const shown = all.filter(p => inFilter(p.status, filter)).slice(0, max)
  const more = all.length - Math.min(all.length, max)
  return (
    <>
      <div className="dash-seg" role="group" aria-label={t('Status')}>
        {(['all', 'triggered', 'waiting'] as const).map(f => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(f === 'all' ? 'All' : f === 'triggered' ? 'Triggered' : 'Waiting')}</button>
        ))}
      </div>
      {shown.length === 0 ? <p className="subtle">{t('No plan rows here.')}</p> : (
        <ul className="dash-tasks">
          {shown.map(p => (
            <li key={p.key} className={DONE.has(p.status) ? 'done' : undefined}>
              <span className="dash-check" aria-hidden="true">{DONE.has(p.status) ? '✓' : ''}</span>
              <span className="dash-ico tile" aria-hidden="true">{p.side === 'long' ? '↗' : '↘'}</span>
              <span className="dash-task-copy">
                <b><span className="ticker">{p.symbol}</span> <small>{t(p.side === 'long' ? 'LONG' : 'SHORT')}</small></b>
                <small dir="ltr">{px(p.order.entry)} · {px(p.stop)} · {px(p.target)}</small>
              </span>
              <span className="dash-task-status">{t(STATUS_LABEL[p.status])}</span>
            </li>
          ))}
        </ul>
      )}
      {more > 0 && <p className="subtle dash-more">{more === 1 ? t('1 more row in the full plan') : t('{n} more rows in the full plan', { n: more })}</p>}
    </>
  )
}

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

/** Realized P&L of each session day this week, as thin bars; days still ahead are dim. */
export function WeekBars({ bars }: { bars: WeekBar[] }) {
  const t = useT()
  const hs = barHeights(bars.map(b => b.pnl), 44)
  return (
    <div className="dash-week">
      <p className="dash-week-title">{t('This week')}</p>
      <ol>
        {bars.map((b, i) => (
          <li key={b.day} className={b.ahead ? 'ahead' : undefined} title={b.n ? signedMoney(b.pnl) : undefined}>
            <span className="dash-week-col"><i className={hs[i].up ? undefined : 'down'} style={{ height: `${hs[i].h}px` }} /></span>
            <small>{t(WEEKDAY[i])}</small>
          </li>
        ))}
      </ol>
    </div>
  )
}
