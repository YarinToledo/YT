import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { money, num2 } from '../../lib/format'
import { isDemo } from '../../lib/data'
import { etDay } from '../../lib/marketClock'
import { activeCriteria, CHECKLIST_ORDER } from '../../lib/ltCriteria'
import type { LtInputs, ScreenRow } from '../../lib/ltTypes'
import {
  checkOne, epsOf, inputsFor, latestInputs, loadLt, loadPrices, loadSnapFacts, metricsFor, parseNum, sameInputs, screenUniverse, valueFor,
  type LtData, type LtScreen, type PriceInfo, type SnapFacts,
} from '../../lib/ltApi'
import { demoScreen } from '../../lib/ltDemo'
import { companyKey } from '../../lib/shareClass'
import { marginMissingReason } from '../../lib/analyzeView'
import { sustainProp } from '../../lib/ltSustainView'
import { assess, type Draft, type Policy } from '../../lib/research/engine'
import ValueCard from '../longterm/ValueCard'
import InputsForm from '../longterm/InputsForm'
import { SourceChips } from '../longterm/RulesTab'
import { CHECK_SRC, CHECK_TEXT, checklistState, RuleEvidence, SCREEN_CLS, SCREEN_TEXT } from '../longterm/StockTab'
import { Section } from './Section'

type Load = { state: 'loading' } | { state: 'error'; reason: string; vars?: Record<string, string | number> } | { state: 'ready'; data: LtData }

/** Sections 5 and 6 of the stock analysis: the long-term calculators and rule checks for one symbol, the same
 * components and data as the long-term plan's Stock tab (lt_metrics, the active rule set, the saved inputs). The
 * long-term data is read only when one of the two sections is opened. Loaded lazily (it carries the rule engine). */
export default function LongTermSections({ symbol: s, openValue, openRules, onToggle, research, onSaved, snapshotPrice }: {
  symbol: string
  /** The analysis screen's provider price, used only when the long-term data has no price for the symbol. */
  snapshotPrice: number | null
  openValue: boolean
  openRules: boolean
  onToggle(section: 'value' | 'rules', open: boolean): void
  /** The research draft when it is about this symbol, and the active policy (for the bear/base/bull range). */
  research: { draft: Draft | null; policy: Policy | null; state: 'loading' | 'ready' | 'error' }
  /** Called after the calculator inputs were saved (the page re-reads the projections). */
  onSaved(): Promise<void> | void
}) {
  const t = useT()
  const [today] = useState(() => etDay(Date.now()))
  const [load, setLoad] = useState<Load | null>(null)
  const wanted = openValue || openRules

  const reload = useCallback(async () => {
    try {
      const data = await loadLt(today)
      setLoad(data.error ? { state: 'error', reason: data.error } : data.missing ? { state: 'error', reason: data.missing.key, vars: data.missing.vars } : { state: 'ready', data })
    } catch (e) { setLoad({ state: 'error', reason: (e as Error).message }) }
  }, [today])
  useEffect(() => {
    if (!wanted || load) return
    setLoad({ state: 'loading' })
    reload()
  }, [wanted, load, reload])

  const sections = (value: ReactNode, rules: ReactNode) => (
    <>
      <Section id="value" n={5} title="My assumptions and value" note="Your value range and the course calculator, each with its own margin definition" collapsible open={openValue} onToggle={o => onToggle('value', o)}>
        {value}
      </Section>
      <Section id="rules" n={6} title="Rule checks" note="The lesson rules and the hand checklist; a check, not a recommendation" collapsible open={openRules} onToggle={o => onToggle('rules', o)}>
        {rules}
      </Section>
    </>
  )
  if (!load || load.state === 'loading') { const l = <p className="subtle" role="status">{t('Loading the long-term data…')}</p>; return sections(l, l) }
  if (load.state === 'error') { const e = <p className="az-reason" role="alert"><span aria-hidden="true">! </span>{t('The long-term data could not be loaded: {msg}', { msg: t(load.reason, load.vars) })}</p>; return sections(e, e) }
  return <StockLt key={s} s={s} data={load.data} today={today} sections={sections} research={research} snapshotPrice={snapshotPrice} onSaved={async () => { await reload(); await onSaved() }} />
}

