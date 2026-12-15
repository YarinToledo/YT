import ScrollableTable from '../living/ScrollableTable'
import Explain from '../Explain'
import Term from '../Term'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { usePref } from '../../lib/prefs'
import { isTop10List, type Top10List } from '../../lib/top10'
import { isAllocModel, LESSON_MODEL, longTermHoldings, type AllocModel, type PlanRow, type Profile } from '../../lib/allocation'
import { buildLtPlan, collectCandidates, drawdownScenario, proposeSlots, riskProfile, slotOptions, top10Pe, type PlanWarning, type RiskBand, type SkipReason, type SlotTag } from '../../lib/ltPlan'
import { emptyPins, isLtEtfReturn, isLtPins, MARKET_DROP_WINDOW_DAYS, type LtEtfReturn, type LtPins, type OptionCheck, type OptionCheckId, type OptionExitCode, type RuleMode, type RuleStatus, type ScreenStatus, type SecondWayMissing, type ValueResult } from '../../lib/ltTypes'
import { portfolioTarget, secondWayValue, valueOpts, type TargetSlot } from '../../lib/ltValue'
import { breakEven, CONTRACT_SIZE, expiryReminder, longCallChecks, maxLossLong, optionExitCheck, optionPayoff, optionPotential, partialExit, requiredMovePct, stockVsCall, type OptionKind, type OptionSide } from '../../lib/ltOptions'
import { marketDrop, trimCheck, type Closes } from '../../lib/ltTrack'
import { addDays, epsOf, heldSymbols, inputsFor, loadCloses, loadPrices, loadSnapFacts, metricsFor, parseNum, valueFor, type ClosesSource, type PriceInfo, type SnapFacts } from '../../lib/ltApi'
import { CRITERIA_SOURCES_V2 } from '../../lib/ltCriteria'
import { companyKey } from '../../lib/shareClass'
import { money, num2, pct, qty, signedPct } from '../../lib/format'
import { canShowAccountData } from '../../lib/loadState'
import { AccountDataUnavailable } from '../PortfolioSummary'
import type { LtCtx } from '../../pages/LongTerm'
import DeltaExposure from './DeltaExposure'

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
  pe_above_top10_max: 'P/E above the lesson’s ~30 for Top 10 names',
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
  all_tech: 'Every single-stock slot is a tech or communication company; the lesson says to include some non-tech names (invest-workshop-2@1:46:32–1:47:07).',
}
const STATUS_TEXT: Record<PlanRow['status'], string> = {
  missing: 'Not held',
  under: 'Below the model',
  ok: 'On the model',
  over: 'Above the model',
  outside: 'Outside the model',
}
const STATUS_CLS: Record<PlanRow['status'], string> = { missing: 'muted', under: 'warn', ok: 'ok', over: 'danger', outside: 'muted' }
const TAG_CLS: Partial<Record<SlotTag, string>> = { pass: 'ok', held: 'ok', conviction: 'ok', valuation_warning: 'warn', pe_above_top10_max: 'warn', unprofitable: 'warn', below_preferred_cap: 'warn', cap_unknown: 'muted', sector_unknown: 'muted', not_screened: 'muted', needs_data: 'muted' }

const isTop10OrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)
/** usePref hands back its fallback when nothing is stored. Module constants keep that the same object on every render,
 * so the memos below and the ETF return draft in TargetCard do not reset whenever the page re-renders. */
const NO_PINS: LtPins = emptyPins()
const NO_ETF_RET: LtEtfReturn = {}
const pctText = (x: number) => `${Math.round(x * 100) / 100}%`

/** Plan tab (spec §5, §3.10–3.11): the diversification lesson's allocation filled from the screen, the Top 10 list,
 * the holdings and the user's pins; the course calculator's margin and implied %/year per slot; the portfolio target. */
export default function PlanTab({ ctx }: { ctx: LtCtx }) {
  // The base, model amounts, gaps and share counts come from account equity. Until the account data has loaded, the
  // store holds placeholders (starting capital 1,000), so nothing on this tab may be computed from them.
  if (!canShowAccountData(useStore())) return <AccountDataUnavailable />
  return <PlanTabBody ctx={ctx} />
}

