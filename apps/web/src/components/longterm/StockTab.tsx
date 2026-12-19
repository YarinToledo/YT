import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import ValueCard from './ValueCard'
import ImpliedHeadline from './ImpliedHeadline'
import ReverseDcf from './ReverseDcf'
import IndustryCard from './IndustryCard'
import { FIN_RULE_IDS, INDUSTRY_TEXT } from '../../lib/ltIndustryView'
import InputsForm from './InputsForm'
import { SourceChips } from './RulesTab'
import { LifeCycleCard, StageChip, ValidityNote } from './LifeCycle'
import { useT } from '../../lib/i18n'
import { usePref } from '../../lib/prefs'
import { isTop10List, type Top10List } from '../../lib/top10'
import { CHECKLIST_ORDER, CRITERIA_SOURCES_V2, type LtCriteria } from '../../lib/ltCriteria'
import { emptyPins, isLtExtras, isLtPins, LT_EXTRAS_MAX, LT_PINS_MAX, type LtChecklist, type LtInputs, type LtPins, type RuleResult, type RuleStatus, type ScreenRow, type ScreenStatus } from '../../lib/ltTypes'
import ValuationBridge from "./ValuationBridge"
import { checkOne, epsOf, sameInputs, heldSymbols, inputsFor, loadPrices, loadSnapFacts, metricsFor, parseNum, valueFor, type LtScreen, type PriceInfo } from '../../lib/ltApi'
import { DEMO_SYMBOLS } from '../../lib/ltDemo'
import { companyKey, isSymbol, toAppSymbol } from '../../lib/shareClass'
import { compact, money, num2 } from '../../lib/format'
import type { LtCtx } from '../../pages/LongTerm'
import type { LtLifeCycle, LtIndustry } from '../../lib/ltTypes'
import { validityOf, INTCOV_NOTE, INTCOV_RULE_IDS } from '../../lib/ltValidity'
import { LabelTerm } from '../Term'
import { sustainProp } from '../../lib/ltSustainView'

