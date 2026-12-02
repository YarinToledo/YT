import { type ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import { dayLabel, type EmptyKind, type Freshness } from '../../lib/resultView'

const isolate = (s: string) => `⁦${s}⁩`

/** The scan area's empty states, kept apart so "nothing ran", "the data is old or incomplete" and "it ran and found
 * nothing" never read the same (UX review §5 ב). `technical` goes into a small "פרטים טכניים" disclosure. */
export default function EmptyStateScan({ kind, freshness, notRunText, missing, action, technical }: {
  kind: EmptyKind
  freshness: Freshness
  /** What makes the scan run for this source (worker after the close, or the Run button). */
  notRunText?: string
  /** For 'missing': symbols without price history out of the total. */
  missing?: { n: number; m: number }
  action?: ReactNode
  technical?: ReactNode
}) {
  const t = useT()
  const day = dayLabel(freshness.barDay)
  let symbol = '?', title: string, body: string | null = null
  switch (kind) {
    case 'not-run':
      title = t('The scan has not run yet')
      body = notRunText ?? null
      break
    case 'stale':
      symbol = '!'
      title = t('The scan is out of date')
      body = day
        ? freshness.behind === 1
          ? t('The newest data is from session {d}, and one newer session has closed since. Matches may have changed.', { d: isolate(day) })
          : t('The newest data is from session {d}, and {n} newer sessions have closed since. Matches may have changed.', { d: isolate(day), n: freshness.behind })
        : t('The data time is unknown, so the scan may be out of date.')
      break
    case 'missing':
      symbol = '!'
      title = t('Part of the scan data is missing')
      body = missing && missing.m > 0
        ? t('{n} of {m} symbols came back without price history and were not checked, so a match may be missing.', { n: missing.n, m: missing.m })
        : t('The scan came back with no symbols, so nothing was checked.')
      break
    default:
      symbol = '✓'
      title = t('The scan ran and no stock met the conditions')
      body = day
        ? t('Checked on the data of session {d}. Zero matches is a normal result on many days.', { d: isolate(day) })
        : t('Zero matches is a normal result on many days.')
  }
  return (
    <div className={`res-empty ${kind}`} role="status">
      <p className="res-empty-title"><span className="sys-mark" aria-hidden="true">{symbol}</span> {title}</p>
      {body && <p className="res-empty-body">{body}</p>}
      {action && <div className="res-actions">{action}</div>}
      {technical && (
        <details className="res-tech">
          <summary>{t('Technical details')}</summary>
          <div className="res-tech-body">{technical}</div>
        </details>
      )}
    </div>
  )
}
