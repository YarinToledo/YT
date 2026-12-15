import { useId, useState, useSyncExternalStore } from 'react'
import { isDemo, unconfiguredDeploy } from '../lib/data'
import { useT } from '../lib/i18n'
import { readSystemBeat, MARK_LABEL, MARK_SYMBOL, systemStatus, type Line, type Mark, type StatusRow, type SystemBeat, type SystemStatusModel } from '../lib/systemStatus'

// ------------------------------------------------------------------------------------------------ shared heartbeat
// One polling loop for every SystemStatus on screen: it runs while at least one is mounted and re-reads the newest
// heartbeat every 60 s (demo mode never polls).

/** checkFailed: the last query could not reach the database; `beat` then stays the last good report and lastCheck is
 * the time of the last successful check. A failed check never erases a report or claims there is none. */
interface Snap { beat: SystemBeat | null; now: number; loaded: boolean; checkFailed: boolean; lastCheck: number | null }
let snap: Snap = { beat: null, now: Date.now(), loaded: false, checkFailed: false, lastCheck: null }
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function tick() {
  readSystemBeat().then(r => {
    const now = Date.now()
    snap = r.ok
      ? { beat: r.beat, now, loaded: true, checkFailed: false, lastCheck: now }
      : { ...snap, now, loaded: true, checkFailed: true }
    listeners.forEach(f => f())
  })
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  if (!isDemo && timer == null) { tick(); timer = setInterval(tick, 60_000) }
  return () => {
    listeners.delete(fn)
    if (!listeners.size && timer != null) { clearInterval(timer); timer = null }
  }
}

/** The newest worker heartbeat (with as_of and stale), shared and refreshed every 60 s. */
export function useSystemBeat(): Snap {
  return useSyncExternalStore(subscribe, () => snap, () => snap)
}

// ------------------------------------------------------------------------------------------------ rendering

export function useLine() {
  const t = useT()
  return function line(l: Line): string {
    const vars: Record<string, string | number> = {}
    for (const [k, v] of Object.entries(l.vars ?? {})) vars[k] = typeof v === 'object' ? line(v) : v
    return t(l.key, vars)
  }
}

export function StatusMark({ mark }: { mark: Mark }) {
  const t = useT()
  return <span className={`sys-mark ${mark}`} role="img" aria-label={t(MARK_LABEL[mark])} title={t(MARK_LABEL[mark])}>{MARK_SYMBOL[mark]}</span>
}

/** One status row (exported for tests and the coming /today screen). */
export function Row({ row }: { row: StatusRow }) {
  const t = useT()
  const line = useLine()
  return (
    <li className="sys-row">
      <StatusMark mark={row.mark} />
      <div className="sys-row-body">
        <div><b>{t(row.label)}</b>: <span>{line(row.text)}</span></div>
        {row.todo && <div className="sys-todo">{line(row.todo)}</div>}
        {row.detail.map((d, i) => <div key={i} className="subtle">{line(d)}</div>)}
      </div>
    </li>
  )
}

/** The status in one line for the Today screen: the summary and, right under it, what to do about the row it names.
 * Demo and loading show their text. */
export function StatusHeadline({ model }: { model: SystemStatusModel }) {
  const t = useT()
  const line = useLine()
  if (model.kind !== 'status') return <p className="subtle sys-note" role="status">{model.kind === 'demo' && <b>{t('Demo')} · </b>}{line(model.text)}</p>
  const s = model.summary
  const row = s.row ? model.rows.find(r => r.id === s.row)! : null
  return (
    <div className="sys-headline" role="status">
      <p><StatusMark mark={s.mark} /> <b>{row ? `${t(row.label)}: ${line(s.text)}` : line(s.text)}</b></p>
      {row?.todo && <p className="sys-todo">{line(row.todo)}</p>}
    </div>
  )
}

/** The honest system status: the service on the computer, TWS and market data, each as text and a symbol (✓ ! ?).
 * compact: one short line that opens the three rows on tap; full: the three rows always. Demo mode shows only a
 * separate demo label. */
export default function SystemStatus({ compact = false }: { compact?: boolean }) {
  const t = useT()
  const line = useLine()
  const id = useId()
  const [open, setOpen] = useState(false)
  const { beat, now, loaded, checkFailed, lastCheck } = useSystemBeat()
  const model = systemStatus({ beat, loaded, now, demo: isDemo, unconfigured: unconfiguredDeploy, checkFailed, lastCheck })

  if (model.kind === 'demo' && model.unconfigured) {
    return <div className="risk-note danger sys-note" role="alert"><span aria-hidden="true">! </span>{line(model.text)}</div>
  }
  if (model.kind !== 'status') {
    return <div className="subtle sys-note" role="status">{model.kind === 'demo' && <b>{t('Demo')} · </b>}{line(model.text)}</div>
  }
  const rows = (
    <div id={id}>
      {model.notice && <p className="subtle sys-notice" role="status"><StatusMark mark="unknown" /> {line(model.notice)}</p>}
      <ul className="sys-rows" aria-label={t('System status')}>{model.rows.map(r => <Row key={r.id} row={r} />)}</ul>
    </div>
  )
  if (!compact) return rows
  const s = model.summary
  return (
    <div className="sys-status compact">
      <button type="button" className="sys-toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
        <StatusMark mark={s.mark} />
        <span>{s.row ? `${t(model.rows.find(r => r.id === s.row)!.label)}: ${line(s.text)}` : line(s.text)}</span>
        <span aria-hidden="true" className="subtle">{open ? '▴' : '▾'}</span>
      </button>
      {open && <div className="sys-pop">{rows}</div>}
    </div>
  )
}