export const SCREEN_TEXT: Record<ScreenStatus, string> = {
  pass: 'Passes',
  near: 'One step short',
  data: 'Needs data',
  fail: 'Fails a gate',
}
export const SCREEN_CLS: Record<ScreenStatus, string> = { pass: 'ok', near: 'warn', data: 'muted', fail: 'danger' }
const RULE_MARK: Record<RuleStatus, string> = { pass: '✓', fail: '✗', na: 'n/a', unknown: '?' }
export const RULE_TEXT: Record<string, string> = {
  cap: 'Market cap above the floor',
  capPreferred: 'Market cap above the preferred size',
  profit: 'Profitable (net income above 0)',
  prof: 'Profitability grade against the sector',
  growth: 'Growth grade against the sector',
  val: 'Valuation against the sector',
  sector: 'Most measures above the sector median',
  netMargin: 'Net margin at or above the sector median',
  ltg: 'Long-term EPS growth at or above the sector',
  peg: 'PEG at or below the sector',
  fwd: 'Forward EPS rising',
  fwdPath: 'Forward P/E reaches the sector within the first years',
  peVsSector: 'P/E against the sector',
  gaapGap: 'GAAP and adjusted EPS close together',
  debt: 'Debt',
  ocfNi: 'Operating cash flow ÷ net income',
  current: 'Current ratio',
  quick: 'Quick ratio',
  trend: 'Multi-year trend',
  value: 'Course calculator margin',
  secondWay: 'Second way (lesson 5) margin',
  analysts: 'Analysts on the estimates',
  coverage: 'Analyst coverage of 10 or more',
  articles: 'Analyses read: for and against',
  thesis: 'Thesis and risks written',
  riskFlags: 'Country risk and cyclical business',
  chart: 'Price chart looked at',
}
/** The criteria leaf whose citation each rule shows. */
const RULE_SRC: Record<string, string> = {
  cap: 'cap.min', capPreferred: 'cap.preferredMin', profit: 'profit.mode', prof: 'prof.minGrade', growth: 'growth.minGrade', val: 'val.minGrade',
  sector: 'sector.minShareAboveMedian', netMargin: 'netMargin.mode', ltg: 'ltg.mode', peg: 'peg.mode', fwd: 'fwd.mode', fwdPath: 'fwdPath.mode',
  peVsSector: 'peVsSector.mode', gaapGap: 'gaapGap.flagPct', debt: 'debt.maxDebtToCap', ocfNi: 'ocfNi.min', current: 'current.min', quick: 'quick.min',
  trend: 'trend.mode', value: 'value.minMarginPct', secondWay: 'value.secondWay.mode', analysts: 'analysts.warnUnder', coverage: 'analysts.cautionUnder',
  articles: 'articles.minTotal', thesis: 'thesis.mode', riskFlags: 'riskFlags.mode', chart: 'signals.chart',
}
const ruleSource = (id: string): string | undefined => {
  const p = RULE_SRC[id] ?? `${id}.mode`
  return CRITERIA_SOURCES_V2[p] ?? Object.entries(CRITERIA_SOURCES_V2).find(([k]) => k.startsWith(`${p.split('.')[0]}.`))?.[1]
}
type Group = 'gates' | 'prof' | 'growth' | 'val' | 'balance' | 'context'
const GROUP_TEXT: Record<Group, string> = {
  gates: 'Must rules',
  prof: 'Profitability',
  growth: 'Growth',
  val: 'Valuation',
  balance: 'Balance sheet',
  context: 'Context and checklist',
}
const GROUP_OF: Record<string, Group> = {
  profit: 'prof', prof: 'prof', netMargin: 'prof', sector: 'prof',
  growth: 'growth', ltg: 'growth', fwd: 'growth', fwdPath: 'growth', trend: 'growth',
  val: 'val', peVsSector: 'val', peg: 'val', value: 'val', secondWay: 'val', gaapGap: 'val',
  debt: 'balance', ocfNi: 'balance', current: 'balance', quick: 'balance',
}
const MODE_TEXT: Record<string, string> = { gate: 'Must', score: 'Should', info: 'Info', off: 'Off' }
const MED_SRC_TEXT: Record<string, string> = { sector: 'sector', universe: 'all companies', sa: 'Seeking Alpha' }
/** Evidence keys a rule carries (RuleResult.v) and how each reads; keys not listed are left out. */
type Fmt = 'usd' | 'frac' | 'pct' | 'x' | 'n' | 'yes' | 'text'
const EVIDENCE_TEXT: Record<string, string> = {
  cap: 'Market cap', ni: 'Net income', eps: 'EPS', grade: 'Grade', share: 'Share above the median', nm: 'Net margin', ltgPct: 'Long-term growth',
  peg: 'PEG', fwdPe: 'Forward P/E', fy1: 'FY1 EPS', fy2: 'FY2 EPS', sectorFwdPe: 'Sector forward P/E', path: 'Forward P/E by year',
  firstAtOrBelow: 'First year at or below the sector', yearsToSector: 'Years to the sector', dropped: 'Years left out (few analysts)',
  sectorOutlook: 'Sector outlook', pe: 'P/E', basis: 'Basis', growthAbove: 'Growth above the sector', under: 'P/E under',
  gapPct: 'Gap', gaapEps: 'GAAP EPS', adjEps: 'Adjusted EPS', debtCap: 'Debt ÷ market cap', cashDebt: 'Cash ÷ debt', ratio: 'Checked ratio',
  ocfNi: 'OCF ÷ net income', curRatio: 'Current ratio', quick: 'Quick ratio', gmTrend: 'Gross margin change', profYears: 'Profitable years',
  method: 'Calculator', marginPct: 'Margin', buyBelow: 'Price at the minimum margin', label: 'Year',
  analysts: 'Analysts', bull: 'For', bear: 'Against', thesis: 'Thesis', risks: 'Risks', country: 'Country risk', cyclical: 'Cyclical', viewed: 'Looked at',
  med: 'Sector median', min: 'Minimum', max: 'At most', minTotal: 'Analyses, at least', flagPct: 'Flag above',
}
const FMT: Record<string, Fmt> = {
  cap: 'usd', ni: 'usd', eps: 'x', grade: 'text', share: 'frac', nm: 'frac', ltgPct: 'pct', peg: 'x', fwdPe: 'x', fy1: 'x', fy2: 'x', sectorFwdPe: 'x',
  path: 'text', firstAtOrBelow: 'text', yearsToSector: 'n', dropped: 'n', sectorOutlook: 'text', pe: 'x', basis: 'text', growthAbove: 'yes', under: 'x',
  gapPct: 'pct', gaapEps: 'x', adjEps: 'x', debtCap: 'frac', cashDebt: 'x', ratio: 'frac', ocfNi: 'x', curRatio: 'x', quick: 'x', gmTrend: 'frac',
  profYears: 'n', method: 'text', marginPct: 'pct', buyBelow: 'x', label: 'text', analysts: 'n', bull: 'n', bear: 'n',
  thesis: 'yes', risks: 'yes', country: 'yes', cyclical: 'yes', viewed: 'yes', minTotal: 'n', flagPct: 'pct',
}
/** min, med and max read in the unit of the rule they belong to. */
const UNIT_OF: Record<string, Fmt> = {
  cap: 'usd', capPreferred: 'usd', prof: 'text', growth: 'text', val: 'text', sector: 'frac', netMargin: 'frac', ltg: 'pct', peg: 'x', peVsSector: 'x',
  debt: 'frac', ocfNi: 'x', current: 'x', quick: 'x', value: 'pct', analysts: 'n', coverage: 'n',
}
const EVIDENCE_VALUE_TEXT: Record<string, string> = {
  gaap: 'GAAP', non_gaap: 'non-GAAP', net: 'net', gross: 'gross', worse: 'expected to get worse', not_worse: 'not expected to get worse',
  eps5y_pe_wacc: 'course calculator', fy_eps_pe_disc: 'second way',
}
export const CHECK_TEXT: Record<string, string> = {
  universe: 'In the universe: a US-listed company above the ~$300M floor',
  thesis: 'An economic reason to own it and its risks, in your own words',
  fairValue: 'Course calculator: a margin of at least 40% at the middle multiple',
  estimates: 'At least 5 analysts on the estimates, and forward EPS rising',
  statements: 'Statements: revenue and margins over the years, operating cash flow against net income, debt',
  sectorRelative: 'Margins and growth against the sector median',
  valuationContext: 'P/E against the sector, with the growth in mind',
  ratingSites: 'Rating sites, for context only',
  articles: 'Read at least 4 analyses: 2 for and 2 against',
  chart: 'Look at the price chart, for context only: no direction rule',
  guidance: 'Company guidance from the latest report',
}
export const CHECK_SRC: Record<string, string> = {
  universe: 'find-stocks-1@01:17', thesis: 'invest-edu@00:00–01:57; invest-workshop-1@1:27:47–1:27:57', fairValue: 'invest-summary@02:27–02:36',
  estimates: 'future-earnings@01:24–01:55; invest-workshop-2@1:38:01–1:38:24', statements: 'invest-summary@03:42–08:13',
  sectorRelative: 'profitability@10:14–10:39', valuationContext: 'invest-summary@08:35–09:57', ratingSites: 'invest-edu@26:57–27:17',
  articles: 'invest-summary@13:37–13:44; invest-workshop-2@1:29:04–1:29:06', chart: 'invest-workshop-1@1:27:58–1:28:07',
  guidance: 'financial-reports@01:45–02:37',
}
const isTop10OrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)
/** Fallbacks that stay the same object on every render (usePref returns them as is when nothing is stored). */
const NO_PINS: LtPins = emptyPins()
const NO_EXTRAS: string[] = []