function PlanTabBody({ ctx }: { ctx: LtCtx }) {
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
  const adjInputs = useMemo(() => Object.fromEntries(Object.entries(ctx.inputs).map(([k, r]) => [k, { ttmEpsAdj: r.data.ttmEpsAdj }])), [ctx.inputs])
  const candidates = useMemo(() => collectCandidates({ rows: ctx.screen ?? [], metrics: ctx.data.metrics, inputs: adjInputs, top10: top10?.symbols ?? [], held, profiles })
    .map(c => { const sec = inputsFor(ctx.inputs, c.s)?.data.sector; return sec ? { ...c, sector: sec } : c }), [ctx.screen, ctx.data.metrics, ctx.inputs, adjInputs, top10, held, profiles])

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
            <Explain><p className="subtle">{t('The diversification lesson’s model: index ETFs at fixed weights, then single-stock slots filled in order: names you hold that are in the Top 10 or pass the rules, Top 10 names that pass, other Top 10 names, then other names that pass.')}</p></Explain>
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
        <ScrollableTable label={t('Slots and holdings')}>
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
        </ScrollableTable>
        <div className="reach">
          <Explain><p className="hint">{t('Holdings are valued at the latest close or quote when available, otherwise at entry cost. The base uses account equity from recorded capital and closed trades.')}</p></Explain>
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
        <Explain><p className="hint">{t('Bars run to the {x}% sector cap from your model (an assumption: the lesson only says to spread across sectors).', { x: model.maxSectorPct })}</p></Explain>
      </article>

      <TargetCard ctx={ctx} target={target} values={values} etfs={model.core.map(c => c.symbol)} etfRet={etfRet} onEtfRet={setEtfRet} />
      <RiskCard ctx={ctx} />
      <ReviewCard ctx={ctx} px={px} core={coreSet} />
      <LongCallCard ctx={ctx} px={px} portfolio={plan.base} optionsPct={plan.optionsPct > 0 ? plan.optionsPct : ctx.criteria.portfolio.optionsPctMax} />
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
      {dates.length > 0 && <p className="hint">{t('Inputs as of: {list}', { list: dates.join(', ') })}</p>}
      <Explain>
        <ul className="lt-assumptions">
          <li>{t('Weighted by plan weight over the covered slots only; ETFs count only when you set their return below.')}</li>
          <li>{t('Each stock: the course calculator at the middle multiple, 5 years ahead, price only (no dividends, fees or taxes).')}</li>
          <li>{t('The implied %/year is derived from the calculator, not taught in the lessons (assumption), and not yet checked against the workshops.')}</li>
        </ul>
      </Explain>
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

// ---- Risk profile and drawdown (invest3 §4) ----

interface LtRisk { stockSharePct?: number; maxDrawdownPct?: number }
const inPct = (x: unknown) => x === undefined || (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 100)
const isLtRisk = (v: unknown): v is LtRisk => !!v && typeof v === 'object' && !Array.isArray(v)
  && inPct((v as LtRisk).stockSharePct) && inPct((v as LtRisk).maxDrawdownPct)
const NO_RISK: LtRisk = {}
const BAND_TEXT: Record<RiskBand, string> = {
  conservative: 'Conservative', medium: 'Medium', high: 'High',
}
const BAND_CLS: Record<RiskBand, string> = { conservative: 'ok', medium: 'warn', high: 'danger' }
const DONT_TOUCH = 'The lesson’s rule for a falling market: no stop-loss on investments and no panic exits; people who left in 2020 or near the 2022 low lost twice (invest-workshop-2@1:51:57–1:52:34, @1:53:52–1:54:55).'

/** Stock share of total assets against the lesson's bands, and the worst course-table years applied to it. Both numbers
 * are the user's own (saved with the account); the bands and the years are the lesson's. */
function RiskCard({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const [risk, setRisk] = usePref<LtRisk>('ltRisk', NO_RISK, isLtRisk)
  const toForm = (r: LtRisk) => ({ share: r.stockSharePct == null ? '' : String(r.stockSharePct), budget: r.maxDrawdownPct == null ? '' : String(r.maxDrawdownPct) })
  const [f, setF] = useState(() => toForm(risk))
  const [error, setError] = useState<string | null>(null)
  const savedKey = `${risk.stockSharePct ?? ''}|${risk.maxDrawdownPct ?? ''}`
  useEffect(() => setF(toForm(risk)), [savedKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const budget = risk.maxDrawdownPct ?? ctx.criteria.portfolio.maxDrawdownPct
  const prof = riskProfile(risk.stockSharePct ?? null, ctx.criteria.portfolio.riskBands)
  const dd = drawdownScenario(risk.stockSharePct ?? null, budget)
  const bands = ctx.criteria.portfolio.riskBands

  function save() {
    const share = parseNum(f.share), dbud = parseNum(f.budget)
    const next: LtRisk = { ...(share !== undefined ? { stockSharePct: share } : {}), ...(dbud !== undefined ? { maxDrawdownPct: dbud } : {}) }
    if (!isLtRisk(next) || Number.isNaN(share) || Number.isNaN(dbud)) { setError(t('Enter percentages from 0 to 100.')); return }
    setError(null); setRisk(Object.keys(next).length ? next : null)
  }

  return (
    <details className="card lt-details-card lt-risk">
      <summary className="card-title">{t('Risk profile and a bad year')}</summary>
      <div className="lt-form-row">
        <div className="field"><label htmlFor="lt-risk-share">{t('Stocks as % of your total assets')}</label><input id="lt-risk-share" inputMode="decimal" value={f.share} onChange={e => setF({ ...f, share: e.target.value })} placeholder="—" /></div>
        <div className="field"><label htmlFor="lt-risk-budget">{t('The largest yearly fall you can live with (%)')}</label><input id="lt-risk-budget" inputMode="decimal" value={f.budget} onChange={e => setF({ ...f, budget: e.target.value })} placeholder="—" /></div>
      </div>
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="btn-row"><button type="button" className="btn secondary" onClick={save}>{t('Save')}</button></div>
      {prof.band ? (
        <p><span className={`top10-chip ${BAND_CLS[prof.band]}`}>{t(BAND_TEXT[prof.band])}</span> <span className="subtle">{bands ? t('Lesson bands: up to {a}% conservative, up to {b}% medium, above that high.', { a: bands[0], b: bands[1] }) : ''}</span> <span className="lt-src" dir="ltr">{prof.src}</span></p>
      ) : <p className="hint">{t('Type the stock share to see the lesson’s band.')}</p>}
      {dd.rows.length > 0 && (
        <div className="table-scroll">
          <table className="lt-tri">
            <thead><tr><th><Term id="drawdown">{t('Worst year in the course tables')}</Term></th><th className="num">{t('That year')}</th><th className="num">{t('On your total assets')}</th></tr></thead>
            <tbody>{dd.rows.map(r => (
              <tr key={r.id}><th scope="row" dir="ltr">{r.label} {r.year}</th><td className="num" dir="ltr">{signedPct(r.yearPct / 100, 2)}</td><td className="num" dir="ltr">{signedPct(r.portfolioPct / 100, 2)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {dd.over != null && dd.worst && (
        <p className={dd.over ? 'warning' : 'subtle'}>{dd.over
          ? t('A year like {y} would take {p} of your total assets, beyond your {b}% limit.', { y: `${dd.worst.label} ${dd.worst.year}`, p: signedPct(dd.worst.portfolioPct / 100, 2), b: dd.maxDrawdownPct ?? '—' })
          : t('A year like {y} would take {p} of your total assets, within your {b}% limit.', { y: `${dd.worst.label} ${dd.worst.year}`, p: signedPct(dd.worst.portfolioPct / 100, 2), b: dd.maxDrawdownPct ?? '—' })}</p>
      )}
      <ul className="lt-assumptions">
        <li>{t('The rest of the assets (bonds) is assumed flat in that year (assumption).')} <span className="lt-src" dir="ltr">{dd.src}</span></li>
        <li>{t(DONT_TOUCH)}</li>
      </ul>
    </details>
  )
}

// ---- Review: trim condition and market-drop steps (invest3 §4, item 10) ----

/** The trim condition per held name and the index's steps below its highest stored close. Both are INFO checks of the
 * lesson's conditions; the lesson teaches no gain number and no stop-loss. */
function ReviewCard({ ctx, px, core }: { ctx: LtCtx; px: Record<string, number | null>; core: Set<string> }) {
  const t = useT()
  const trim = ctx.criteria.review.trim, drop = ctx.criteria.review.addOnDrop
  const [closes, setCloses] = useState<Closes | null>(null)
  const [src, setSrc] = useState<ClosesSource | null>(null)
  useEffect(() => {
    if (drop.mode === 'off') return
    let alive = true
    loadCloses([drop.index], addDays(ctx.today, -MARKET_DROP_WINDOW_DAYS), ctx.today).then(r => { if (alive) { setCloses(r.closes); setSrc(r.src[drop.index] ?? null) } })
      .catch(() => { if (alive) setCloses({}) })
    return () => { alive = false }
  }, [drop.mode, drop.index, ctx.today])
  const md = useMemo(() => (closes && drop.mode !== 'off' ? marketDrop(closes, drop, ctx.today) : null), [closes, drop, ctx.today])

  const rows = useMemo(() => {
    if (trim.mode === 'off') return []
    const by = new Map<string, { s: string; cost: number; qty: number }>()
    for (const x of ctx.trades) {
      if (x.status !== 'OPEN' || x.direction !== 'LONG' || x.investment_horizon !== 'LONG_TERM' || core.has(companyKey(x.symbol))) continue
      const k = companyKey(x.symbol), h = by.get(k) ?? { s: x.symbol, cost: 0, qty: 0 }
      h.cost += x.entry_price * x.quantity; h.qty += x.quantity
      by.set(k, h)
    }
    return [...by.values()].map(h => {
      const price = px[h.s] ?? metricsFor(ctx.data.metrics, h.s)?.price ?? null
      const pe = top10Pe(metricsFor(ctx.data.metrics, h.s), inputsFor(ctx.inputs, h.s)?.data.ttmEpsAdj)
      return trimCheck({ s: h.s, cost: h.cost, value: price != null ? price * h.qty : null, pe: pe ?? null }, trim)
    }).filter((r): r is NonNullable<typeof r> => r != null).sort((a, b) => a.s.localeCompare(b.s))
  }, [trim, ctx.trades, ctx.data.metrics, ctx.inputs, px, core])
  if (trim.mode === 'off' && drop.mode === 'off') return null
  const yn = (b: boolean | null) => (b == null ? '?' : b ? '✓' : '✗')

  return (
    <article className="card lt-review-card">
      <h3 className="card-title">{t('Review conditions')}</h3>
      {trim.mode !== 'off' && (
        <>
          <h4 className="ai-sub">{t('Large gain and high P/E, per held name')}</h4>
          <Explain><p className="subtle">{t('The lesson’s condition has two parts: a large gain and an “astronomical” P/E. The lesson gives no number for the gain; the P/E line is {x} (assumption).', { x: trim.peAbove ?? '—' })} <span className="lt-src" dir="ltr">{CRITERIA_SOURCES_V2['review.trim.mode']}</span></p>
          <p className="hint">{t('P/E basis: adjusted TTM EPS when typed, else GAAP TTM (assumption). Open gain uses the latest close or quote; without one it is unknown.')}</p></Explain>
          {rows.length === 0 ? <p className="hint">{t('No long-term stock holdings yet (index ETFs are left out).')}</p> : (
            <div className="table-scroll">
              <table className="lt-table">
                <thead><tr><th>{t('Symbol')}</th><th className="num">{t('Open gain')}</th><th className="num">{t('P/E')}</th><th>{t('P/E above {x}', { x: trim.peAbove ?? '—' })}</th><th>{t('Gain part')}</th><th>{t('Both parts')}</th></tr></thead>
                <tbody>{rows.map(r => (
                  <tr key={r.s} className="lt-row">
                    <td className="lt-cell-head"><button type="button" className="ticker lt-linkbtn" dir="ltr" onClick={() => ctx.openStock(r.s)}>{r.s}</button></td>
                    <td className="num" data-label={t('Open gain')}><span dir="ltr">{r.gainPct == null ? '—' : signedPct(r.gainPct / 100, 1)}</span></td>
                    <td className="num" data-label={t('P/E')}><span dir="ltr">{r.pe == null ? '—' : r.pe.toFixed(1)}</span></td>
                    <td data-label={t('P/E above {x}', { x: trim.peAbove ?? '—' })}><span className="lt-mark">{yn(r.peOver)}</span></td>
                    <td data-label={t('Gain part')}>{r.gainRule === 'no_number_taught' && r.gainMet == null ? <span className="subtle">{t('No number taught')}</span> : <span className="lt-mark">{yn(r.gainMet)}</span>}</td>
                    <td data-label={t('Both parts')}><span className={`top10-chip ${r.both == null ? 'muted' : r.both ? 'warn' : 'ok'}`}>{r.both == null ? t('Not known yet') : r.both ? t('Condition met') : t('Not met')}</span></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      {drop.mode !== 'off' && (
        <>
          <h4 className="ai-sub">{t('Market fall steps')}</h4>
          {!closes ? <p className="subtle">{t('Loading…')}</p> : !md ? <p className="hint">{t('No {s} closes stored yet.', { s: drop.index })}</p> : (
            <>
              <div className="lt-tiles">
                <div className="lt-tile"><span>{t('{s} highest close', { s: md.symbol })}</span><b dir="ltr">{money(md.high)}</b><span dir="ltr">{md.highDay}</span></div>
                <div className="lt-tile"><span>{t('Latest close')}</span><b dir="ltr">{money(md.last)}</b><span dir="ltr">{md.lastDay}</span></div>
                <div className="lt-tile"><span>{t('Below the high')}</span><b dir="ltr">{signedPct(-md.dropPct / 100, 1)}</b></div>
                <div className="lt-tile"><span>{t('Steps crossed')}</span><b dir="ltr">{md.stepsAtMin} · {md.stepsAtMax}</b><span>{t('at {a}% · at {b}%', { a: md.stepPctMin, b: md.stepPctMax })}</span></div>
              </div>
              <Explain><p className="subtle">{t('The lesson’s 2022 practice: one tranche for every ~10–15% market fall, only into names that pass.')} <span className="lt-src" dir="ltr">{md.src}</span></p>
              <p className="hint">{t('The index ({s}) and the window (the closes stored, up to five years) are assumptions; the lesson says only “the market”.', { s: md.symbol })}{src === 'daily_scan' ? ` ${t('Closes: {list}.', { list: t('one year of bars from the worker’s daily scan') })}` : src === 'demo' ? ` ${t('Closes: {list}.', { list: t('fictional closes') })}` : ''}</p></Explain>
            </>
          )}
        </>
      )}
      <p className="risk-note">{t(DONT_TOUCH)}</p>
    </article>
  )
}

// ---- Long-dated call check (invest3 §5) ----

const CHECK_TEXT: Record<OptionCheckId, string> = {
  buy_only: 'A long position, not written',
  underlying_pass: 'The stock passes the long-term screen, or you marked its checklist done',
  days_to_expiry: 'At least {min} days to expiry',
  farthest_expiry: 'The farthest listed expiry',
  strike_not_itm: 'Strike at or above the price (not in the money)',
  strike_near: 'Strike at most {max}% above the price (assumption)',
  potential: 'Potential to the future value at least {min}%',
  eps_year_analysts: 'At least {min} analysts on the EPS year',
  risk_reward: 'Reward against risking 100% of the premium',
  premium_share: 'Premium against the portfolio and the options sleeve',
  loss_alert: 'Loss alert at −{x}%',
  expiry_soon: 'Expiry within {d} days and in the money',
  partial: 'Part of the position',
}
const EXIT_TEXT: Record<OptionExitCode, string> = {
  no_alert: 'Above the −{x}% alert line.',
  ask_fundamental_change: 'At −{x}% or lower: the lesson asks whether something fundamental changed in the company.',
  hold_per_lesson: 'Nothing fundamental changed: in the lesson the position usually stays (lesson5-options@1:52:16–1:52:18).',
  lesson_sell_condition_met: 'Something fundamental changed: the lesson’s exit condition is met.',
}
const MODE_TEXT: Partial<Record<RuleMode, string>> = {
  gate: 'Required', score: 'Lesson condition', info: 'Shown only',
}
const ST_MARK: Record<RuleStatus, string> = { pass: '✓', fail: '✗', na: '–', unknown: '?' }
const SW_MISSING: Record<SecondWayMissing, string> = { price: 'a price', eps: 'an estimate year with a positive EPS', years: 'the fiscal year’s end date (within 10 years)', multiple: 'an exit P/E', wacc: 'the WACC' }
const SCREEN_TO_RULE: Record<ScreenStatus, RuleStatus> = { pass: 'pass', near: 'fail', data: 'unknown', fail: 'fail' }
const blankCall = { s: '', spot: '', strike: '', premium: '', expiry: '', contracts: '', eps: '', exitPe: '', analysts: '', current: '', delta: '' }

/** The lesson 5 long-dated call: break-even, required move, maximum loss, potential to the future value, stock against
 * call, and every §5.2 check with its citation; the payoff at expiry; and the §5.3 checks for a position already open
 * (typed here: trades carry no option legs). A rule check, not a trade. */
export function LongCallCard({ ctx, px, portfolio, optionsPct }: { ctx: LtCtx; px: Record<string, number | null>; portfolio: number; optionsPct: number }) {
  const t = useT()
  const [f, setF] = useState(blankCall)
  const [side, setSide] = useState<OptionSide>('long')
  const [kind, setKind] = useState<OptionKind>('call')
  const [farthest, setFarthest] = useState<boolean | null>(null)
  const [checklistDone, setChecklistDone] = useState(false)
  const [fundamental, setFundamental] = useState<'unknown' | 'yes' | 'no'>('unknown')
  const [fillNote, setFillNote] = useState<string | null>(null)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const n = (s: string) => { const x = parseNum(s); return x === undefined || Number.isNaN(x) ? null : x }
  const o = ctx.criteria.options
  const sym = f.s.trim().toUpperCase()
  const spot = n(f.spot), K = n(f.strike), prem = n(f.premium), contracts = n(f.contracts) ?? o.sizing.contractsDefault
  const eps = n(f.eps), exitPe = n(f.exitPe), analysts = n(f.analysts), current = n(f.current)
  const expiry = /^\d{4}-\d{2}-\d{2}$/.test(f.expiry) ? f.expiry : null
  const fv = eps != null && exitPe != null && eps > 0 && exitPe > 0 ? eps * exitPe : null
  const row = sym ? ctx.screen?.find(r => companyKey(r.s) === companyKey(sym)) ?? null : null

  const checks = useMemo(() => longCallChecks({
    side, kind, spot, strike: K, premium: prem, expiry, isFarthest: farthest, futureValue: fv, epsYearAnalysts: analysts,
    underlying: row ? SCREEN_TO_RULE[row.status] : null, checklistDone, contracts, portfolioValue: portfolio > 0 ? portfolio : null, optionsPct,
  }, o, ctx.today, ctx.criteria.analysts.warnUnder), [side, kind, spot, K, prem, expiry, farthest, fv, analysts, row, checklistDone, contracts, portfolio, optionsPct, o, ctx.today, ctx.criteria.analysts.warnUnder])
  const be = K != null && prem != null ? breakEven(kind, K, prem) : null
  const move = be != null && spot != null ? requiredMovePct(be, spot) : null
  const potential = kind === 'call' && fv != null && K != null && prem != null ? optionPotential(fv, K, prem) : null
  const svc = kind === 'call' && fv != null && spot != null && K != null && prem != null ? stockVsCall(fv, spot, K, prem) : null
  const exitC = prem != null && current != null ? optionExitCheck({ entry: prem, current, fundamentalChange: fundamental === 'unknown' ? null : fundamental === 'yes' }, o.exit) : null
  const expC = K != null && expiry ? expiryReminder({ kind, strike: K, expiry, spot, contracts }, o.exit, ctx.today) : null

  function fill() {
    setFillNote(null)
    if (!sym) { setFillNote(t('Type a symbol first.')); return }
    const m = metricsFor(ctx.data.metrics, sym), fa = ctx.facts[sym]
    const price = px[sym] ?? m?.price ?? fa?.price ?? null
    const sw = secondWayValue({ price, eps: epsOf(m, fa).eps, inputs: inputsFor(ctx.inputs, sym)?.data, asOf: ctx.today }, valueOpts(ctx.criteria))
    if (!sw.ok) { setFillNote(t('The second way needs: {list}', { list: sw.missing.map(x => t(SW_MISSING[x])).join(', ') })); return }
    const v = sw.value
    setF({ ...f, spot: price != null ? String(price) : f.spot, eps: String(v.epsFY), exitPe: String(Math.round(v.exitPe * 100) / 100), analysts: String(v.analysts) })
    setFillNote(t('Filled from the second way: {y}, EPS {e}, exit P/E {p}, {n} analysts.', { y: v.label, e: num2(v.epsFY), p: num2(v.exitPe, 1), n: v.analysts }))
  }

  const detail = (c: OptionCheck): string => {
    const v = c.v, p = (x: unknown) => (typeof x === 'number' ? `${x}%` : '—')
    if (v.note === 'call_only') return t('A call-only check from the lesson: it does not apply to a put')
    switch (c.id) {
      case 'buy_only': return v.side === 'long' ? t('Long') : t('Written (short)')
      case 'underlying_pass': return v.checklistDone ? t('Checklist marked done') : v.underlying === 'pass' ? t('The screen passes') : v.underlying === 'fail' ? t('The screen does not pass') : v.underlying ? t('The screen needs data') : t('Not screened yet')
      case 'days_to_expiry': return v.days == null ? '—' : t('{n} days', { n: String(v.days) })
      case 'farthest_expiry': return v.isFarthest == null ? t('Not marked') : ''
      case 'strike_not_itm': case 'strike_near': return t('{x} above the price', { x: p(v.strikeAbovePct) })
      case 'potential': return t('{x} (future value {f})', { x: p(v.potentialPct), f: typeof v.futureValue === 'number' ? money(v.futureValue) : '—' })
      case 'eps_year_analysts': return v.analysts == null ? '—' : String(v.analysts)
      case 'risk_reward': return t('stock to future value {a} · call to future value {b}', { a: p(v.stockToFvPct), b: p(v.callToFvPct) })
      case 'premium_share': return t('{a} of the portfolio · {b} of the options sleeve', { a: p(v.pctOfPortfolio), b: p(v.pctOfSleeve) })
      default: return ''
    }
  }
  const label = (c: OptionCheck) => t(CHECK_TEXT[c.id], { min: String(c.v.min ?? ''), max: String(c.v.max ?? ''), x: o.exit.lossAlertPct, d: o.exit.expiryReminderDays ?? '—' })

  return (
    <details className="card lt-details-card lt-call">
      <summary className="card-title">{t('Long-dated call check')}</summary>
      <p className="subtle">{t('Lesson 5: a long call on a stock that passes, at least a year out, strike at or just above the price, and a potential of 100% or more to the future value (FY EPS × exit P/E). Only long positions are covered; writing options was not taught for this sleeve.')} <span className="lt-src" dir="ltr">{CRITERIA_SOURCES_V2['options.longDated.mode']}</span></p>
      <div className="lt-form-row">
        <div className="field"><label htmlFor="lt-call-s">{t('Symbol')}</label><input id="lt-call-s" dir="ltr" value={f.s} onChange={set('s')} autoCapitalize="characters" spellCheck={false} /></div>
        <div className="field"><label htmlFor="lt-call-spot">{t('Stock price')}</label><input id="lt-call-spot" inputMode="decimal" value={f.spot} onChange={set('spot')} /></div>
        <div className="field"><label htmlFor="lt-call-k">{t('Strike')}</label><input id="lt-call-k" inputMode="decimal" value={f.strike} onChange={set('strike')} /></div>
        <div className="field"><label htmlFor="lt-call-prem">{t('Premium per share')}</label><input id="lt-call-prem" inputMode="decimal" value={f.premium} onChange={set('premium')} /></div>
        <div className="field"><label htmlFor="lt-call-exp">{t('Expiry')}</label><input id="lt-call-exp" type="date" value={f.expiry} onChange={set('expiry')} /></div>
        <div className="field"><label htmlFor="lt-call-n">{t('Contracts')}</label><input id="lt-call-n" inputMode="numeric" value={f.contracts} onChange={set('contracts')} placeholder={String(o.sizing.contractsDefault)} /></div>
        <div className="field"><label htmlFor="lt-call-delta">{t('Delta (from the broker, optional)')}</label><input id="lt-call-delta" inputMode="decimal" dir="ltr" value={f.delta} onChange={set('delta')} /></div>
      </div>
      <div className="lt-form-row">
        <div className="field"><label htmlFor="lt-call-eps">{t('EPS of the estimate year')}</label><input id="lt-call-eps" inputMode="decimal" value={f.eps} onChange={set('eps')} /></div>
        <div className="field"><label htmlFor="lt-call-pe">{t('Exit P/E')}</label><input id="lt-call-pe" inputMode="decimal" value={f.exitPe} onChange={set('exitPe')} /></div>
        <div className="field"><label htmlFor="lt-call-an">{t('Analysts on that year')}</label><input id="lt-call-an" inputMode="numeric" value={f.analysts} onChange={set('analysts')} /></div>
        <div className="field"><label htmlFor="lt-call-kind">{t('Type')}</label>
          <select id="lt-call-kind" value={`${side}:${kind}`} onChange={e => { const [a, b] = e.target.value.split(':'); setSide(a as OptionSide); setKind(b as OptionKind) }}>
            <option value="long:call">{t('Long call')}</option><option value="long:put">{t('Long put')}</option>
            <option value="short:call">{t('Short call (written)')}</option><option value="short:put">{t('Short put (written)')}</option>
          </select>
        </div>
      </div>
      <div className="lt-checks-row">
        <label><input type="checkbox" checked={farthest === true} onChange={e => setFarthest(e.target.checked ? true : null)} /> {t('This is the farthest listed expiry')}</label>
        <label><input type="checkbox" checked={checklistDone} onChange={e => setChecklistDone(e.target.checked)} /> {t('I did the stock’s checklist')}</label>
      </div>
      <div className="btn-row">
        <button type="button" className="btn secondary" onClick={fill}>{t('Fill from the second way')}</button>
        <button type="button" className="btn secondary" onClick={() => { setF(blankCall); setFillNote(null); setFarthest(null); setChecklistDone(false); setFundamental('unknown') }}>{t('Clear')}</button>
      </div>
      {fillNote && <p className="hint">{fillNote}</p>}

      {be != null ? (
        <div className="lt-tiles">
          <div className="lt-tile"><span>{t('Break-even at expiry')}</span><b dir="ltr">{money(be)}</b></div>
          <div className="lt-tile"><span>{t('Required move')}</span><b dir="ltr">{move == null ? '—' : signedPct(move / 100, 2)}</b></div>
          <div className="lt-tile"><span>{t('Maximum loss')}</span><b dir="ltr">{side === 'long' && prem != null ? money(maxLossLong(prem, contracts)) : t('Unlimited for a written call')}</b></div>
          <div className="lt-tile"><span>{t('Potential vs {x}%', { x: o.longDated.minPotentialPct })}</span><b dir="ltr" className={potential == null ? '' : potential >= o.longDated.minPotentialPct ? 'positive' : 'warn'}>{potential == null ? '—' : signedPct(potential / 100, 2)}</b></div>
          {svc && <div className="lt-tile"><span>{t('Stock / call to the future value')}</span><b dir="ltr">{signedPct(svc.stockToFvPct / 100, 1)} · {signedPct(svc.callToFvPct / 100, 1)}</b></div>}
        </div>
      ) : <p className="hint">{t('Example from the lesson: strike 12.5 + premium 3.5 on a price of 10.88 needs +47%.')}</p>}
      <DeltaExposure x={{ kind, side, delta: n(f.delta), contracts, spot, portfolio }} premium={side === 'long' ? prem : null} />
      {K != null && prem != null && <PayoffChart kind={kind} side={side} strike={K} premium={prem} contracts={contracts} spot={spot} fv={fv} />}
      {fv != null && <p className="hint">{t('The future value is not discounted for the option, while the second way discounts it for the stock; both are shown as in the lesson (assumption).')}</p>}

      {checks.length > 0 && (
        <ul className="check-list lt-rules">{checks.map(c => (
          <li key={c.id} className={`lt-rule ${c.st}`}>
            <span className="lt-mark" aria-hidden="true">{ST_MARK[c.st]}</span>
            <span>{label(c)} <span className="subtle">· {t(MODE_TEXT[c.mode] ?? c.mode)}{detail(c) ? ` · ${detail(c)}` : ''}</span></span>
            <span className="lt-src lt-chip-src" dir="ltr">{c.src}</span>
          </li>
        ))}</ul>
      )}

      <details className="lt-details">
        <summary>{t('Position already open')}</summary>
        <div className="lt-form-row">
          <div className="field"><label htmlFor="lt-call-cur">{t('Premium now, per share')}</label><input id="lt-call-cur" inputMode="decimal" value={f.current} onChange={set('current')} /></div>
          <div className="field"><label htmlFor="lt-call-fund">{t('Did something fundamental change in the company?')}</label>
            <select id="lt-call-fund" value={fundamental} onChange={e => setFundamental(e.target.value as typeof fundamental)}>
              <option value="unknown">{t('Not answered')}</option><option value="no">{t('No')}</option><option value="yes">{t('Yes')}</option>
            </select>
          </div>
        </div>
        <ul className="check-list lt-rules">
          {exitC && (
            <li className={`lt-rule ${exitC.st === 'fail' ? 'fail' : exitC.st}`}>
              <span className="lt-mark" aria-hidden="true">{exitC.st === 'fail' ? '!' : ST_MARK[exitC.st]}</span>
              <span>{label(exitC)} <span className="subtle">· {exitC.v.pnlPct == null ? '—' : signedPct(Number(exitC.v.pnlPct) / 100, 2)}{exitC.code ? ` · ${t(EXIT_TEXT[exitC.code], { x: o.exit.lossAlertPct })}` : ''}</span></span>
              <span className="lt-src" dir="ltr">{exitC.src}</span>
            </li>
          )}
          {expC && (
            <li className={`lt-rule ${expC.st}`}>
              <span className="lt-mark" aria-hidden="true">{expC.st === 'fail' ? '!' : ST_MARK[expC.st]}</span>
              <span>{label(expC)} <span className="subtle">· {expC.v.days == null ? '—' : t('{n} days', { n: String(expC.v.days) })}{expC.st === 'fail' ? ` · ${t('The lesson’s two choices: exit before expiry, or let it be exercised and take the shares (capital {c}).', { c: money(Number(expC.v.exerciseCapital)) })}` : ''}</span></span>
              <span className="lt-src" dir="ltr">{expC.src}</span>
            </li>
          )}
          {contracts > 1 && (() => { const pc = partialExit(contracts, o.exit.mode); return (
            <li className="lt-rule na"><span className="lt-mark" aria-hidden="true">–</span><span>{t('With {n} contracts, the lesson allows exiting part of the position.', { n: contracts })}</span><span className="lt-src" dir="ltr">{pc.src}</span></li>
          ) })()}
        </ul>
        {!exitC && !expC && <p className="hint">{t('Type the premium paid, the premium now and the expiry to run the lesson’s checks.')}</p>}
        <p className="hint">{t('No profit target and no rolling were taught; a large open gain with time left is held in the lesson (lesson5-options@1:38:57–1:39:14).')}</p>
      </details>
    </details>
  )
}

/** Payoff at expiry in dollars for the typed position, always left to right. Piecewise linear, so three points draw it. */
function PayoffChart({ kind, side, strike, premium, contracts, spot, fv }: { kind: OptionKind; side: OptionSide; strike: number; premium: number; contracts: number; spot: number | null; fv: number | null }) {
  const t = useT()
  const W = 320, H = 150, P = 18
  const be = breakEven(kind, strike, premium)
  const xmax = Math.max(strike * 1.6, (be ?? 0) * 1.25, (fv ?? 0) * 1.1, (spot ?? 0) * 1.4)
  const at = (S: number) => optionPayoff({ kind, side, strike, premium, contracts }, S)?.total ?? 0
  const xs = [0, strike, xmax]
  const ys = xs.map(at)
  let lo = Math.min(0, ...ys), hi = Math.max(0, ...ys)
  if (hi - lo < 1e-9) { lo -= 1; hi += 1 }
  const x = (S: number) => P + (S / xmax) * (W - 2 * P)
  const y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P)
  const marks = [
    { k: 'K', v: strike, cls: 'k' },
    ...(be != null && be > 0 ? [{ k: 'BE', v: be, cls: 'be' }] : []),
    ...(spot != null ? [{ k: 'S', v: spot, cls: 'spot' }] : []),
    ...(fv != null && fv < xmax ? [{ k: 'FV', v: fv, cls: 'fv' }] : []),
  ]
  const fvPay = fv != null ? at(fv) : null
  return (
    <figure className="lt-payoff" dir="ltr">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" fontSize={9} fill="currentColor" role="img" aria-label={t('Payoff at expiry in dollars, by the stock price at expiry')}>
        <line className="lt-payoff-zero" stroke="currentColor" strokeOpacity={0.4} x1={P} x2={W - P} y1={y(0)} y2={y(0)} />
        {marks.map(m => (
          <g key={m.k} className={`lt-payoff-mark ${m.cls}`}>
            <line x1={x(m.v)} x2={x(m.v)} y1={P} y2={H - P} stroke="currentColor" strokeOpacity={0.35} strokeDasharray="3 3" />
            <text x={x(m.v)} y={P - 4} textAnchor="middle">{m.k}</text>
          </g>
        ))}
        <polyline className={`lt-payoff-line ${side}`} fill="none" stroke="currentColor" strokeWidth={2} points={xs.map((S, i) => `${x(S).toFixed(1)},${y(ys[i]).toFixed(1)}`).join(' ')} />
        <text className="lt-payoff-axis" x={P} y={H - 4}>0</text>
        <text className="lt-payoff-axis" x={W - P} y={H - 4} textAnchor="end">{money(xmax)}</text>
      </svg>
      <figcaption className="hint">
        {t('Payoff at expiry for {n} contract(s) of {m} shares: K strike, BE break-even, S price now, FV future value.', { n: contracts, m: CONTRACT_SIZE })}
        {fvPay != null && ` ${t('At the future value: {v}.', { v: money(fvPay) })}`}
      </figcaption>
    </figure>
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
