import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { usePref } from '../../lib/prefs'
import { isTop10List, type Top10List } from '../../lib/top10'
import { isAllocModel, LESSON_MODEL, longTermHoldings, type AllocModel, type PlanRow, type Profile } from '../../lib/allocation'
import { buildLtPlan, collectCandidates, proposeSlots, slotOptions, type PlanWarning, type SkipReason, type SlotTag } from '../../lib/ltPlan'
import { emptyPins, isLtEtfReturn, isLtPins, type LtEtfReturn, type LtPins, type ValueResult } from '../../lib/ltTypes'
import { optionBreakEven, portfolioTarget, type TargetSlot } from '../../lib/ltValue'
import { heldSymbols, inputsFor, loadPrices, loadSnapFacts, metricsFor, parseNum, valueFor, type PriceInfo, type SnapFacts } from '../../lib/ltApi'
import { companyKey } from '../../lib/shareClass'
import { money, pct, qty, signedPct } from '../../lib/format'
import type { LtCtx } from '../../pages/LongTerm'

const TAG_TEXT: Record<SlotTag, string> = {
  pinned: 'Included by you',
  held: 'Held',
  top10: 'Top 10',
  pass: 'Passes',
  conviction: 'Conviction',
  small: 'Small company',
  valuation_warning: 'Top 10 without a pass: check the valuation',
  not_screened: 'Not screened yet',
  needs_data: 'Needs data',
  below_preferred_cap: 'Under $2B',
  cap_unknown: 'Size unknown',
  sector_unknown: 'Sector unknown',
  unprofitable: 'Not profitable',
}
const SKIP_TEXT: Record<SkipReason, string> = {
  excluded: 'Excluded by you',
  core_etf: 'Already an index ETF in the plan',
  below_floor: 'Under the ~$300M floor',
  sector_cap: 'Its sector is at the cap',
  slots_full: 'All slots are filled',
}
const WARN_TEXT: Record<PlanWarning, string> = {
  core_over_100: 'The index ETFs and the options sleeve add up to more than 100%.',
  fixed_over_sleeve: 'Conviction and small-company slots alone exceed the stock sleeve, so every slot was scaled down.',
  cash_from_caps: 'The cap on one stock or on one sector left part of the stock sleeve as cash.',
  conviction_outside_lesson: 'The conviction weight is outside the lesson’s 6–7%.',
  small_cap_outside_lesson: 'The small-company weight is outside the lesson’s 2.5–3%.',
  options_outside_lesson: 'The options sleeve is outside the lesson’s 15–20%.',
  unprofitable_over: 'Companies that are not profitable take more than {x}% of the plan.',
}
const STATUS_TEXT: Record<PlanRow['status'], string> = {
  missing: 'Not held',
  under: 'Below the model',
  ok: 'On the model',
  over: 'Above the model',
  outside: 'Outside the model',
}
const STATUS_CLS: Record<PlanRow['status'], string> = { missing: 'muted', under: 'warn', ok: 'ok', over: 'danger', outside: 'muted' }
const TAG_CLS: Partial<Record<SlotTag, string>> = { pass: 'ok', held: 'ok', conviction: 'ok', valuation_warning: 'warn', unprofitable: 'warn', below_preferred_cap: 'warn', cap_unknown: 'muted', sector_unknown: 'muted', not_screened: 'muted', needs_data: 'muted' }

const isTop10OrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)
/** usePref hands back its fallback when nothing is stored. Module constants keep that the same object on every render,
 * so the memos below and the ETF return draft in TargetCard do not reset whenever the page re-renders. */
const NO_PINS: LtPins = emptyPins()
const NO_ETF_RET: LtEtfReturn = {}
const pctText = (x: number) => `${Math.round(x * 100) / 100}%`

/** Plan tab (spec §5, §3.10–3.11): the diversification lesson's allocation filled from the screen, the Top 10 list,
 * the holdings and the user's pins; the course calculator's margin and implied %/year per slot; the portfolio target. */
