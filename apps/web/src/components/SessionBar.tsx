import { useLang } from '../lib/i18n'
import { phaseAt } from '../lib/marketClock'
import { planDayAt } from '../lib/planEngine'
import { planState, workerChip, type PlanBanner, type PlanView } from '../lib/sessionData'
import { bothTimes, dayLabel, Tx, useLocalVars, type Vars } from './PlanRow'

/** Banners about the calendar (holiday, half day, unknown year). The SessionBar shows them; the page shows the rest. */
export const CALENDAR_BANNERS: readonly PlanBanner['id'][] = ['holiday', 'halfDay', 'calendar']
/** The delay chip replaces the 'delayed' banner. */
export const BAR_BANNERS: readonly PlanBanner['id'][] = [...CALENDAR_BANNERS, 'delayed']

/** '2h 10m' / '45m' / '3d 2h' (keys with variables, so Hebrew can order them). */
function countdown(min: number): { key: string; vars: Vars } {
  const m = Math.max(0, Math.round(min))
  if (m >= 1440) return { key: '{d}d {h}h', vars: { d: Math.floor(m / 1440), h: Math.floor((m % 1440) / 60) } }
  if (m >= 60) return { key: '{h}h {m}m', vars: { h: Math.floor(m / 60), m: m % 60 } }
  return { key: '{m}m', vars: { m } }
}

/** Sticky session bar (spec §5): phase and countdown in Israel and NY time, the holiday / half-day banner, the IBKR
 * worker chip, the data delay chip ("IBKR data 15 min delayed · as of 10:05 NY / 17:05 Israel") whenever statuses come
 * from bars, and Refresh. Computed locally from the clock, so it shows while the plan loads. In demo mode `now` is the
 * demo's fictional clock. */
export default function SessionBar({ view, now, demo, busy, onRefresh }: { view: PlanView | null; now: number; demo: boolean; busy: boolean; onRefresh(): void }) {
  const { lang, t } = useLang()
  const lv = useLocalVars()
  const ph = phaseAt(now)
  const next = ph.next
  const nextVars: Vars = { israel: next.israel, et: next.et, day: dayLabel(next.day, lang) }
  const cd = countdown(next.inMin)
  const inTxt = t(cd.key, cd.vars)
  const phaseLine: { key: string; vars: Vars } = ph.phase === 'open'
    ? { key: 'NYSE open · closes {israel} Israel · {et} NY, in {in}', vars: { israel: next.israel, et: next.et, in: inTxt } }
    : ph.phase === 'pre'
      ? { key: 'Opens {israel} Israel · {et} NY, in {in}', vars: { ...nextVars, in: inTxt } }
      : ph.phase === 'post'
        ? { key: 'NYSE closed for the day · opens {day}, {israel} Israel · {et} NY, in {in}', vars: { ...nextVars, in: inTxt } }
        : { key: 'NYSE closed today · opens {day}, {israel} Israel · {et} NY, in {in}', vars: { ...nextVars, in: inTxt } }

  // Calendar banners for the session shown (or the one the page will show), computed locally.
  const day = view?.day ?? planDayAt(now)
  const calendar = planState({ source: 'none', day, now, plans: 0 }).filter(b => CALENDAR_BANNERS.includes(b.id))

  // Worker chip (not in demo mode: no worker is involved)
  const chip = demo ? null : workerChip(view?.heartbeat ?? null, now)
  const chipText = !chip ? null
    : chip.state === 'online' ? { key: 'Worker online', cls: 'ok' }
      : chip.state === 'offline' ? { key: 'Worker offline for {min} min', cls: 'danger', vars: { min: chip.ageMin ?? 0 } }
        : chip.state === 'idle' ? { key: 'Worker idle', cls: 'muted' }
          : chip.state === 'disconnected' ? { key: 'TWS disconnected', cls: 'danger' }
            : { key: 'No worker heartbeat', cls: 'muted' }

  // Delay chip: whenever statuses come from bars (the newest bar time is known)
  const asOf = view?.asOf ? bothTimes(view.day, view.asOf) : null
  const lag = view?.heartbeat?.lagS ?? null
  const delay = !asOf || !view ? null
    : view.delayed
      ? (lag != null && lag > 0
        ? { key: 'IBKR data {min} min delayed · as of {et} NY / {israel} Israel', vars: { ...asOf, min: Math.round(lag / 60) }, cls: 'warn' }
        : { key: 'IBKR data delayed · as of {et} NY / {israel} Israel', vars: asOf, cls: 'warn' })
      : { key: 'Data as of {et} NY / {israel} Israel', vars: asOf, cls: 'muted' }
  const clock = { israel: ph.israel, et: ph.et }

  return (
    <section className="plan-sessionbar" aria-label={t('Market session')}>
      <div className="plan-sb-main">
        <div className="plan-sb-phase">
          <b className={`plan-phase ${ph.phase}`}><Tx k={phaseLine.key} v={phaseLine.vars} /></b>
          <span className="subtle">{demo ? <Tx k="Demo clock {israel} Israel · {et} NY" v={clock} /> : <Tx k="Now {israel} Israel · {et} NY" v={clock} />}
            {view && view.day !== ph.day && <> · <Tx k="Plans for the {day} session" v={{ day: dayLabel(view.day, lang) }} /></>}
          </span>
        </div>
        <button type="button" className="btn secondary plan-btn plan-refresh" onClick={onRefresh} disabled={busy}>{busy ? t('Refreshing…') : t('Refresh')}</button>
      </div>
      {(chipText || delay) && <div className="top10-chips plan-sb-chips">
        {chipText && <span className={`top10-chip ${chipText.cls}`}><Tx k={chipText.key} v={chipText.vars} /></span>}
        {delay && <span className={`top10-chip ${delay.cls}`}><Tx k={delay.key} v={delay.vars} /></span>}
      </div>}
      {calendar.map(b => <p key={b.id} className={`plan-banner ${b.tone}`}><Tx k={b.key} v={lv(b.vars)} /></p>)}
    </section>
  )
}
