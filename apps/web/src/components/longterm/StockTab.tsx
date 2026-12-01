import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import ValueCard from './ValueCard'
import InputsForm from './InputsForm'
import { useT } from '../../lib/i18n'
import { usePref } from '../../lib/prefs'
import { isTop10List, type Top10List } from '../../lib/top10'
import { CHECKLIST_ORDER } from '../../lib/ltCriteria'
import { emptyPins, isLtExtras, isLtPins, LT_EXTRAS_MAX, LT_PINS_MAX, type LtInputs, type LtPins, type RuleStatus, type ScreenStatus } from '../../lib/ltTypes'
import { epsOf, heldSymbols, inputsFor, loadPrices, loadSnapFacts, metricsFor, parseNum, valueFor, type PriceInfo } from '../../lib/ltApi'
import { DEMO_SYMBOLS } from '../../lib/ltDemo'
import { companyKey, isSymbol, toAppSymbol } from '../../lib/shareClass'
import { compact, money, num2 } from '../../lib/format'
import type { LtCtx } from '../../pages/LongTerm'

export const SCREEN_TEXT: Record<ScreenStatus, string> = {
  pass: 'Passes',
  near: 'One step short',
  data: 'Needs data',
  fail: 'Fails a gate',
}
export const SCREEN_CLS: Record<ScreenStatus, string> = { pass: 'ok', near: 'warn', data: 'muted', fail: 'danger' }
const RULE_MARK: Record<RuleStatus, string> = { pass: '✓', fail: '✗', na: 'n/a', unknown: '?' }
const RULE_TEXT: Record<string, string> = {
  cap: 'Market cap above the floor',
  profit: 'Profitable (net income above 0)',
  value: 'Course calculator margin',
  analysts: 'Analysts on the estimates',
  val: 'Valuation against the sector',
  debt: 'Debt',
  ocfNi: 'Operating cash flow ÷ net income',
  current: 'Current ratio',
}
const MODE_TEXT: Record<string, string> = { gate: 'Must', score: 'Should', info: 'Info', off: 'Off' }
const CHECK_TEXT: Record<string, string> = {
  universe: 'In the universe: a US-listed company above the ~$300M floor',
  thesis: 'An economic reason to own it, in your own words',
  fairValue: 'Course calculator: a margin of at least 40% at the middle multiple',
  estimates: 'At least 5 analysts on the estimates, and forward EPS rising',
  statements: 'Statements: revenue and margins over the years, operating cash flow against net income, debt',
  sectorRelative: 'Margins and growth against the sector median',
  valuationContext: 'P/E against the sector, with the growth in mind',
  ratingSites: 'Rating sites, for context only',
  articles: 'Read at least 4 analyses: 2 for and 2 against',
  guidance: 'Company guidance from the latest report',
}
const CHECK_SRC: Record<string, string> = {
  universe: 'find-stocks-1@01:17', thesis: 'invest-edu@00:00–01:57', fairValue: 'invest-summary@02:27–02:36', estimates: 'future-earnings@01:24–01:55',
  statements: 'invest-summary@03:42–08:13', sectorRelative: 'profitability@10:14–10:39', valuationContext: 'invest-summary@08:35–09:57',
  ratingSites: 'invest-edu@26:57–27:17', articles: 'invest-summary@13:37–13:44', guidance: 'financial-reports@01:45–02:37',
}
const isTop10OrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)
/** Fallbacks that stay the same object on every render (usePref returns them as is when nothing is stored). */
const NO_PINS: LtPins = emptyPins()
const NO_EXTRAS: string[] = []

/** Stock tab (spec §5): price, size and sector with their sources, the pins, the screen result when there is one, the
 * course calculator with typed inputs, and the checklist the lessons do by hand. */
export default function StockTab({ ctx, symbol }: { ctx: LtCtx; symbol: string }) {
  const t = useT()
  const [text, setText] = useState(symbol)
  const [top10] = usePref<Top10List | null>('top10', null, isTop10OrNull)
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
      {symbol ? <StockView key={symbol} ctx={ctx} s={symbol} /> : <div className="card empty bare">{t('Choose a symbol to run the course calculator and see its checks.')}</div>}
    </div>
  )
}

function StockView({ ctx, s }: { ctx: LtCtx; s: string }) {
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
  const row = ctx.screen?.find(r => companyKey(r.s) === companyKey(s)) ?? null
  const k = companyKey(s)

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
  const inputs = draft ?? saved?.data ?? null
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
          </div>
        </div>
        <dl className="kv lt-kv">
          <dt>{t('Price')}</dt><dd>{money(px)}{pxSrc && <span className="subtle"> · {pxSrc}</span>}</dd>
          <dt>{t('Market cap')}</dt><dd><span dir="ltr">{cap == null ? '—' : `$${compact(cap)}`}</span>{cap != null && cap < ctx.criteria.cap.smallUnder && <span className="subtle"> · {t('Small company')}</span>}</dd>
          <dt>{t('Sector')}</dt><dd>{sector ?? '—'}{sectorSrc && <span className="subtle"> · {sectorSrc}</span>}</dd>
          <dt>{t('P/E today')}</dt><dd dir="ltr">{px != null && eps.eps != null && eps.eps > 0 ? num2(px / eps.eps, 1) : '—'}</dd>
        </dl>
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

      {row && (
        <article className="card">
          <h3 className="card-title">{t('Rule checks')}</h3>
          <ul className="check-list lt-rules">{row.rules.map(r => (
            <li key={r.id} className={`lt-rule ${r.st}`}>
              <span className="lt-mark" aria-hidden="true">{RULE_MARK[r.st]}</span>
              <span>{t(RULE_TEXT[r.id] ?? r.id)} <span className="subtle">· {t(MODE_TEXT[r.mode] ?? r.mode)}</span></span>
              {r.items && <span className="lt-items">{r.items.map(it => <span key={it.k} dir="ltr" className="subtle">{it.k.toUpperCase()} {num2(it.val, 1)} {t('vs sector')} {num2(it.med, 1)}</span>)}</span>}
            </li>
          ))}</ul>
          <p className="hint">{t('Grades: profitability {p} · growth {g} · valuation {v}', { p: row.grades.prof ?? '—', g: row.grades.growth ?? '—', v: row.grades.val ?? '—' })}</p>
        </article>
      )}

      <ValueCard outcome={outcome} criteria={ctx.criteria} price={px} epsNote={epsNote} />
      <InputsForm symbol={s} saved={saved} today={ctx.today} gaapNote={epsNote ?? t('No GAAP EPS loaded yet: the calculator uses the adjusted EPS you type.')} fallbackWaccPct={ctx.criteria.value.fallbackWaccPct} onDraft={setDraft} onSaved={ctx.reload} />

      <article className="card">
        <h3 className="card-title">{t('Checks the lessons do by hand')}</h3>
        <ol className="lt-checklist">{CHECKLIST_ORDER.map(c => (
          <li key={c}>{t(CHECK_TEXT[c])} <span className="lt-src" dir="ltr">{CHECK_SRC[c]}</span></li>
        ))}</ol>
        <p className="hint">{t('In the lesson’s order, calculator first to save time (invest-summary@00:09–00:15). This list is a reminder; nothing here is saved.')}</p>
      </article>
    </>
  )
}