/** The rule screen of every loaded lt_metrics row with the active rules and saved inputs, computed once in the page
 * (LongTerm.tsx) so every tab reads the same rows (design-longSpec §1). */
export const useScreen = (ctx: LtCtx): LtScreen | null => ctx.screenFull

/** Stock tab (spec §5): price, size and sector with their sources, the pins, every rule check with its evidence and
 * citation, the course calculator with typed inputs, and the checklist the lessons do by hand. */
export default function StockTab({ ctx, symbol }: { ctx: LtCtx; symbol: string }) {
  const t = useT()
  const [text, setText] = useState(symbol)
  const [top10] = usePref<Top10List | null>('top10', null, isTop10OrNull)
  const screen = useScreen(ctx)
  useEffect(() => setText(symbol), [symbol])

  const quick = useMemo(() => {
    const list = [...heldSymbols(ctx.trades), ...(top10?.symbols ?? []), ...Object.values(ctx.inputs).map(r => r.symbol), ...(ctx.demo ? DEMO_SYMBOLS : [])]
    const seen = new Set<string>(), out: string[] = []
    for (const s of list) { const k = companyKey(s); if (!seen.has(k)) { seen.add(k); out.push(s) } }
    return out.slice(0, 24)
  }, [ctx.trades, top10, ctx.inputs, ctx.demo])

  function go(e: FormEvent) {
    e.preventDefault()
    const s = toAppSymbol(text)
    if (isSymbol(s)) ctx.openStock(s)
  }

  return (
    <div className="stack lt-tab">
      <article className="card">
        <form className="lt-pick" onSubmit={go}>
          <label htmlFor="lt-symbol" className="lt-sr">{t('Symbol')}</label>
          <input id="lt-symbol" dir="ltr" value={text} onChange={e => setText(e.target.value.toUpperCase())} placeholder="NVDA" autoCapitalize="characters" spellCheck={false} />
          <button type="submit" className="btn">{t('Open the stock')}</button>
        </form>
        {quick.length > 0 && <div className="chips lt-chips">{quick.map(s => <button key={s} type="button" className={`chip${companyKey(s) === companyKey(symbol || '-') ? ' active' : ''}`} dir="ltr" onClick={() => ctx.openStock(s)}>{s}</button>)}</div>}
      </article>
      {symbol ? <StockView key={symbol} ctx={ctx} s={symbol} screen={screen} /> : <div className="card empty bare">{t('Choose a symbol to run the course calculator and see its checks.')}</div>}
    </div>
  )
}

