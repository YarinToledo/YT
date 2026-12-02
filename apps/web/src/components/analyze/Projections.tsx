import { useT } from '../../lib/i18n'
import { num2 } from '../../lib/format'
import type { ProjectionsView } from '../../lib/analyzeView'
import { useWhen } from './PriceSection'
import { Missing } from './Section'

export type ProjectionsLoad = { state: 'loading' } | { state: 'error'; reason: string } | { state: 'ready'; view: ProjectionsView | null }

const BASIS_TEXT: Record<string, string> = { adjusted: 'adjusted', gaap: 'GAAP', unknown: 'basis not stated' }
const MED_TEXT: [keyof NonNullable<ProjectionsView['sectorMed']>, string, boolean][] = [
  ['peFwd', 'Sector median P/E, forward (FWD)', false],
  ['peTtm', 'Sector median P/E, last 12 months (TTM)', false],
  ['pegFwd', 'Sector median PEG, non-GAAP forward', false],
  ['ltgPct', 'Sector median long-term EPS growth (%)', true],
  ['nmPct', 'Sector median net margin (%)', true],
]

/** Section 4: the forward-looking numbers saved with the long-term calculator inputs (analyst estimates, long-term
 * growth, WACC, exit multiple), read-only, with their date and whether they were typed or gathered with AI.
 * Editing is in section 5. */
export default function Projections({ load, onEdit }: { load: ProjectionsLoad; onEdit(): void }) {
  const t = useT()
  const when = useWhen()
  if (load.state === 'loading') return <p className="subtle" role="status">{t('Loading…')}</p>
  if (load.state === 'error') return <p className="az-reason" role="alert"><span aria-hidden="true">! </span>{t('Your saved projections could not be loaded.')} {t('Reason')}: {t(load.reason)}</p>
  const v = load.view
  if (!v) {
    return (
      <div className="az-empty-block">
        <p><b>{t('Not entered')}</b> · {t('No projections were saved for this stock. Analyst estimates, long-term growth and WACC are entered in the calculator inputs.')}</p>
        <button type="button" className="btn secondary" onClick={onEdit}>{t('Enter projections')}</button>
      </div>
    )
  }
  const pctOr = (n: number | null, reason: string) => (n == null ? <Missing reason={reason} /> : <bdi>{num2(n, 2)}%</bdi>)
  return (
    <div className="az-proj">
      <p className="az-proj-meta">
        <span className={`az-tag ${v.source === 'ai' ? 'az-tag-ai' : ''}`}>{v.source === 'ai' ? t('Gathered with AI, then saved by you') : t('Entered by you')}</span>
        <span className="subtle">{t('Data as of {d}', { d: `⁦${v.asOf}⁩` })} · {t('Saved {d}', { d: when(v.savedAt) })}</span>
      </p>
      <dl className="az-figs">
        <div className="az-fig"><dt>{t('Long-term EPS growth (3–5 years)')}</dt><dd className="az-num">{pctOr(v.ltgPct, 'Not entered')}</dd></div>
        <div className="az-fig"><dt>WACC</dt><dd className="az-num">{pctOr(v.waccPct, 'Not entered: the calculator uses the rule set’s fallback, marked as an assumption')}</dd></div>
        <div className="az-fig"><dt>{t('Exit P/E')}</dt><dd className="az-num">{v.multiple == null ? <Missing reason="Not entered: the calculator uses the midpoint of trailing and forward P/E" /> : <bdi>{num2(v.multiple, 1)}</bdi>}</dd></div>
        <div className="az-fig"><dt>{t('Adjusted EPS, last 12 months')}</dt><dd className="az-num">{v.ttmEpsAdj == null ? <Missing reason="Not entered (optional)" /> : <bdi>{num2(v.ttmEpsAdj)}</bdi>}</dd></div>
      </dl>
      <h3 className="az-sub-title">{t('Analyst EPS estimates')}</h3>
      {v.estimates.length === 0
        ? <p className="az-empty-line">{t('Not entered')} · {t('No estimate years were saved.')}</p>
        : (
          <table className="az-table">
            <thead><tr><th>{t('Year')}</th><th>{t('Period end')}</th><th className="num">{t('Low')}</th><th className="num">{t('Average')}</th><th className="num">{t('High')}</th><th className="num">{t('Analysts')}</th><th>{t('Basis')}</th></tr></thead>
            <tbody>{v.estimates.map(e => (
              <tr key={`${e.label}-${e.periodEnd}`}>
                <td data-label={t('Year')}><bdi>{e.label}</bdi></td>
                <td data-label={t('Period end')}><bdi>{e.periodEnd}</bdi></td>
                <td data-label={t('Low')} className="num az-num"><bdi>{num2(e.low)}</bdi></td>
                <td data-label={t('Average')} className="num az-num"><bdi>{num2(e.avg)}</bdi></td>
                <td data-label={t('High')} className="num az-num"><bdi>{num2(e.high)}</bdi></td>
                <td data-label={t('Analysts')} className="num az-num"><bdi>{e.analysts}</bdi></td>
                <td data-label={t('Basis')}>{t(BASIS_TEXT[e.basis] ?? e.basis)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      {v.sectorMed && (
        <details className="lt-details">
          <summary>{t('Sector medians you copied')}{v.sectorMed.asOf && <> · <bdi>{v.sectorMed.asOf}</bdi></>}</summary>
          <dl className="az-figs">{MED_TEXT.map(([k, label, isPct]) => {
            const n = v.sectorMed![k] as number | undefined
            return <div className="az-fig" key={k}><dt>{t(label)}</dt><dd className="az-num">{n == null ? <Missing reason="Not entered" short /> : <bdi>{num2(n, isPct ? 2 : 1)}{isPct ? '%' : ''}</bdi>}</dd></div>
          })}</dl>
        </details>
      )}
      <p className="hint">{t('These are estimates and your inputs, not reported figures. Change them in section 5.')} <button type="button" className="pf-link-btn" onClick={onEdit}>{t('Edit')}</button></p>
    </div>
  )
}