export default function PlanTab({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const { usage, settings, trades: storeTrades } = useStore()
  const [model, setModel] = usePref<AllocModel>('allocModel', LESSON_MODEL, isAllocModel)
  const [top10] = usePref<Top10List | null>('top10', null, isTop10OrNull)
  const [pins] = usePref<LtPins>('ltPins', NO_PINS, isLtPins)
  const [etfRet, setEtfRet] = usePref<LtEtfReturn>('ltEtfReturn', NO_ETF_RET, isLtEtfReturn)
  const [prices, setPrices] = useState<Record<string, PriceInfo>>({})
  const [priceError, setPriceError] = useState<string | null>(null)
  const [loading, setLoading] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const held = useMemo(() => heldSymbols(ctx.trades), [ctx.trades])
  const unclassified = storeTrades.filter(x => x.status === 'OPEN' && x.direction === 'LONG' && !x.investment_horizon).length

  // Sector and size: lt_metrics, else the snapshot loaded on request; a sector typed with the inputs wins.
  const profiles = useMemo(() => {
    const p: Record<string, Profile> = {}
    for (const [s, f] of Object.entries(ctx.facts)) p[s] = { sector: f.sector, marketCap: f.cap }
    return p
  }, [ctx.facts])
  const candidates = useMemo(() => collectCandidates({ rows: ctx.screen ?? [], metrics: ctx.data.metrics, top10: top10?.symbols ?? [], held, profiles })
    .map(c => { const sec = inputsFor(ctx.inputs, c.s)?.data.sector; return sec ? { ...c, sector: sec } : c }), [ctx.screen, ctx.data.metrics, ctx.inputs, top10, held, profiles])

  // The slots do not depend on prices, so price exactly the symbols the plan shows.
  const first = useMemo(() => proposeSlots(candidates, slotOptions(model, ctx.criteria), pins), [candidates, model, ctx.criteria, pins])
  const symbols = useMemo(() => [...new Set([...model.core.map(c => c.symbol), ...first.slots.map(s => s.s), ...held])].sort(), [model.core, first, held])
  const key = symbols.join(',')
  useEffect(() => {
    let alive = true
    loadPrices(key ? key.split(',') : [], ctx.today).then(r => { if (alive) { setPrices(r.prices); setPriceError(r.error) } })
      .catch(e => { if (alive) setPriceError((e as Error).message) })
    return () => { alive = false }
  }, [key, ctx.today])

  // Price: lt_prices close or quote (loadPrices), else the metrics or snapshot price.
  const px = useMemo(() => {
    const out: Record<string, number | null> = {}
    for (const s of symbols) out[s] = prices[s]?.price ?? metricsFor(ctx.data.metrics, s)?.price ?? ctx.facts[s]?.price ?? null
    return out
  }, [symbols, prices, ctx.data.metrics, ctx.facts])
  const holdings = useMemo(() => longTermHoldings(ctx.trades, px), [ctx.trades, px])
  const { proposal, plan } = useMemo(() => buildLtPlan({ model, equity: usage.equity, holdings, prices: px, candidates, pins, criteria: ctx.criteria, profiles, fractional: settings.fractional_shares }),
    [model, usage.equity, holdings, px, candidates, pins, ctx.criteria, profiles, settings.fractional_shares])

  const slotBy = useMemo(() => new Map(proposal.slots.map(s => [companyKey(s.s), s])), [proposal])
  const coreSet = useMemo(() => new Set(model.core.map(c => companyKey(c.symbol))), [model.core])
  const values = useMemo(() => {
    const out: Record<string, ValueResult | null> = {}
    for (const r of plan.rows) {
      if (r.kind === 'core') continue
      const v = valueFor({ price: px[r.symbol], metrics: metricsFor(ctx.data.metrics, r.symbol), facts: ctx.facts[r.symbol], inputs: inputsFor(ctx.inputs, r.symbol)?.data, criteria: ctx.criteria })
      out[r.symbol] = v.ok ? v.value : null
    }
    return out
  }, [plan.rows, px, ctx.data.metrics, ctx.facts, ctx.inputs, ctx.criteria])
  const target = useMemo(() => {
    const slots: TargetSlot[] = [
      ...model.core.map(c => ({ s: c.symbol, pct: c.pct, etf: true })),
      ...proposal.slots.map(s => ({ s: s.s, pct: s.pct, etf: false })),
    ]
    return portfolioTarget(slots, values, etfRet)
  }, [model.core, proposal.slots, values, etfRet])

  async function loadProfiles() {
    setLoadError(null)
    const need = [...new Set([...proposal.slots.map(s => s.s), ...held])].filter(s => !coreSet.has(companyKey(s)) && !metricsFor(ctx.data.metrics, s) && !ctx.facts[s])
    const got: Record<string, SnapFacts> = {}, failed: string[] = []
    for (const s of need) {
      setLoading(s)
      try { got[s] = await loadSnapFacts(s) } catch { failed.push(s) }
    }
    ctx.addFacts(got); setLoading(null)
    if (failed.length) setLoadError(t('Company data could not be loaded for: {s}', { s: failed.join(', ') }))
  }

  const tagsOf = (r: PlanRow): { k: string; text: string; cls: string }[] => {
    if (r.kind === 'core') return [{ k: 'etf', text: t('Index ETF'), cls: 'muted' }]
    const slot = slotBy.get(companyKey(r.symbol))
    if (!slot) return [{ k: 'other', text: t('Other holding'), cls: 'muted' }]
    return slot.tags.map(g => ({ k: g, text: t(TAG_TEXT[g]), cls: TAG_CLS[g] ?? '' }))
  }
  const statusText = (r: PlanRow) => (r.status === 'over' && r.overCap != null ? t('Above the {x}% cap', { x: r.overCap }) : t(STATUS_TEXT[r.status]))
  const missingPrices = plan.rows.filter(r => r.kind !== 'other' && px[r.symbol] == null).map(r => r.symbol)
  const noScreen = ctx.screen == null

  return (
    <div className="stack lt-tab">
      <article className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">{t('Long-term plan')}</h2>
            <p className="subtle">{t('The diversification lesson’s model: index ETFs at fixed weights, then single-stock slots filled in order: names you hold that are in the Top 10 or pass the rules, Top 10 names that pass, other Top 10 names, then other names that pass.')}</p>
          </div>
        </div>
        <div className="lt-tiles">
          <div className="lt-tile"><span>{t('Plan base ({p}% of equity)', { p: model.basePct })}</span><b dir="ltr">{money(plan.base)}</b></div>
          <div className="lt-tile"><span>{t('Held long term')}</span><b dir="ltr">{money(plan.heldTotal)} · {pct(plan.base > 0 ? plan.heldTotal / plan.base : null, 0)}</b></div>
          <div className="lt-tile"><span>{t('Model total')}</span><b dir="ltr">{pctText(plan.plannedPct)}</b></div>
          <div className="lt-tile"><span>{t('Options sleeve')}</span><b dir="ltr">{pctText(plan.optionsPct)}</b></div>
          <div className="lt-tile"><span>{t('Unfilled / cash')}</span><b dir="ltr">{pctText(Math.max(0, plan.unplannedPct))}</b></div>
          <div className="lt-tile"><span>{t('Stock slots')}</span><b dir="ltr">{proposal.slots.length}/{Math.floor(model.slots ?? 10)} · {pctText(proposal.basePct)}</b></div>
        </div>
        {proposal.warnings.length > 0 && (
          <ul className="lt-warnings">{proposal.warnings.map(w => <li key={w} className="warning">{t(WARN_TEXT[w], { x: ctx.criteria.profit.maxUnprofitableWeightPct })}</li>)}</ul>
        )}
        {noScreen && <p className="hint">{t('The rule screen is not built yet, so the slots come from your Top 10 list, your long-term holdings and the names you include on the Stock tab.')}</p>}
        {!top10 && <p className="hint">{t('No Top 10 list yet.')} <button type="button" className="lt-linkbtn" onClick={() => ctx.setTab('top10')}>{t('Enter it on the Top 10 tab.')}</button></p>}
        {unclassified > 0 && <p className="hint">{t('{n} open holdings are not classified by horizon and are left out. Mark long-term ones on the overview page.', { n: unclassified })}</p>}
        <div className="btn-row">
          <button type="button" className="btn secondary" onClick={loadProfiles} disabled={loading != null || ctx.demo}>{loading ? t('Loading {s}…', { s: loading }) : t('Load sectors and company size')}</button>
          <Link className="btn secondary" to="/agents?tool=portfolio">{t('Full model settings')}</Link>
        </div>
        {loadError && <p className="risk-note">{loadError}</p>}
        {priceError && <p className="risk-note">{t('Some prices are unavailable ({msg}). Those holdings are valued at entry cost.', { msg: priceError })}</p>}
        {missingPrices.length > 0 && !priceError && <p className="hint">{t('No price yet for: {s}', { s: missingPrices.join(', ') })}</p>}
      </article>

      <section className="card table-card">
        <div className="card-head"><div className="card-title">{t('Slots and holdings')}</div></div>
        <div className="table-scroll">
          <table className="lt-table">
            <thead><tr>
              <th>{t('Symbol')}</th><th className="num">{t('Model')}</th><th className="num">{t('Model amount')}</th><th className="num">{t('Held')}</th>
              <th className="num">{t('Gap to model')}</th><th className="num">{t('≈ shares to model')}</th><th>{t('Status')}</th><th className="num">{t('Margin')}</th><th className="num">{t('Implied %/year')}</th>
            </tr></thead>
            <tbody>{plan.rows.map(r => {
              const v = values[r.symbol]
              return (
                <tr key={r.symbol} className={`lt-row ${r.kind}`}>
                  <td className="lt-cell-head">
                    {r.kind === 'core' ? <span className="ticker" dir="ltr">{r.symbol}</span> : <button type="button" className="ticker lt-linkbtn" dir="ltr" onClick={() => ctx.openStock(r.symbol)}>{r.symbol}</button>}
                    {r.sector && <span className="company">{r.sector}</span>}
                    <span className="lt-tags">{tagsOf(r).map(g => <span key={g.k} className={`top10-chip lt-tag ${g.cls}`}>{g.text}</span>)}</span>
                  </td>
                  <td className="num" data-label={t('Model')}><span dir="ltr">{r.targetPct == null ? '—' : pctText(r.targetPct)}</span></td>
                  <td className="num" data-label={t('Model amount')}>{money(r.target)}</td>
                  <td className="num" data-label={t('Held')}>{r.held ? <>{money(r.held)} <span className="subtle">{pct(r.heldPct, 1)}</span></> : '—'}</td>
                  <td className="num" data-label={t('Gap to model')}>{r.diff == null ? '—' : <span dir="ltr">{r.diff >= 0 ? '+' : '−'}{money(Math.abs(r.diff))}</span>}</td>
                  <td className="num" data-label={t('≈ shares to model')}><span dir="ltr">{r.shares ? qty(r.shares) : '—'}</span></td>
                  <td data-label={t('Status')}><span className={`top10-chip ${STATUS_CLS[r.status]}`}>{statusText(r)}</span></td>
                  <td className="num" data-label={t('Margin')}>{r.kind === 'core' ? '—' : v ? <span className={v.pass ? 'positive' : 'warn'}>{signedPct(v.marginPct.mid / 100, 1)}</span> : <span className="subtle">{t('needs inputs')}</span>}</td>
                  <td className="num" data-label={t('Implied %/year')}>{r.kind === 'core' ? (etfRet[r.symbol] != null ? <span dir="ltr">{pctText(etfRet[r.symbol])}</span> : '—') : v ? signedPct(v.annualPct.mid / 100, 1) : '—'}</td>
                </tr>
              )
            })}</tbody>
          </table>
        </div>
        <div className="reach">
          <p className="hint">{t('Holdings are valued at the latest close or quote when available, otherwise at entry cost. The base uses account equity from recorded capital and closed trades.')}</p>
        </div>
      </section>

      {proposal.skipped.length > 0 && (
        <article className="card">
          <h3 className="card-title">{t('Candidates left out')}</h3>
          <ul className="lt-list">{proposal.skipped.map(x => (
            <li key={`${x.s}-${x.reason}`}><span className="ticker" dir="ltr">{x.s}</span> <span className="subtle">{t(SKIP_TEXT[x.reason])}{x.sector ? ` · ${x.sector}` : ''}</span></li>
          ))}</ul>
        </article>
      )}

      <article className="card">
        <h3 className="card-title">{t('Sectors of the planned stocks')}</h3>
        {proposal.sectors.length === 0 ? <p className="subtle">{t('Load sectors and company size to see this.')}</p> : (
          <div className="reach-bars lt-bars">{proposal.sectors.map(s => {
            const cap = model.maxSectorPct > 0 ? model.maxSectorPct : 30
            return (
              <div key={s.sector} className="reach-bar sector-bar">
                <span>{s.sector}</span><div className="bar"><i style={{ width: `${Math.min(100, s.pct / cap * 100)}%`, background: s.over ? 'var(--red)' : undefined }} /></div><b dir="ltr">{pctText(s.pct)}</b>
              </div>
            )
          })}</div>
        )}
        <p className="hint">{t('Bars run to the {x}% sector cap from your model (an assumption: the lesson only says to spread across sectors).', { x: model.maxSectorPct })}</p>
      </article>

      <TargetCard ctx={ctx} target={target} values={values} etfs={model.core.map(c => c.symbol)} etfRet={etfRet} onEtfRet={setEtfRet} />
      <OptionsCard />
      <PlanControls model={model} onSave={setModel} />
    </div>
  )
}

function TargetCard({ ctx, target, values, etfs, etfRet, onEtfRet }: { ctx: LtCtx; target: ReturnType<typeof portfolioTarget>; values: Record<string, ValueResult | null>; etfs: string[]; etfRet: LtEtfReturn; onEtfRet(v: LtEtfReturn | null): void }) {
  const t = useT()
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(etfs.map(s => [s, etfRet[s] == null ? '' : String(etfRet[s])])))
  const [error, setError] = useState<string | null>(null)
  const etfKey = etfs.join(',')
  // Reset the draft only when the saved returns change, not when the same values arrive as a new object (prefs sync).
  const savedKey = etfs.map(s => etfRet[s] ?? '').join(',')
  useEffect(() => { setDraft(Object.fromEntries(etfKey.split(',').map(s => [s, etfRet[s] == null ? '' : String(etfRet[s])]))) }, [etfKey, savedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const dates = Object.entries(values).filter(([, v]) => v).map(([s]) => { const r = inputsFor(ctx.inputs, s); return r ? `${s} ${r.asOf}` : s })

  function save() {
    const next: LtEtfReturn = {}
    for (const [s, v] of Object.entries(draft)) { const n = parseNum(v); if (n === undefined) continue; next[s] = n }
    if (!isLtEtfReturn(next)) { setError(t('Enter each return as a percent per year, above −100 and at most 100.')); return }
    setError(null); onEtfRet(Object.keys(next).length ? next : null)
  }

  return (
    <article className="card">
      <h3 className="card-title">{t('Portfolio target')}</h3>
      <div className="lt-tiles">
        <div className="lt-tile"><span>{t('Implied return, %/year')}</span><b dir="ltr">{target.annualPct == null ? '—' : signedPct(target.annualPct / 100, 1)}</b></div>
        <div className="lt-tile"><span>{t('Average margin of the stocks')}</span><b dir="ltr">{target.marginPct == null ? '—' : signedPct(target.marginPct / 100, 1)}</b></div>
        <div className="lt-tile"><span>{t('Coverage of the plan weight')}</span><b dir="ltr">{pct(target.coveragePct / 100, 0)}</b></div>
      </div>
      {target.uncovered.length > 0 && <p className="hint">{t('Left out (no calculator result or no ETF return): {s}', { s: target.uncovered.join(', ') })}</p>}
      <ul className="lt-assumptions">
        <li>{t('Weighted by plan weight over the covered slots only; ETFs count only when you set their return below.')}</li>
        <li>{t('Each stock: the course calculator at the middle multiple, 5 years ahead, price only (no dividends, fees or taxes).')}</li>
        <li>{t('The implied %/year is derived from the calculator, not taught in the lessons (assumption), and not yet checked against the workshops.')}</li>
        {dates.length > 0 && <li>{t('Inputs as of: {list}', { list: dates.join(', ') })}</li>}
      </ul>
      <details className="lt-details">
        <summary>{t('Your expected return for the index ETFs')}</summary>
        <div className="lt-form-row">
          {etfs.map(s => (
            <div key={s} className="field">
              <label htmlFor={`lt-etf-${s}`} dir="ltr">{s} %</label>
              <input id={`lt-etf-${s}`} inputMode="decimal" value={draft[s] ?? ''} onChange={e => setDraft({ ...draft, [s]: e.target.value })} placeholder="—" />
            </div>
          ))}
        </div>
        {error && <p className="risk-note danger" role="alert">{error}</p>}
        <div className="btn-row"><button type="button" className="btn secondary" onClick={save}>{t('Save returns')}</button></div>
        <p className="hint">{t('Your own figure per ETF. The lessons give no expected return for the index ETFs.')}</p>
      </details>
    </article>
  )
}

function OptionsCard() {
  const t = useT()
  const [f, setF] = useState({ strike: '', premium: '', price: '' })
  const r = optionBreakEven(parseNum(f.strike) ?? NaN, parseNum(f.premium) ?? NaN, parseNum(f.price) ?? NaN)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  return (
    <details className="card lt-details-card">
      <summary className="card-title">{t('Option break-even')}</summary>
      <p className="subtle">{t('A call breaks even at expiry when the stock reaches strike + premium (options-example@01:40–02:04). The lesson keeps calls for names where you expect a move of 100% or more (options-example@03:24–03:30).')}</p>
      <div className="lt-form-row">
        <div className="field"><label htmlFor="lt-opt-strike">{t('Strike')}</label><input id="lt-opt-strike" inputMode="decimal" value={f.strike} onChange={set('strike')} /></div>
        <div className="field"><label htmlFor="lt-opt-premium">{t('Premium per share')}</label><input id="lt-opt-premium" inputMode="decimal" value={f.premium} onChange={set('premium')} /></div>
        <div className="field"><label htmlFor="lt-opt-price">{t('Stock price')}</label><input id="lt-opt-price" inputMode="decimal" value={f.price} onChange={set('price')} /></div>
      </div>
      {r ? (
        <p className="lt-result">{t('Break-even {b}: the stock needs {m} by expiry.', { b: money(r.breakEven), m: signedPct(r.movePct / 100, 1) })}</p>
      ) : <p className="hint">{t('Example from the lesson: strike 12.5 + premium 3.5 on a price of 10.88 needs +47%.')}</p>}
    </details>
  )
}

function PlanControls({ model, onSave }: { model: AllocModel; onSave(m: AllocModel): void }) {
  const t = useT()
  const toForm = (m: AllocModel) => ({ slots: String(m.slots ?? 10), conviction: String(m.convictionPct ?? 6.5), options: String(m.optionsPct ?? 0) })
  const [f, setF] = useState(() => toForm(model))
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setF(toForm(model)), [model])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  function save() {
    const next: AllocModel = { ...model, slots: parseNum(f.slots) ?? NaN, convictionPct: parseNum(f.conviction) ?? NaN, optionsPct: parseNum(f.options) ?? NaN }
    if (!isAllocModel(next)) { setError(t('Check the values: slots a whole number from 0 to 50, percentages from 0 to 100.')); return }
    setError(null); onSave(next)
  }

  return (
    <details className="card lt-details-card">
      <summary className="card-title">{t('Slots, conviction and options')}</summary>
      <p className="subtle">{t('Lesson: 10 stocks at about 5% each, 6–7% for a high-conviction name, and an optional 15–20% in options taken from the stocks (risk-diversification@01:03–05:21). Saved to your account with the rest of the model.')}</p>
      <div className="lt-form-row">
        <div className="field"><label htmlFor="lt-slots">{t('Stock slots')}</label><input id="lt-slots" inputMode="numeric" value={f.slots} onChange={set('slots')} /></div>
        <div className="field"><label htmlFor="lt-conv">{t('Conviction weight (%)')}</label><input id="lt-conv" inputMode="decimal" value={f.conviction} onChange={set('conviction')} /></div>
        <div className="field"><label htmlFor="lt-opts">{t('Options sleeve (%)')}</label><input id="lt-opts" inputMode="decimal" value={f.options} onChange={set('options')} /></div>
      </div>
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn" onClick={save}>{t('Save model')}</button>
        <button type="button" className="btn secondary" onClick={() => { onSave({ ...model, slots: LESSON_MODEL.slots, convictionPct: LESSON_MODEL.convictionPct, optionsPct: LESSON_MODEL.optionsPct }); setError(null) }}>{t('Back to the lesson defaults')}</button>
      </div>
      <p className="hint">{t('Mark a name as conviction on its Stock tab. The other model settings (base, ETFs, caps) are in the portfolio builder.')}</p>
    </details>
  )
}