function StockView({ ctx, s, screen }: { ctx: LtCtx; s: string; screen: LtScreen | null }) {
  const t = useT()
  const [pins, setPins] = usePref<LtPins>('ltPins', NO_PINS, isLtPins)
  const [extras, setExtras] = usePref<string[]>('ltExtras', NO_EXTRAS, isLtExtras)
  const [price, setPrice] = useState<PriceInfo | null>(null)
  const [typedPrice, setTypedPrice] = useState('')
  const [snapError, setSnapError] = useState<string | null>(null)
  const [draft, setDraft] = useState<LtInputs | null>(null)
  const m = metricsFor(ctx.data.metrics, s)
  const f = ctx.facts[s]
  const saved = inputsFor(ctx.inputs, s)
  const k = companyKey(s)
  const inputs = draft ?? saved?.data ?? null
  // The saved row comes from the screen; while inputs are being typed the row is checked again against the same stats.
  const typing = !!draft && !sameInputs(draft, saved?.data)
  const row = useMemo<ScreenRow | null>(() => {
    if (!screen) return null
    if (m && typing && draft && Object.keys(ctx.data.metrics).length) return checkOne(m, screen.stats, ctx.criteria, draft, screen.ctx)
    return screen.rows.find(r => companyKey(r.s) === k) ?? null
  }, [screen, m, typing, draft, ctx.criteria, ctx.data.metrics, k])

  useEffect(() => {
    let alive = true
    loadPrices([s], ctx.today).then(r => { if (alive) setPrice(r.prices[s] ?? null) }).catch(() => {})
    if (!ctx.demo && !m && !f) loadSnapFacts(s).then(x => { if (alive) ctx.addFacts({ [s]: x }) }).catch(e => { if (alive) setSnapError((e as Error).message) })
    return () => { alive = false }
    // Once per symbol (the snapshot then sits in ctx.facts); m and f are read only to skip the call.
  }, [s, ctx.today, ctx.demo, ctx.addFacts])

  const typed = parseNum(typedPrice)
  const px = typed != null && typed > 0 ? typed : price?.price ?? m?.price ?? f?.price ?? null
  const pxSrc = typed != null && typed > 0 ? t('typed, not saved') : price?.src === 'lt_prices' ? t('IBKR close {d}', { d: price.day ?? '' }) : price?.src === 'quote' ? t('latest quote') : price?.src === 'demo' ? t('fictional') : m?.price != null ? t('close {d}', { d: m.day ?? '' }) : f?.price != null ? t('market-data snapshot') : null
  const eps = epsOf(m, f)
  const epsNote = eps.src === 'sec_ttm' ? t('EPS {e}: GAAP diluted, last 12 months, from SEC filings (period to {d}).', { e: num2(eps.eps), d: eps.year ?? '—' })
    : eps.src === 'snapshot_fy' ? t('EPS {e}: GAAP diluted for fiscal year {y}, from the market-data snapshot (the lesson’s example used a fiscal-year figure).', { e: num2(eps.eps), y: eps.year ?? '—' })
      : null
  const outcome = useMemo(() => valueFor({ price: px, metrics: m, facts: f, inputs, criteria: ctx.criteria }), [px, m, f, inputs, ctx.criteria])
  const sector = saved?.data.sector ?? m?.sector ?? f?.sector ?? null
  const sectorSrc = saved?.data.sector ? t('your override') : m?.sector ? (m.sectorSrc === 'sic' ? t('SEC industry code (approximate)') : t('GICS')) : f?.sector ? t('market-data profile') : null
  const cap = m?.cap ?? f?.cap ?? null

  const has = (list: string[]) => list.some(x => companyKey(x) === k)
  function toggle(kind: keyof LtPins) {
    const on = has(pins[kind])
    const drop = (list: string[]) => list.filter(x => companyKey(x) !== k)
    const next: LtPins = { ...pins, [kind]: on ? drop(pins[kind]) : [...drop(pins[kind]), s].slice(-LT_PINS_MAX) }
    if (!on && kind === 'include') next.exclude = drop(next.exclude)
    if (!on && kind === 'exclude') { next.include = drop(next.include); next.conviction = drop(next.conviction) }
    setPins(next)
  }
  const extra = has(extras)
  const toggleExtra = () => setExtras(extra ? extras.filter(x => companyKey(x) !== k) : [...extras, s].slice(-LT_EXTRAS_MAX))

  return (
    <>
      <article className="card lt-stock-head">
        <div className="card-head">
          <div>
            <h2 className="card-title"><span dir="ltr">{s}</span>{(m?.name ?? f?.name) && <span className="company"> · {m?.name ?? f?.name}</span>}</h2>
            {row && <span className={`top10-chip ${SCREEN_CLS[row.status]}`}>{t(SCREEN_TEXT[row.status])}</span>}
            {' '}<StageChip lc={m?.lc} cur={m?.cur} cyclical={inputs?.checklist?.cyclical} />
          </div>
        </div>
        <dl className="kv lt-kv">
          <dt>{t('Price')}</dt><dd>{money(px)}{pxSrc && <span className="subtle"> · {pxSrc}</span>}</dd>
          <dt>{t('Market cap')}</dt><dd><span dir="ltr">{cap == null ? '—' : `$${compact(cap)}`}</span>{cap != null && cap < ctx.criteria.cap.smallUnder && <span className="subtle"> · {t('Small company')}</span>}</dd>
          <dt>{t('Sector')}</dt><dd>{sector ?? '—'}{sectorSrc && <span className="subtle"> · {sectorSrc}</span>}</dd>
          <dt>{t('P/E today')}</dt><dd dir="ltr">{px != null && eps.eps != null && eps.eps > 0 ? num2(px / eps.eps, 1) : '—'}</dd>
        </dl>
        <ImpliedHeadline outcome={outcome} />
        <ReverseDcf outcome={outcome} price={px} minMarginPct={ctx.criteria.value.minMarginPct} checkAt={ctx.criteria.value.checkAt} sust={sustainProp(m?.gs)?.gs ?? null} hist={m?.lc ?? null} />
        {px == null && (
          <div className="field lt-typed-price">
            <label htmlFor="lt-typed-price">{t('No price loaded. Type one to run the calculator (not saved).')}</label>
            <input id="lt-typed-price" inputMode="decimal" value={typedPrice} onChange={e => setTypedPrice(e.target.value)} />
          </div>
        )}
        {snapError && <p className="hint">{t('Company data could not be loaded for: {s}', { s })} ({snapError})</p>}
        <div className="lt-pins" role="group" aria-label={t('Plan pins')}>
          <button type="button" className={`btn secondary${has(pins.include) ? ' on' : ''}`} aria-pressed={has(pins.include)} onClick={() => toggle('include')}>{t('Include in the plan')}</button>
          <button type="button" className={`btn secondary${has(pins.exclude) ? ' on' : ''}`} aria-pressed={has(pins.exclude)} onClick={() => toggle('exclude')}>{t('Exclude from the plan')}</button>
          <button type="button" className={`btn secondary${has(pins.conviction) ? ' on' : ''}`} aria-pressed={has(pins.conviction)} onClick={() => toggle('conviction')} disabled={has(pins.exclude)}>{t('High conviction')}</button>
          <button type="button" className={`btn secondary${extra ? ' on' : ''}`} aria-pressed={extra} onClick={toggleExtra}>{t('Collect its data')}</button>
        </div>
        <p className="hint">{t('Included names enter the plan first; excluded names never do. Conviction sizes a slot at 6–7% (risk-diversification@02:41–02:52). Collected names join the SEC and price build.')}</p>
        <div className="btn-row">
          <Link className="btn secondary" to={`/analyze?s=${encodeURIComponent(s)}`}>{t('Stock analysis')}</Link>
          <Link className="btn secondary" to="/research">{t('Company research')}</Link>
        </div>
      </article>

      <LifeCycleCard lc={m?.lc} cur={m?.cur} filed={m?.filed} cyclical={inputs?.checklist?.cyclical} g2Pass={row?.rules.find(r => r.id === 'value')?.st === 'pass'} />

      <IndustryCard ind={m?.ind ?? null} manualCyclical={inputs?.checklist?.cyclical} cap={m?.cap ?? null} cur={m?.cur ?? null} flags={m?.flags ?? []} value={outcome.ok ? outcome.value : null} />

      {row ? <RuleEvidence row={row} draft={typing} lc={m?.lc} fin={m?.ind?.fin ?? null} /> : m == null && Object.keys(ctx.data.metrics).length > 0 && (
        <p className="card hint">{t('{s} is not in the collected data yet, so the rule screen has not checked it. “Collect its data” adds it to the next build.', { s })}</p>
      )}

      {!outcome.ok && <ValuationBridge missing={outcome.missing} eps={eps.eps ?? null} price={px} />}
      <ValueCard outcome={outcome} criteria={ctx.criteria} price={px} epsNote={epsNote} inputs={inputs} eps={eps.eps} asOf={ctx.today} rules={row?.rules ?? null} lc={m?.lc} currency={m ?? null} sustain={sustainProp(m?.gs)} />
      <InputsForm symbol={s} company={m?.name ?? f?.name ?? null} demo={ctx.demo} saved={saved} today={ctx.today} gaapNote={epsNote ?? t('No GAAP EPS loaded yet: the calculator uses the adjusted EPS you type.')} fallbackWaccPct={ctx.criteria.value.fallbackWaccPct} onDraft={setDraft} onSaved={ctx.reload} />

      <article className="card">
        <h3 className="card-title">{t('Checks the lessons do by hand')}</h3>
        <ol className="lt-checklist">{CHECKLIST_ORDER.map(c => {
          const st = checklistState(c, inputs?.checklist, ctx.criteria)
          return (
            <li key={c}>
              {st && <span className={`lt-mark ${st.done ? 'pass' : 'unknown'}`} aria-hidden="true">{st.done ? '✓' : '·'}</span>}
              {t(CHECK_TEXT[c])} {st?.note && <span className="subtle">· {t(st.note.key, st.note.vars)}</span>} <SourceChips src={CHECK_SRC[c]} />
            </li>
          )
        })}</ol>
        <p className="hint">{t('In the lesson’s order, calculator first to save time (invest-summary@00:09–00:15). The thesis, risks, analyses and chart are filled in the calculator inputs and saved with them.')}</p>
      </article>
    </>
  )
}

