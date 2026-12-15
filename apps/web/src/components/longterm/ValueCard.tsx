import Scenarios from './Scenarios'
import { useId, useMemo, useState, type ReactElement } from 'react'
import { useT } from '../../lib/i18n'
import type { LtLifeCycle, LtMetrics, LtSustain } from '../../lib/ltTypes'
import { gCurrencyWarning, gUsd } from '../../lib/ltCurrency'
import { calculatorValidity } from '../../lib/ltValidity'
import { ValidityNote } from './LifeCycle'
import SustainNote from './SustainNote'
import WarnList from '../WarnList'
import { severityOf } from '../../lib/warnSeverity'
import Term from '../Term'
import { money, num2, signedPct } from '../../lib/format'
import { CRITERIA_SOURCES_V2, type LtCriteria } from '../../lib/ltCriteria'
import { firstYear, freshSectorMed } from '../../lib/ltRules'
import { inputEstimates, type LtInputs, type RuleResult, type RuleStatus, type SecondWayMissing, type ValueMissing, type ValueWarning } from '../../lib/ltTypes'
import { waccSensitivity } from '../../lib/ltSensitivity'
import { forwardPath, forwardPoints, gaapGapPct, pegFwd, sectorOutlook, valueByMethod, VALUE_METHOD_2, type ValueOutcome } from '../../lib/ltValue'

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
  multiple_default: 'No exit P/E typed: the midpoint of trailing and forward P/E was used (assumption)',
  year_too_near: 'The estimate year ends less than half a year away (assumption)',
}
const MISSING_TEXT: Record<ValueMissing, string> = {
  price: 'a price',
  eps: 'a positive EPS',
  growth: 'the long-term EPS growth %',
  wacc: 'the WACC',
  multiple: 'a forward estimate or a P/E multiple',
}
const SW_MISSING_TEXT: Record<SecondWayMissing, string> = {
  price: 'a price',
  eps: 'an estimate year with a positive EPS',
  years: 'the fiscal year’s end date (within 10 years)',
  multiple: 'an exit P/E',
  wacc: 'the WACC',
}
const MARK: Record<RuleStatus, string> = { pass: '✓', fail: '✗', na: '–', unknown: '?' }
const SRC_COURSE = 'invest-summary@00:19–03:07'
const SRC_SECOND = 'lesson5-options@1:18:18–1:25:04'

/** The course calculator's result (invest-summary@00:19–03:07): fair value at the low, middle and high multiple, the
 * margin over the price, the implied %/year, the pass against the minimum margin and the warnings. With `inputs`
 * passed, it adds lesson 5's second way (invest3 §3.2) and the workshops' relative checks (PEG, forward path, GAAP gap,
 * the "P/E under 10" anchor; invest3 §2.6), and labels the method the value rule gates on (value.method). */
