import { useT } from '../lib/i18n'
import { SEVERITY_LABEL, SEVERITY_RANK, type Severity } from '../lib/warnSeverity'

/** Warnings in one list, high first, each with its level as a color and as a word (not color alone). Display only. */
export default function WarnList({ items }: { items: { sev: Severity; text: string }[] }) {
  const t = useT()
  if (!items.length) return null
  const sorted = [...items].sort((a, b) => SEVERITY_RANK[a.sev] - SEVERITY_RANK[b.sev]) // stable: the order within a level is kept
  return (
    <ul className="warn-list">
      {sorted.map(x => <li key={x.text} className={`warn-item sev-${x.sev}`}><span className="sev-tag">{t(SEVERITY_LABEL[x.sev])}</span>{x.text}</li>)}
    </ul>
  )
}