/** Grade items: P/E and P/S as multiples, the rest (margins, returns, growth) as percentages. */
const itemFmt = (k: string, v: number | null) => (v == null ? '—' : k === 'pe' || k === 'ps' ? num2(v, 1) : `${num2(v * 100, 1)}%`)

/** What the saved checklist says for the items it covers. */
export function checklistState(id: string, cl: LtChecklist | undefined, c: LtCriteria): { done: boolean; note?: { key: string; vars?: Record<string, string | number> } } | null {
  if (id === 'thesis') {
    const th = !!cl?.thesis?.trim(), rk = !!cl?.risks?.trim()
    return { done: th && (rk || !c.thesis.requireRisks), note: th || rk ? { key: th && rk ? 'Thesis and risks written' : th ? 'Thesis written; risks not yet' : 'Risks written; thesis not yet' } : undefined }
  }
  if (id === 'articles') {
    if (cl?.articlesBull == null && cl?.articlesBear == null) return { done: false }
    const b = cl?.articlesBull ?? 0, a = cl?.articlesBear ?? 0
    return { done: b >= c.articles.minBullish && a >= c.articles.minBearish && b + a >= c.articles.minTotal, note: { key: '{b} for · {a} against', vars: { b, a } } }
  }
  if (id === 'chart') return { done: cl?.chartViewed === true }
  return null
}

