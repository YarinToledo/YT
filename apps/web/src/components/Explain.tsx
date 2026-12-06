import { type ReactNode } from 'react'
import { useT } from '../lib/i18n'

/** Method notes behind a small "ⓘ Explanation" disclosure, so a card leads with its figures. Use it only for how a
 * figure is computed or which assumption it rests on. Warnings, data limits that change how a figure reads, and the
 * "not a recommendation" wording stay visible and never go in here. */
export default function Explain({ children, label }: { children: ReactNode; label?: string }) {
  const t = useT()
  return (
    <details className="explain">
      <summary><span className="explain-mark" aria-hidden="true">ⓘ</span> {t(label ?? 'Explanation')}</summary>
      <div className="explain-body">{children}</div>
    </details>
  )
}