export default function ValueCard({ outcome, criteria, price, epsNote, inputs, eps, asOf, rules, lc, currency, sustain }: {
  outcome: ValueOutcome
  criteria: LtCriteria
  price: number | null
  epsNote: string | null
  /** The saved or draft inputs; leave undefined to show the course calculator only. */
  inputs?: LtInputs | null
  /** GAAP TTM EPS (the default exit P/E and the GAAP gap). */
  eps?: number | null
  /** Today's New York date, for the years to the estimate year's end and the age of the SA sector medians. */
  asOf?: string
  /** The rule screen's results for this stock (ScreenRow.rules): the relative card shows their peg, ltg and gaapGap
   * statuses, so it cannot disagree with the rule list on the same page. */
  rules?: RuleResult[] | null
  /** The company's life-cycle stage (m.lc): the "validity range" line next to the calculator. Information only. */
  lc?: LtLifeCycle | null
  /** The filings' currency and flags (m.cur, m.flags): the g currency warning. Information only. */
  currency?: Pick<LtMetrics, 'cur' | 'flags'> | null
  /** Growth the company can fund (m.gs) and the fiscal year of FY0 when known: the g check. Information only. */
  sustain?: { gs?: LtSustain | null; fyYear?: string | null } | null
}) {
  const t = useT()
  const min = criteria.value.minMarginPct, pref = criteria.value.preferredMarginPct
  const pc = (x: number) => signedPct(x / 100, 1)
  const secondGates = criteria.value.method === VALUE_METHOD_2
  const extra = inputs !== undefined
  const gateNote = (
    <p className="lt-gate">
      <span className={`top10-chip ${secondGates ? 'muted' : 'ok'}`}>{secondGates ? t('Shown only') : t('The value rule gates on this calculator')}</span>
      <span className="lt-src" dir="ltr">value.method · {CRITERIA_SOURCES_V2['value.method'] ?? SRC_COURSE}</span>
    </p>
  )

  // "Validity range": how far the calculator fits the company's life-cycle stage (life-cycle-stage-spec §5, G2).
  const validity = calculatorValidity(lc)
  const validityLine = validity && <p className="lt-validity-line"><span className="subtle">{t('Validity range')}:</span> <ValidityNote v={validity} /></p>
  const curWarn = gCurrencyWarning(currency)
  const curNote = curWarn && <CurrencyNote cur={curWarn.cur} ltgPct={inputs?.ltgPct ?? null} />
  const sustNote = sustain?.gs ? <SustainNote gs={sustain.gs} g={inputs?.ltgPct != null ? inputs.ltgPct / 100 : outcome.ok ? outcome.value.g : null} fyYear={sustain.fyYear ?? null} /> : null

  let course: ReactElement
  if (!outcome.ok) {
    course = (
      <article className="card lt-value">
        <h3 className="card-title">{t('Course calculator')}</h3>
        {extra && gateNote}
        {validityLine}
        {curNote}
        {sustNote}
        <p className="warning">{t('The calculator needs: {list}', { list: outcome.missing.map(m => t(MISSING_TEXT[m])).join(', ') })}</p>
        <p className="hint">{t('Fair value = EPS × (1 + growth)^5 × P/E ÷ (1 + WACC)^5; margin = fair value ÷ price − 1 (invest-summary@00:19–03:07).')}</p>
      </article>
    )
  } else {
    const v = outcome.value
    const cols = ['low', 'mid', 'high'] as const
    const colText = { low: t('Low multiple'), mid: t('Middle'), high: t('High multiple') }
    course = (
      <article className="card lt-value">
        <div className="card-head">
          <h3 className="card-title">{t('Course calculator')}</h3>
          <span className={`top10-chip ${v.pass ? 'ok' : 'danger'}`}>{v.pass ? t('Passes the {x}% margin', { x: min }) : t('Below the {x}% margin', { x: min })}</span>
        </div>
        {extra && gateNote}
        {validityLine}
        {curNote}
        {sustNote}
        <div className="lt-tiles">
          <div className="lt-tile"><span><Term id="fair_value">{t('Fair value (middle)')}</Term></span><b dir="ltr">{money(v.fair.mid)}</b></div>
          <div className="lt-tile"><span><Term id="margin">{t('Margin over the price')}</Term></span><b dir="ltr" className={v.pass ? 'positive' : 'warn'}>{pc(v.marginPct.mid)}</b></div>
          <div className="lt-tile"><span><Term id="implied_return">{t('Implied %/year')}</Term></span><b dir="ltr">{pc(v.annualPct.mid)}</b></div>
          <div className="lt-tile"><span>{t('Price for a {x}% margin', { x: min })}</span><b dir="ltr">{money(v.priceAtMinMargin ?? null)}</b></div>
        </div>
        <div className="table-scroll">
          <table className="lt-tri">
            <thead><tr><th></th>{cols.map(c => <th key={c} className="num">{colText[c]}</th>)}</tr></thead>
            <tbody>
              <tr><th scope="row"><Term id="exit_pe">{t('Exit P/E')}</Term></th>{cols.map(c => <td key={c} className="num" dir="ltr">{num2(v.multiple[c], 1)}</td>)}</tr>
              <tr><th scope="row">{t('Fair value')}</th>{cols.map(c => <td key={c} className="num">{money(v.fair[c])}</td>)}</tr>
              <tr><th scope="row"><Term id="margin">{t('Margin')}</Term></th>{cols.map(c => <td key={c} className="num">{pc(v.marginPct[c])}</td>)}</tr>
              <tr><th scope="row">{t('Implied %/year')}</th>{cols.map(c => <td key={c} className="num">{pc(v.annualPct[c])}</td>)}</tr>
            </tbody>
          </table>
        </div>
        {price != null && price > 0 && (
          <div className="table-scroll">
            <table className="lt-tri lt-sens">
              <caption>{t('Sensitivity to r (±{n} point) at exit P/E {pe}', { n: 1, pe: num2(v.multiple[criteria.value.checkAt], 1) })}</caption>
              <thead><tr><th scope="col"><Term id="wacc">{t('r (WACC)')}</Term></th><th scope="col" className="num">{t('Fair value')}</th><th scope="col" className="num">{t('Margin')}</th></tr></thead>
              <tbody>
                {waccSensitivity(v, price, min, criteria.value.checkAt).map(r => (
                  <tr key={r.waccPct} className={r.base ? 'base' : ''}>
                    <th scope="row" dir="ltr">{num2(r.waccPct, 2)}%</th>
                    <td className="num">{money(r.fair)}</td>
                    <td className="num"><span dir="ltr">{pc(r.marginPct)}</span> {r.pass ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="hint">{t('The exit P/E is held. When rates rise the exit P/E usually falls too, so the real effect is larger (Damodaran). Information only: the calculator uses the r above.')}</p>
          </div>
        )}
        {price != null && price > 0 && <Scenarios value={v} price={price} hist={lc ?? null} bearDelta={criteria.value.conservativeDeltas[0] ?? 5} sust={sustain?.gs ?? null} />}
        <p className="lt-g-line"><Term id="g">{t('Growth (g)')}</Term>: <b dir="ltr">{signedPct(v.g, 2)}</b></p>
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
          <WarnList items={v.warnings.map(w => ({ sev: severityOf(w), text: t(WARN_TEXT[w as ValueWarning] ?? w, { n: criteria.analysts.warnUnder, m: criteria.analysts.cautionUnder, w: criteria.value.fallbackWaccPct ?? '—' }) }))} />
        )}
        <p className="hint">{t('Fair value = EPS × (1 + growth)^5 × P/E ÷ (1 + WACC)^5; margin = fair value ÷ price − 1 (invest-summary@00:19–03:07).')} {t('A rule check, not a price target.')}</p>
      </article>
    )
  }
  if (!extra) return course
  return (
    <>
      {course}
      <SecondWayCard criteria={criteria} price={price} eps={eps ?? null} inputs={inputs ?? null} asOf={asOf} />
      <RelativeCard criteria={criteria} price={price} eps={eps ?? null} inputs={inputs ?? null} asOf={asOf} rules={rules ?? null} />
    </>
  )
}

/** Lesson 5's second calculator (method fy_eps_pe_disc, invest3 §3.2): one named fiscal year's consensus EPS × exit P/E,
 * discounted over the years to that year's end. INFO beside the course calculator unless value.method selects it. */
function SecondWayCard({ criteria, price, eps, inputs, asOf }: { criteria: LtCriteria; price: number | null; eps: number | null; inputs: LtInputs | null; asOf?: string }) {
  const t = useT()
  const r = useMemo(() => valueByMethod(criteria, { price, eps, inputs, asOf }), [criteria, price, eps, inputs, asOf])
  const sw = r.secondWay
  if (!sw) return null
  const gates = r.method === VALUE_METHOD_2
  const min = criteria.value.minMarginPct
  const pc = (x: number) => signedPct(x / 100, 1)
  const head = (
    <div className="card-head">
      <h3 className="card-title">{t('Second way (lesson 5)')}</h3>
      {sw.ok && <span className={`top10-chip ${sw.value.pass ? 'ok' : 'danger'}`}>{sw.value.pass ? t('Passes the {x}% margin', { x: min }) : t('Below the {x}% margin', { x: min })}</span>}
    </div>
  )
  const gate = (
    <p className="lt-gate">
      <span className={`top10-chip ${gates ? 'ok' : 'muted'}`}>{gates ? t('The value rule gates on this calculator') : t('Shown only')}</span>
      <span className="lt-src" dir="ltr">{SRC_SECOND}</span>
    </p>
  )
  const formula = t('Value today = FY EPS × exit P/E ÷ (1 + WACC)^years; margin = value today ÷ price − 1 (lesson5-options@1:18:18–1:25:04).')
  if (!sw.ok) {
    return (
      <article className="card lt-value lt-second">
        {head}{gate}
        <p className="warning">{t('The second way needs: {list}', { list: sw.missing.map(m => t(SW_MISSING_TEXT[m])).join(', ') })}</p>
        <p className="hint">{formula}</p>
      </article>
    )
  }
  const v = sw.value
  return (
    <article className="card lt-value lt-second">
      {head}{gate}
      <div className="lt-tiles">
        <div className="lt-tile"><span>{t('EPS year')}</span><b dir="ltr">{v.label} · {num2(v.epsFY)}</b><span>{t('{n} analysts · ends {d}', { n: v.analysts, d: v.periodEnd })}</span></div>
        <div className="lt-tile"><span>{t('Years to that year’s end')}</span><b dir="ltr">{num2(v.years, 1)}</b></div>
        <div className="lt-tile"><span>{t('Value today')}</span><b dir="ltr">{money(v.valueToday)}</b></div>
        <div className="lt-tile"><span>{t('Margin over the price')}</span><b dir="ltr" className={v.pass ? 'positive' : 'warn'}>{pc(v.marginPct)}</b></div>
        <div className="lt-tile"><span>{t('Price for a {x}% margin', { x: min })}</span><b dir="ltr">{money(v.buyBelow)}</b></div>
      </div>
      <p className="lt-formula" dir="ltr">
        {num2(v.epsFY)} × {num2(v.exitPe, 1)} = {money(v.futureValue)} ÷ (1 + {num2(v.r * 100, 2)}%)^{num2(v.years, 1)} = {money(v.valueToday)}{price != null ? ` · ${money(price)}` : ''}
      </p>
      {v.warnings.length > 0 && (
        <WarnList items={v.warnings.map(w => ({ sev: severityOf(w), text: t(WARN_TEXT[w as ValueWarning] ?? w, { n: criteria.analysts.warnUnder, m: criteria.analysts.cautionUnder, w: criteria.value.fallbackWaccPct ?? '—' }) }))} />
      )}
      <p className="hint">{formula} {t('The years run to the last day of the fiscal year’s month, rounded to 0.1 (assumption).')} {t('A rule check, not a price target.')}</p>
    </article>
  )
}

/** The workshops' relative checks (invest3 §2.6): PEG and LTG against the sector medians copied from SA, the forward-P/E
 * path against the sector forward P/E, the GAAP gap and the "P/E under 10" anchor. All shown, none gate. Same inputs as
 * ltRules.screenOne: medians older than stats.saMedianMaxDays count as missing, PEG uses firstYear (a loss or
 * single-analyst FY1 gives no PEG), and the screen's own statuses are shown when `rules` is passed. */
function RelativeCard({ criteria: c, price, eps, inputs, asOf, rules }: {
  criteria: LtCriteria; price: number | null; eps: number | null; inputs: LtInputs | null; asOf?: string; rules: RuleResult[] | null
}) {
  const t = useT()
  const rawMed = inputs?.sectorMed ?? null
  const med = asOf ? freshSectorMed(rawMed, c, asOf) : null
  const staleMed = !!rawMed && !med
  const ests = inputs ? inputEstimates(inputs) : []
  const adj = inputs?.ttmEpsAdj != null && inputs.ttmEpsAdj > 0 ? inputs.ttmEpsAdj : null
  const peEps = adj ?? (eps != null && eps > 0 ? eps : null)
  const pe = price != null && price > 0 && peEps != null ? price / peEps : null
  const points = price != null && price > 0 ? forwardPoints(price, ests) : []
  const e1 = firstYear(ests, c.analysts.ignoreSingle)
  const ltg = inputs?.ltgPct ?? null
  const ruleOf = (id: string) => rules?.find(r => r.id === id) ?? null
  const numV = (r: RuleResult | null, k: string): number | null => { const x = r?.v[k]; return typeof x === 'number' && Number.isFinite(x) ? x : null }
  const pegRule = ruleOf('peg'), ltgRule = ruleOf('ltg'), gapRule = ruleOf('gaapGap')
  const localPeg = pegFwd(e1 && price != null && price > 0 ? price / e1.avg : null, ltg)
  const peg = pegRule ? numV(pegRule, 'peg') : localPeg
  const pegMed = pegRule ? numV(pegRule, 'med') : med?.pegFwd ?? null
  const ltgMed = ltgRule ? numV(ltgRule, 'med') : med?.ltgPct ?? null
  const pegSt: RuleStatus = pegRule?.st ?? (e1 == null || price == null || ltg == null || med?.pegFwd == null ? 'unknown' : ltg <= 0 ? 'na' : localPeg != null && localPeg <= med.pegFwd + 1e-9 ? 'pass' : 'fail')
  const ltgSt: RuleStatus = ltgRule?.st ?? (ltg == null || med?.ltgPct == null ? 'unknown' : ltg >= med.ltgPct ? 'pass' : 'fail')
  const gap = gapRule ? numV(gapRule, 'gapPct') : gaapGapPct(eps, adj)
  const adjRaw = inputs?.ttmEpsAdj != null && Number.isFinite(inputs.ttmEpsAdj) ? inputs.ttmEpsAdj : null
  const gaapLoss = eps != null && eps <= 0 && adj != null
  const gapSt: RuleStatus = gapRule?.st ?? (eps != null && eps <= 0 ? (adjRaw == null ? 'unknown' : adjRaw > 0 ? 'fail' : 'na') : gap == null ? 'unknown' : gap < c.gaapGap.flagPct ? 'pass' : 'fail')
  const path = med?.peFwd != null && med.peFwd > 0 ? forwardPath(points, med.peFwd, { focusYears: c.fwdPath.focusYears, ignoreUnder: c.fwdPath.ignoreYearUnder }) : null
  const outlook = med?.peTtm != null && med.peFwd != null && med.peTtm > 0 && med.peFwd > 0 ? sectorOutlook(med.peTtm, med.peFwd) : null
  const kept = new Set((path?.kept ?? points.filter(p => p.analysts >= c.fwdPath.ignoreYearUnder)).map(p => p.label))
  const focus = new Set([...kept].slice(0, c.fwdPath.focusYears))
  const good = c.peVsSector.goodAbsolutePe
  const src = (k: string) => CRITERIA_SOURCES_V2[k] ?? 'A'
  const row = (key: string, st: RuleStatus, label: string, detail: string, srcKey: string) => (
    <li key={key} className={`lt-rule ${st}`}>
      <span className="lt-mark" aria-hidden="true">{MARK[st]}</span>
      <span>{label} <span className="subtle">· {detail}</span></span>
      <span className="lt-src" dir="ltr">{src(srcKey)}</span>
    </li>
  )
  const n1 = (x: number | null | undefined) => (x == null ? '—' : num2(x, 1))

  return (
    <article className="card lt-relative">
      <h3 className="card-title">{t('Against the sector (workshops)')}</h3>
      {pe != null && good != null && pe < good && (
        <p><span className="top10-chip ok">{t('P/E under {x}', { x: good })}</span> <span className="subtle">{t('An anchor from the workshop, shown only.')}</span> <span className="lt-src" dir="ltr">{src('peVsSector.goodAbsolutePe')}</span></p>
      )}
      <ul className="check-list lt-rules">
        {c.peg.mode !== 'off' && row('peg', pegSt, t('PEG (forward P/E ÷ LTG) at or under the sector’s'), t('{a} vs sector {b}', { a: peg == null ? '—' : num2(peg, 2), b: pegMed == null ? '—' : num2(pegMed, 2) }), 'peg.mode')}
        {c.ltg.mode !== 'off' && row('ltg', ltgSt, t('Long-term EPS growth at or above the sector’s'), t('{a} vs sector {b}', { a: ltg == null ? '—' : `${num2(ltg, 1)}%`, b: ltgMed == null ? '—' : `${num2(ltgMed, 1)}%` }), 'ltg.mode')}
        {c.gaapGap.mode !== 'off' && row('gaapGap', gapSt,
          t('Gap between adjusted and GAAP EPS under {x}%', { x: c.gaapGap.flagPct }),
          gaapLoss && adj != null && adj > 0 ? t('GAAP EPS is a loss while the adjusted EPS is positive (assumption: counts as flagged)') : t('{a} (GAAP {g}, adjusted {d})', { a: gap == null ? '—' : `${num2(gap, 2)}%`, g: eps == null ? '—' : num2(eps), d: adj == null ? '—' : num2(adj) }),
          'gaapGap.mode')}
      </ul>
      {staleMed && <p className="warning">{t('The sector medians are from {d}, older than {n} days, so they count as missing. Copy them again from Seeking Alpha.', { d: rawMed!.asOf, n: c.stats.saMedianMaxDays })}</p>}
      {(pegSt === 'unknown' || ltgSt === 'unknown') && !staleMed && <p className="hint">{t('Type the sector medians from the stock’s Seeking Alpha pages and the LTG in the inputs to compare.')}</p>}

      {c.fwdPath.mode !== 'off' && (
        <>
          <h4 className="ai-sub">{t('Forward P/E path')}</h4>
          {points.length === 0 ? <p className="subtle">{t('No estimate years yet.')}</p> : (
            <div className="table-scroll">
              <table className="lt-tri lt-fwd">
                <thead><tr><th>{t('Year')}</th><th className="num">{t('Forward P/E')}</th><th className="num">{t('Analysts')}</th><th></th></tr></thead>
                <tbody>
                  {points.map(p => {
                    const ignored = !kept.has(p.label)
                    return (
                      <tr key={p.label} className={ignored ? 'lt-dropped' : focus.has(p.label) ? 'lt-focus' : ''}>
                        <th scope="row" dir="ltr">{p.label}</th>
                        <td className="num" dir="ltr">{num2(p.pe, 2)}</td>
                        <td className="num" dir="ltr">{p.analysts}</td>
                        <td className="subtle">{ignored ? t('Fewer than {n} analysts: ignored', { n: c.fwdPath.ignoreYearUnder }) : path && p.pe <= path.sectorFwdPe ? t('At or under the sector') : ''}</td>
                      </tr>
                    )
                  })}
                  <tr className="lt-sector-line"><th scope="row">{t('Sector forward P/E')}</th><td className="num" dir="ltr">{n1(med?.peFwd)}</td><td></td><td className="subtle">{med?.asOf ? t('SA, as of {d}', { d: med.asOf }) : ''}</td></tr>
                </tbody>
              </table>
            </div>
          )}
          {path ? (
            <ul className="lt-list subtle">
              <li>{path.withinFocus ? t('One of the first {n} years is at or under the sector forward P/E.', { n: c.fwdPath.focusYears }) : t('None of the first {n} years is at or under the sector forward P/E.', { n: c.fwdPath.focusYears })}</li>
              <li>{path.firstAtOrBelow ? t('First year at or under the sector: {y} (year {k} on the path).', { y: path.firstAtOrBelow, k: path.yearsToSector ?? '—' }) : t('No year on the path reaches the sector forward P/E.')}</li>
              {path.kept.length > 1 && <li>{path.falling ? t('The forward P/E falls every year.') : t('The forward P/E does not fall every year.')}</li>}
            </ul>
          ) : points.length > 0 && <p className="hint">{t('Type the sector forward P/E from SA to compare the path.')}</p>}
          {outlook && <p className={outlook === 'worse' ? 'warning' : 'subtle'}>{outlook === 'worse' ? t('Sector forward P/E {f} is above its TTM P/E {p}: the sector’s earnings are expected to worsen (invest-workshop-1@1:13:43–1:13:56).', { f: n1(med?.peFwd), p: n1(med?.peTtm) }) : t('Sector forward P/E {f} is not above its TTM P/E {p}.', { f: n1(med?.peFwd), p: n1(med?.peTtm) })}</p>}
          <p className="hint"><span className="lt-src" dir="ltr">{src('fwdPath.mode')}</span></p>
        </>
      )}
      <p className="hint">{t('P/E basis: adjusted TTM EPS when typed, else GAAP TTM (assumption). Score and info checks; none of them gates.')} <Term id="ttm" /></p>
    </article>
  )
}

/** The g currency warning (damodaran-additions-spec §ג, Damodaran V-s8): the filings are in another currency, or the
 * company files a 20-F / 40-F. Two optional inflation fields with no defaults; with both, g in dollars is shown as
 * information. Nothing is saved and the calculator keeps the g that was entered. */
function CurrencyNote({ cur, ltgPct }: { cur: string; ltgPct: number | null }) {
  const t = useT()
  const id = useId()
  const [us, setUs] = useState('')
  const [local, setLocal] = useState('')
  const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')) / 100)
  const gu = gUsd(ltgPct == null ? null : ltgPct / 100, num(us), num(local))
  return (
    <div className="warning lt-cur">
      <p>{cur === 'USD'
        ? <>{t('Foreign filer: the filings are in dollars, but the business may grow in a local currency.')} {t('A WACC in dollars needs g in dollars:')}</>
        : t('The filings are in {cur}. If the g entered is EPS growth in the local currency, a WACC in dollars needs g in dollars:', { cur })}</p>
      <p className="lt-formula" dir="ltr">g_USD = (1 + g_local) × (1 + π_US) ÷ (1 + π_local) − 1</p>
      <div className="lt-cur-fields">
        <label htmlFor={`${id}-us`}>{t('US inflation % (optional)')}</label>
        <input id={`${id}-us`} inputMode="decimal" dir="ltr" value={us} onChange={e => setUs(e.target.value)} />
        <label htmlFor={`${id}-loc`}>{t('Local inflation % (optional)')}</label>
        <input id={`${id}-loc`} inputMode="decimal" dir="ltr" value={local} onChange={e => setLocal(e.target.value)} />
      </div>
      <p className="hint">{gu == null
        ? t('No inflation rate is filled in for you: enter both to see g in dollars.')
        : t('g in dollars: {g}. Information only: the calculator uses the g entered.', { g: signedPct(gu, 2) })}</p>
    </div>
  )
}
