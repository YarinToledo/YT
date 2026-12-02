import type { ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import type { SectionId } from '../../lib/analyzeView'

/** One numbered section of the analysis screen. Collapsible sections are a <details> whose open state the page owns
 * (so ?lens= can open one); the others are plain cards. */
export function Section({ id, n, title, note, collapsible = false, open = true, onToggle, children }: {
  id: SectionId
  n: number
  /** English keys. */
  title: string
  note?: string
  collapsible?: boolean
  open?: boolean
  onToggle?(open: boolean): void
  children: ReactNode
}) {
  const t = useT()
  const head = (
    <span className="az-sec-head">
      <span className="az-sec-n" aria-hidden="true">{n}</span>
      <span className="az-sec-titles">
        <h2 className="az-sec-title">{t(title)}</h2>
        {note && <span className="az-sec-note">{t(note)}</span>}
      </span>
    </span>
  )
  if (!collapsible) {
    return <section id={`az-${id}`} className="card az-sec">{head}<div className="az-sec-body">{children}</div></section>
  }
  return (
    <details id={`az-${id}`} className="card az-sec az-sec-fold" open={open} onToggle={e => onToggle?.((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>{head}<span className="az-fold-hint">{t(open ? 'Hide' : 'Show')}</span></summary>
      <div className="az-sec-body">{children}</div>
    </details>
  )
}

/** A missing value: the words "Not available" and the reason, never a bare dash or a zero. */
export function Missing({ reason, short = false }: { reason?: string | null; short?: boolean }) {
  const t = useT()
  return (
    <span className="az-missing">
      <span>{t('Not available')}</span>
      {reason && !short && <small>{t(reason)}</small>}
    </span>
  )
}

/** Where a figure comes from, as a small text tag (never colour alone). */
export function SourceTag({ source, url, children }: { source: string | null; url?: string | null; children?: ReactNode }) {
  const t = useT()
  if (!source && !children) return null
  return (
    <small className="az-src">
      {source && <>{t('Source')}: <bdi>{t(source)}</bdi></>}
      {children}
      {url && <> · <a href={url} target="_blank" rel="noopener noreferrer">{t('Filing')}</a></>}
    </small>
  )
}