/** Every rule of the screen row, grouped (spec §5 RuleEvidence): ✓/✗/n/a/?, the level, the evidence it read, the
 * sector comparison items and the citation or "Assumption" badge. Statuses describe the lesson rules, not advice. */
export function RuleEvidence({ row, draft, lc, fin }: { row: ScreenRow; draft: boolean; lc?: LtLifeCycle | null; fin?: LtIndustry['fin'] }) {
  const bankLike = fin === 'bank' || fin === 'insurance'
  const t = useT()
  const groups = useMemo(() => {
    const out = new Map<Group, RuleResult[]>()
    for (const r of row.rules) {
      const g: Group = r.mode === 'gate' ? 'gates' : GROUP_OF[r.id] ?? 'context'
      out.set(g, [...(out.get(g) ?? []), r])
    }
    return (Object.keys(GROUP_TEXT) as Group[]).filter(g => out.has(g)).map(g => [g, out.get(g)!] as const)
  }, [row])

  const fmt = (rule: string, key: string, v: number | string | null): string => {
    if (v == null) return '—'
    const f: Fmt = key === 'min' || key === 'med' || key === 'max' ? UNIT_OF[rule] ?? 'x' : FMT[key] ?? 'text'
    if (typeof v === 'string') return f === 'text' ? v.split(',').map(x => (EVIDENCE_VALUE_TEXT[x] ? t(EVIDENCE_VALUE_TEXT[x]) : x)).join(', ') : v
    switch (f) {
      case 'usd': return `$${compact(v)}`
      case 'frac': return `${num2(v * 100, 1)}%`
      case 'pct': return `${num2(v, 1)}%`
      case 'n': return String(Math.round(v))
      case 'yes': return v ? t('Yes') : t('No')
      default: return num2(v)
    }
  }

  return (
    <article className="card lt-evidence">
      <h3 className="card-title">{t('Rule checks')}</h3>
      {draft && <p className="hint">{t('Checked with the inputs being typed (not saved yet).')}</p>}
      {groups.map(([g, rules]) => (
        <section key={g} className="lt-evidence-group">
          <div className="ai-sub">{t(GROUP_TEXT[g])}</div>
          <ul className="check-list lt-rules">{rules.map(r => {
            const shown = Object.entries(r.v).filter(([k, v]) => EVIDENCE_TEXT[k] && !(k === 'under' && v == null))
            return (
              <li key={r.id} className={`lt-rule ${r.st}`}>
                <span className="lt-mark" aria-hidden="true">{RULE_MARK[r.st]}</span>
                <span className="lt-rule-body">
                  <span><LabelTerm label={RULE_TEXT[r.id] ?? r.id} /> <span className="subtle">· {t(MODE_TEXT[r.mode] ?? r.mode)}</span><ValidityNote v={validityOf(r.id, lc)} />{r.id === 'ocfNi' && lc?.ocfNiExSbc != null && <span className="lt-sbc">{t('Without stock-based pay: {x}', { x: num2(lc.ocfNiExSbc) })}</span>}{INTCOV_RULE_IDS.includes(r.id) && lc?.intCov != null && <span className="lt-sbc">{`${t(INTCOV_NOTE)}: `}<span dir="ltr">{`${num2(lc.intCov, 1)}×`}</span></span>}{bankLike && FIN_RULE_IDS.includes(r.id) && <span className="lt-fin-note">{t(INDUSTRY_TEXT.ruleNote)}</span>}</span>
                  {shown.length > 0 && <span className="lt-items">{shown.map(([k, v]) => (
                    <span key={k} className="subtle">{t(EVIDENCE_TEXT[k])} <span dir="ltr">{fmt(r.id, k, v)}</span></span>
                  ))}{typeof r.v.medSrc === 'string' && <span className="subtle">{t('Median from: {src}', { src: t(MED_SRC_TEXT[r.v.medSrc] ?? r.v.medSrc) })}</span>}</span>}
                  {r.items && <span className="lt-items">{r.items.map(it => (
                    <span key={it.k} className="subtle">
                      <span dir="ltr">{it.k.toUpperCase()} {itemFmt(it.k, it.val)}</span> {t('vs')} <span dir="ltr">{itemFmt(it.k, it.med)}</span> ({t(MED_SRC_TEXT[it.medSrc] ?? it.medSrc)}, n={it.n}{it.pct != null && <>, {t('percentile')} <span dir="ltr">{Math.round(it.pct * 100)}</span></>}){it.better === true ? ' ✓' : it.better === false ? ' ✗' : ''}
                    </span>
                  ))}</span>}
                  <SourceChips src={ruleSource(r.id)} />
                </span>
              </li>
            )
          })}</ul>
        </section>
      ))}
      <p className="hint">{t('Grades: profitability {p} · growth {g} · valuation {v}', { p: row.grades.prof ?? '—', g: row.grades.growth ?? '—', v: row.grades.val ?? '—' })} · {t('Missing data shows as ? or n/a, never as a pass.')}</p>
    </article>
  )
}
