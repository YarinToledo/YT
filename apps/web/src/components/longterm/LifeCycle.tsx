import { num2 } from '../../lib/format'
import { useT } from '../../lib/i18n'
import type { LtLifeCycle } from '../../lib/ltTypes'
import Term, { LabelTerm } from '../Term'
import { NOTE_TERMS, roicTaxPct, stageLabel, trapNotes, VALIDITY_MARK, VALIDITY_TEXT, type RuleValidity } from '../../lib/ltValidity'

const pct = (x: number | null) => (x == null ? '—' : `${num2(x * 100, 1)}%`)
const pts = (x: number | null) => (x == null ? '—' : `${x > 0 ? '+' : ''}${num2(x * 100, 1)}`)

/** The stage as a short chip (the shortlist and the stock header), with the neighbouring stage when near a threshold. */
export function StageChip({ lc, cur, cyclical }: { lc: LtLifeCycle | null | undefined; cur?: string | null; cyclical?: boolean }) {
  const t = useT()
  if (!lc) return null
  const l = stageLabel(lc, { cur, cyclical })
  const title = l.notes.map(n => t(n.key, n.vars)).join(' · ')
  const muted = lc.stage === 'unknown' || lc.stage === 'n/a'
  return (
    <span className={`top10-chip lt-stage${muted ? ' muted' : ''}`} title={title || undefined}>
      {t(l.stage)}{l.near && <> / {t(l.near)}</>}{lc.provisional && ' *'}
    </span>
  )
}

/** ✓ / ~ / ✗ next to a rule: how far the rule fits the company's stage, with the reason. Never the rule's result. */
export function ValidityNote({ v }: { v: RuleValidity | null }) {
  const t = useT()
  if (!v) return null
  // A plain ✓ shows the mark only (the words stay for screen readers), so a long rule list is not repeated line by line.
  if (v.mark === 'ok' && !v.note) return <span className="lt-validity ok inline" title={t(VALIDITY_TEXT.ok)}><span aria-hidden="true">{VALIDITY_MARK.ok}</span><span className="sr-only">{t(VALIDITY_TEXT.ok)}</span></span>
  return (
    <span className={`lt-validity ${v.mark}${v.stress ? ' stress' : ''}`}>
      <span aria-hidden="true">{VALIDITY_MARK[v.mark]}</span> {t(VALIDITY_TEXT[v.mark])}{v.note && <>: {t(v.note)}{NOTE_TERMS[v.note] && <> <Term id={NOTE_TERMS[v.note]} /></>}</>}
    </span>
  )
}

/** The stock's life-cycle card (life-cycle-stage-spec §3–§4): the stage with its qualifiers, the measures behind it with
 * their periods and filing date, and the value-trap notes. Information only: no rule reads it. */
export function LifeCycleCard({ lc, cur, filed, cyclical, g2Pass }: {
  lc: LtLifeCycle | null | undefined
  cur?: string | null
  filed?: string | null
  cyclical?: boolean
  /** G2 (the course calculator rule) passes on the rule screen: the combined value-trap warning needs it. */
  g2Pass: boolean
}) {
  const t = useT()
  if (!lc) return null
  const l = stageLabel(lc, { cur, cyclical })
  const traps = trapNotes(lc, g2Pass)
  const gBasis = lc.gBasis
  const basis = gBasis === '5y' ? t('5 fiscal years, per year') : gBasis === '3y' ? t('3 fiscal years, per year') : gBasis === '1y' ? t('last 12 months against the 12 before') : null
  return (
    <article className="card lt-lifecycle">
      <h3 className="card-title">{t('Life-cycle stage')}</h3>
      <p className="lt-lifecycle-stage">
        <StageChip lc={lc} cur={cur} cyclical={cyclical} />
        {l.notes.length > 0 && <span className="subtle"> {l.notes.map(n => t(n.key, n.vars)).join(' · ')}</span>}
      </p>
      {lc.stage !== 'n/a' && (
        <dl className="kv lt-kv">
          <dt>{t('Revenue growth')}</dt><dd><span dir="ltr">{pct(lc.gUse)}</span>{basis && <span className="subtle"> · {basis}</span>}</dd>
          <dt><LabelTerm label="Operating margin" /></dt><dd dir="ltr">{pct(lc.om)}</dd>
          <dt>{t('Operating margin change over 3 fiscal years (points)')}</dt><dd dir="ltr">{pts(lc.omTrend)}</dd>
          <dt>{t('Capex ÷ revenue (approximates reinvestment)')}</dt><dd dir="ltr">{pct(lc.capexInt)}</dd>
          {lc.reinvest !== undefined && <><dt>{t('(Capex − depreciation) ÷ revenue (net reinvestment)')}</dt><dd dir="ltr">{pct(lc.reinvest)}</dd></>}
          <dt><LabelTerm label="ROIC (approximate, {p}% tax assumed)" vars={{ p: roicTaxPct() }} /></dt><dd dir="ltr">{pct(lc.roic)}</dd>
          <dt>{t('Free cash flow ÷ net income')}</dt><dd dir="ltr">{lc.fcfNi == null ? '—' : num2(lc.fcfNi)}</dd>
          {lc.ocfNiExSbc !== undefined && <><dt>{t('(Operating cash flow − stock-based pay) ÷ net income')}</dt><dd dir="ltr">{lc.ocfNiExSbc == null ? '—' : num2(lc.ocfNiExSbc)}</dd></>}
          {lc.intCov !== undefined && <><dt>{t('Operating income ÷ interest expense')}</dt><dd dir="ltr">{lc.intCov == null ? '—' : `${num2(lc.intCov, 1)}×`}</dd></>}
        </dl>
      )}
      <p className="hint">
        {t('Last 12 months to {d}', { d: lc.end ?? '—' })} · {t('fiscal year to {d}', { d: lc.fyEnd ?? '—' })}{filed && <> · {t('filed {d}', { d: filed })}</>}
      </p>
      {traps.length > 0 && (
        <ul className="lt-traps">{traps.map(x => <li key={x.key} className={x.level === 'warn' ? 'warning' : 'hint'}>{t(x.key, x.vars)}</li>)}</ul>
      )}
      <p className="hint">{t('A rules check from the lessons, not a recommendation. The label describes the structure of the filings; it does not say whether the stock is good. The stage thresholds are assumptions calibrated from Damodaran’s life-cycle table.')}</p>
    </article>
  )
}