function StockLt({ s, data, today, sections, research, onSaved, snapshotPrice }: {
  s: string
  snapshotPrice: number | null
  data: LtData
  today: string
  sections(value: ReactNode, rules: ReactNode): ReactElement
  research: { draft: Draft | null; policy: Policy | null; state: 'loading' | 'ready' | 'error' }
  onSaved(): Promise<void>
}) {
  const t = useT()
  const criteria = useMemo(() => activeCriteria(data.criteriaRows).criteria, [data])
  const inputsMap = useMemo(() => latestInputs(data.inputs), [data])
  const screen = useMemo<LtScreen | null>(() => {
    if (Object.keys(data.metrics).length) return screenUniverse(data.metrics, criteria, inputsMap, today)
    return isDemo ? { rows: demoScreen(today), stats: { minN: 0, universe: {}, sectors: {} }, ctx: { today } } : null
  }, [data, criteria, inputsMap, today])
  const m = metricsFor(data.metrics, s)
  const saved = inputsFor(inputsMap, s)
  const k = companyKey(s)
  const [draft, setDraft] = useState<LtInputs | null>(null)
  const [price, setPrice] = useState<PriceInfo | null>(null)
  const [facts, setFacts] = useState<SnapFacts | null>(null)
  const [snapError, setSnapError] = useState<string | null>(null)
  const [typedPrice, setTypedPrice] = useState('')
  const inputs = draft ?? saved?.data ?? null
  const typing = !!draft && !sameInputs(draft, saved?.data)
  const row = useMemo<ScreenRow | null>(() => {
    if (!screen) return null
    if (m && typing && draft && Object.keys(data.metrics).length) return checkOne(m, screen.stats, criteria, draft, screen.ctx)
    return screen.rows.find(r => companyKey(r.s) === k) ?? null
  }, [screen, m, typing, draft, criteria, data.metrics, k])

  useEffect(() => {
    let alive = true
    loadPrices([s], today).then(r => { if (alive) setPrice(r.prices[s] ?? null) }).catch(() => {})
    if (!isDemo && !m) loadSnapFacts(s).then(x => { if (alive) setFacts(x) }).catch(e => { if (alive) setSnapError((e as Error).message) })
    return () => { alive = false }
    // Once per symbol; m is read only to skip the snapshot call.
  }, [s, today]) // eslint-disable-line react-hooks/exhaustive-deps

  const f = facts ?? undefined
  const typed = parseNum(typedPrice)
  const px = typed != null && typed > 0 ? typed : price?.price ?? m?.price ?? f?.price ?? snapshotPrice ?? null
  const pxSrc = typed != null && typed > 0 ? t('typed, not saved') : price?.src === 'lt_prices' ? t('IBKR close {d}', { d: price.day ?? '' }) : price?.src === 'quote' ? t('latest quote') : price?.src === 'demo' ? t('fictional') : m?.price != null ? t('close {d}', { d: m.day ?? '' }) : f?.price != null || snapshotPrice != null ? t('market-data snapshot') : null
  const eps = epsOf(m, f)
  const epsNote = eps.src === 'sec_ttm' ? t('EPS {e}: GAAP diluted, last 12 months, from SEC filings (period to {d}).', { e: num2(eps.eps), d: eps.year ?? '—' })
    : eps.src === 'snapshot_fy' ? t('EPS {e}: GAAP diluted for fiscal year {y}, from the market-data snapshot (the lesson’s example used a fiscal-year figure).', { e: num2(eps.eps), y: eps.year ?? '—' })
      : null
  const outcome = useMemo(() => valueFor({ price: px, metrics: m, facts: f, inputs, criteria }), [px, m, f, inputs, criteria])

  const rulesBody = (
      <div className="az-lt">
        {row ? (
          <>
            <p className="az-proj-meta"><span className={`top10-chip ${SCREEN_CLS[row.status]}`}>{t(SCREEN_TEXT[row.status])}</span> <span className="subtle">{t('Status under the active rule set, not advice')}</span></p>
            <RuleEvidence row={row} draft={typing} lc={m?.lc} />
          </>
        ) : (
          <p className="az-empty-line">{m == null && Object.keys(data.metrics).length > 0
            ? t('{s} is not in the collected data yet, so the rule screen has not checked it. “Collect its data” adds it to the next build.', { s })
            : t('The rule screen has no data yet, so no rule was checked.')}</p>
        )}
        <article className="card">
          <h3 className="card-title">{t('Checks the lessons do by hand')}</h3>
          <ol className="lt-checklist">{CHECKLIST_ORDER.map(c => {
            const st = checklistState(c, inputs?.checklist, criteria)
            return (
              <li key={c}>
                {st && <span className={`lt-mark ${st.done ? 'pass' : 'unknown'}`} aria-hidden="true">{st.done ? '✓' : '·'}</span>}
                {st && <span className="lt-sr">{t(st.done ? 'Done' : 'Not done')}: </span>}
                {t(CHECK_TEXT[c])} {st?.note && <span className="subtle">· {t(st.note.key, st.note.vars)}</span>} <SourceChips src={CHECK_SRC[c]} />
              </li>
            )
          })}</ol>
        </article>
        <p className="hint"><Link to={`/long-term?tab=stock&s=${encodeURIComponent(s)}`}>{t('Open it in the long-term plan')}</Link> · {t('Plan pins and “Collect its data” are there.')}</p>
      </div>
  )

  const rd = research.draft
  const assessment = rd && research.policy ? assess(rd, research.policy) : null
  const valueBody = (
    <div className="az-lt">
      <article className="card az-range">
        <h3 className="card-title">{t('My value range (research framework)')}</h3>
        <p className="az-def"><b>{t('Margin here')}:</b> {t('conservative value ÷ price − 1: the upside to your own lowest estimate, the same formula as the course calculator.')}</p>
        {research.state === 'loading' ? <p className="subtle" role="status">{t('Loading…')}</p>
          : research.state === 'error' ? <p className="az-reason"><span aria-hidden="true">! </span>{t('Your research draft could not be loaded.')}</p>
            : rd && (rd.bear || rd.base || rd.bull) ? (
              <>
                <dl className="az-figs">
                  <div className="az-fig"><dt>{t('Conservative scenario')}</dt><dd className="az-num">{rd.bear ? <bdi>${rd.bear}</bdi> : t('Not entered')}</dd></div>
                  <div className="az-fig"><dt>{t('Base scenario')}</dt><dd className="az-num">{rd.base ? <bdi>${rd.base}</bdi> : t('Not entered')}</dd></div>
                  <div className="az-fig"><dt>{t('Optimistic scenario')}</dt><dd className="az-num">{rd.bull ? <bdi>${rd.bull}</bdi> : t('Not entered')}</dd></div>
                  <div className="az-fig"><dt>{t('Price entered')}</dt><dd className="az-num">{rd.price ? <><bdi>${rd.price}</bdi>{rd.asOf && <small className="az-basis"><bdi>{rd.asOf.replace('T', ' ')}</bdi></small>}</> : t('Not entered')}</dd></div>
                  <div className="az-fig"><dt>{t('Margin vs. your conservative value')}</dt><dd className="az-num">{assessment?.margin == null
                    ? <span className="az-missing"><span>{t('Not available')}</span><small>{t(marginMissingReason(rd))}</small></span>
                    : <b dir="ltr" className={assessment.margin < 0 ? 'negative' : ''}>{num2(assessment.margin, 1)}%</b>}</dd></div>
                </dl>
                {rd.valuationNotes && <p className="az-user-text" dir="auto">{rd.valuationNotes}</p>}
              </>
            ) : <p className="az-not-entered"><b>{t('Not entered')}</b> <span className="subtle">{t('No bear/base/bull values for this stock in your research draft.')}</span></p>}
        <p className="hint"><Link to={`/research?s=${encodeURIComponent(s)}`}>{t('Edit the range in research')}</Link></p>
      </article>

      <p className="az-def"><b>{t('Margin in the course calculator')}:</b> {t('fair value ÷ price − 1: how far the calculated fair value is above the price. A different definition from the one above.')}</p>
      <p className="subtle">{t('Price')}: {px != null ? <bdi>{money(px)}</bdi> : t('Not loaded')}{pxSrc && <> · {pxSrc}</>}</p>
      {px == null && (
        <div className="field lt-typed-price">
          <label htmlFor="az-typed-price">{t('No price loaded. Type one to run the calculator (not saved).')}</label>
          <input id="az-typed-price" inputMode="decimal" value={typedPrice} onChange={e => setTypedPrice(e.target.value)} />
        </div>
      )}
      {snapError && <p className="hint">{t('Company data could not be loaded for: {s}', { s })} ({t(snapError)})</p>}
      <ValueCard outcome={outcome} criteria={criteria} price={px} epsNote={epsNote} inputs={inputs} eps={eps.eps} asOf={today} rules={row?.rules ?? null} lc={m?.lc} currency={m ?? null} sustain={sustainProp(m?.gs)} />
      <div id="az-inputs">
        <InputsForm symbol={s} company={m?.name ?? f?.name ?? null} demo={isDemo} saved={saved} today={today} gaapNote={epsNote ?? t('No GAAP EPS loaded yet: the calculator uses the adjusted EPS you type.')} fallbackWaccPct={criteria.value.fallbackWaccPct} onDraft={setDraft} onSaved={onSaved} />
      </div>
    </div>
  )
  return sections(valueBody, rulesBody)
}
