import { useT } from '../lib/i18n'
import { SECTIONS, type Lens, type SectionId } from '../lib/analyzeView'

/** Kept for older imports: a lens of the analysis screen. */
export type AnalysisLens = Lens

export const SECTION_TEXT: Record<SectionId, string> = {
  summary: 'Summary',
  price: 'Price and chart',
  reported: 'Reported data',
  projections: 'Stock outlook and entry assessment',
  value: 'My assumptions and value',
  rules: 'Rule checks',
  technical: 'Technical',
}

/** The one navigation between the sections of the stock analysis (it replaced the analysis map and the row of lens
 * buttons). Each item scrolls to its section and opens it when collapsed; the URL keeps ?lens= so a link opens the
 * same place. Numbers match the section headings. */
export default function AnalysisMap({ selected, onSelect, only }: {
  selected: Lens | null
  onSelect(lens: SectionId): void
  /** Sections present on this screen (the research desk shows fewer). */
  only?: readonly SectionId[]
}) {
  const t = useT()
  const items = SECTIONS.map((id, i) => ({ id, n: i + 1 })).filter(x => !only || only.includes(x.id))
  const current = selected === 'news' ? 'reported' : selected
  return (
    <nav className="az-nav" aria-label={t('Sections of the analysis')}>
      <ol>
        {items.map(x => (
          <li key={x.id}>
            <a href={`#az-${x.id}`} aria-current={current === x.id ? 'true' : undefined} onClick={e => { e.preventDefault(); onSelect(x.id) }}>
              <span className="az-nav-n" aria-hidden="true">{x.n}</span>{t(SECTION_TEXT[x.id])}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}
