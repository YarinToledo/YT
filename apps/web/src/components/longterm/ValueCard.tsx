import { useT } from '../../lib/i18n'
import { money, num2, signedPct } from '../../lib/format'
import type { LtCriteria } from '../../lib/ltCriteria'
import type { ValueMissing, ValueWarning } from '../../lib/ltTypes'
import type { ValueOutcome } from '../../lib/ltValue'

const WARN_TEXT: Record<ValueWarning, string> = {
  few_analysts: 'Fewer than {n} analysts on the estimate year: below the lesson’s minimum.',
  low_coverage: 'Fewer than {m} analysts on the estimate year: thin coverage.',
  single_analyst: 'The FY1 estimate has a single analyst, so it was ignored.',
  basis_mix: 'The EPS and the forward estimate use different bases (GAAP against adjusted).',
  earnings_down: 'The estimates show earnings going down.',
  no_forward: 'No usable forward estimate: the multiple you typed was used.',
  multiple_outside: 'The multiple you typed is outside today’s and the forward P/E.',
  wacc_fallback: 'No WACC entered: {w}% was used (an assumption).',
  adjusted_ignored: 'An adjusted EPS was entered, but the rule set uses GAAP TTM EPS.',
  eps_adjusted: 'No GAAP EPS yet: the adjusted EPS you entered was used.',
}
const MISSING_TEXT: Record<ValueMissing, string> = {
  price: 'a price',
  eps: 'a positive EPS',
  growth: 'the long-term EPS growth %',
  wacc: 'the WACC',
  multiple: 'a forward estimate or a P/E multiple',
}

/** The course calculator's result (invest-summary@00:19–03:07): fair value at the low, middle and high multiple, the
 * margin over the price, the implied %/year, the pass against the minimum margin and the warnings. */
export default function ValueCard({ outcome, criteria, price, epsNote }: { outcome: ValueOutcome; criteria: LtCriteria; price: number | null; epsNote: string | null }) {
  const t = useT()
  const min = criteria.value.minMarginPct, pref = criteria.value.preferredMarginPct
  const pc = (x: number) => signedPct(x / 100, 1)

  if (!outcome.ok) {
    return (
      <article className="card lt-value">
        <h3 className="card-title">{t('Course calculator')}</h3>
        <p className="warning">{t('The calculator needs: {list}', { list: outcome.missing.map(m => t(MISSING_TEXT[m])).join(', ') })}</p>
        <p className="hint">{t('Fair value = EPS × (1 + growth)^5 × P/E ÷ (1 + WACC)^5; margin = fair value ÷ price − 1 (invest-summary@00:19–03:07).')}</p>
      </article>
    )
  }
  const v = outcome.value
  const cols = ['low', 'mid', 'high'] as const
  const colText = { low: t('Low multiple'), mid: t('Middle'), high: t('High multiple') }
  return (
    <article className="card lt-value">
      <div className="card-head">
        <h3 className="card-title">{t('Course calculator')}</h3>
        <span className={`top10-chip ${v.pass ? 'ok' : 'danger'}`}>{v.pass ? t('Passes the {x}% margin', { x: min }) : t('Below the {x}% margin', { x: min })}</span>
      </div>
      <div className="lt-tiles">
        <div className="lt-tile"><span>{t('Fair value (middle)')}</span><b dir="ltr">{money(v.fair.mid)}</b></div>
        <div className="lt-tile"><span>{t('Margin over the price')}</span><b dir="ltr" className={v.pass ? 'positive' : 'warn'}>{pc(v.marginPct.mid)}</b></div>
        <div className="lt-tile"><span>{t('Implied %/year')}</span><b dir="ltr">{pc(v.annualPct.mid)}</b></div>
        <div className="lt-tile"><span>{t('Price for a {x}% margin', { x: min })}</span><b dir="ltr">{money(v.priceAtMinMargin ?? null)}</b></div>
      </div>
      <div className="table-scroll">
        <table className="lt-tri">
          <thead><tr><th></th>{cols.map(c => <th key={c} className="num">{colText[c]}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">{t('Exit P/E')}</th>{cols.map(c => <td key={c} className="num" dir="ltr">{num2(v.multiple[c], 1)}</td>)}</tr>
            <tr><th scope="row">{t('Fair value')}</th>{cols.map(c => <td key={c} className="num">{money(v.fair[c])}</td>)}</tr>
            <tr><th scope="row">{t('Margin')}</th>{cols.map(c => <td key={c} className="num">{pc(v.marginPct[c])}</td>)}</tr>
            <tr><th scope="row">{t('Implied %/year')}</th>{cols.map(c => <td key={c} className="num">{pc(v.annualPct[c])}</td>)}</tr>
          </tbody>
        </table>
      </div>
      <p className="lt-formula" dir="ltr">
        {num2(v.eps)} × (1 + {num2(v.g * 100, 2)}%)^{v.years} × {num2(v.multiple.mid, 1)} ÷ (1 + {num2(v.wacc * 100, 2)}%)^{v.years} = {money(v.fair.mid)}{price != null ? ` · ${money(price)}` : ''}
      </p>
      <ul className="lt-list subtle">
        <li>{t('Today’s P/E {a}; forward P/E {b}; the middle is the default exit multiple (invest-summary@01:31–01:52).', { a: num2(v.multiple.trailing, 1), b: v.multiple.forward == null ? '—' : num2(v.multiple.forward, 1) })}</li>
        {epsNote && <li>{epsNote}</li>}
        {v.preferred && <li>{t('Also above the preferred {x}% margin.', { x: pref })}</li>}
        {(v.conservative ?? []).map(c => <li key={c.multiple}>{t('Conservative multiple {m}: fair value {f}, margin {p}', { m: num2(c.multiple, 1), f: money(c.fair), p: pc(c.marginPct) })} {c.pass ? '✓' : '✗'}</li>)}
      </ul>
      {v.warnings.length > 0 && (
        <ul className="lt-warnings">{v.warnings.map(w => <li key={w} className="warning">{t(WARN_TEXT[w as ValueWarning] ?? w, { n: criteria.analysts.warnUnder, m: criteria.analysts.cautionUnder, w: criteria.value.fallbackWaccPct ?? '—' })}</li>)}</ul>
      )}
      <p className="hint">{t('Fair value = EPS × (1 + growth)^5 × P/E ÷ (1 + WACC)^5; margin = fair value ÷ price − 1 (invest-summary@00:19–03:07).')} {t('A rule check, not a price target.')}</p>
    </article>
  )
}
