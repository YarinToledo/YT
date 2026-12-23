import {calculate51,computeEnabled} from '../../lib/useCompute51'
import ScrollableTable from '../living/ScrollableTable'
import Explain from '../Explain'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { usePref } from '../../lib/prefs'
import { useMonthlyTop10 } from '../../lib/useMonthlyTop10'
import { isAllocModel, LESSON_MODEL, longTermHoldings, type AllocModel, type PlanRow, type Profile } from '../../lib/allocation'
import { buildLtPlan, collectCandidates, proposeSlots, slotOptions, type PlanWarning, type SkipReason, type SlotTag } from '../../lib/ltPlan'
import { emptyPins, isLtPins, type LtPins, type ValueResult } from '../../lib/ltTypes'
import { heldSymbols, inputsFor, loadPrices, loadSnapFactsMany, metricsFor, parseNum, valueFor, type PriceInfo, type SnapFacts } from '../../lib/ltApi'
import { companyKey } from '../../lib/shareClass'
import { money, pct, qty, signedPct } from '../../lib/format'
import { canShowAccountData } from '../../lib/loadState'
import { AccountDataUnavailable } from '../PortfolioSummary'
import type { LtCtx } from '../../pages/LongTerm'
import PlanPerformance from './PlanPerformance'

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
  core_over_100: 'The index ETFs add up to more than 100%.',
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

/** usePref hands back its fallback when nothing is stored. Module constants keep that the same object on every render,
 * so the memos below and the ETF return draft in TargetCard do not reset whenever the page re-renders. */
const NO_PINS: LtPins = emptyPins()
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
  const [savedModel, setModel] = usePref<AllocModel>('allocModel', LESSON_MODEL, isAllocModel)
  const model = useMemo(() => ({ ...savedModel, optionsPct: 0 }), [savedModel])
  const { list: top10 } = useMonthlyTop10()
  const [pins] = usePref<LtPins>('ltPins', NO_PINS, isLtPins)
  const [prices, setPrices] = useState<Record<string, PriceInfo>>({})
  const [priceError, setPriceError] = useState<string | null>(null)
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

  const [checked,record]=useState<{plan:typeof plan;label:string}>()
  async function comparePlan(){
    record({plan,label:'בודק…'})
    const result=await calculate51<'balance'>({mode:'balance',plan:{model,equity:usage.equity,holdings:[...holdings],prices:px,candidates,pins,criteria:ctx.criteria,profiles,fractional:settings.fractional_shares}})
    record({plan,label:!result?'השרת אינו זמין · מוצג החישוב המקומי':
      JSON.stringify(result.plan)===JSON.stringify(plan)?'האיזון תואם לחישוב השרת':'נמצא פער · יש לבדוק לפני פעולה'})
  }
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
  const profileKey = [...new Set([...proposal.slots.map(s => s.s), ...held])]
    .filter(s => !coreSet.has(companyKey(s)) && !metricsFor(ctx.data.metrics, s)).sort().join(',')
  useEffect(() => {
    if (ctx.demo || !profileKey) return
    let alive = true
    const symbols = profileKey.split(',')
    setLoadError(null)
    void (async () => {
      const got: Record<string, SnapFacts> = await loadSnapFactsMany(symbols).catch(() => ({}))
      if (!alive) return
      const failed = symbols.filter(s => !got[s.trim().toUpperCase()])
      ctx.addFacts(got)
      if (failed.length) setLoadError(failed.join(', '))
    })()
    return () => { alive = false }
  }, [profileKey, ctx.demo, ctx.addFacts])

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
        {computeEnabled&&<div><button type="button" onClick={comparePlan} disabled={checked?.plan===plan&&checked.label==='בודק…'}>אימות האיזון מול השרת</button>
          <span role="status">{checked?.plan===plan?checked.label:''}</span></div>}
        <div className="lt-tiles">
          <div className="lt-tile"><span>{t('Plan base ({p}% of equity)', { p: model.basePct })} · הון לאחר מימושים</span><b dir="ltr">{money(plan.base)}</b></div>
          <div className="lt-tile"><span>{t('Held long term')} · ניצול יעד התוכנית</span><b dir="ltr">{money(plan.heldTotal)} · {pct(plan.base > 0 ? plan.heldTotal / plan.base : null, 1)}</b></div>
          <div className="lt-tile"><span>{t('Model total')}</span><b dir="ltr">{pctText(plan.plannedPct)}</b></div>
          <div className="lt-tile"><span>{t('Unfilled / cash')}</span><b dir="ltr">{pctText(Math.max(0, plan.unplannedPct))}</b></div>
          <div className="lt-tile"><span>{t('Stock slots')}</span><b dir="ltr">{proposal.slots.length}/{Math.floor(model.slots ?? 10)} · {pctText(proposal.basePct)}</b></div>
        </div>
        {proposal.warnings.length > 0 && (
          <ul className="lt-warnings">{proposal.warnings.filter(w => w !== 'options_outside_lesson').map(w => <li key={w} className="warning">{t(WARN_TEXT[w], { x: ctx.criteria.profit.maxUnprofitableWeightPct })}</li>)}</ul>
        )}
        {noScreen && <p className="hint">{t('The rule screen is not built yet, so the slots come from your Top 10 list, your long-term holdings and the names you include on the Stock tab.')}</p>}
        {!top10 && <p className="hint">{t('No Top 10 list yet.')} <button type="button" className="lt-linkbtn" onClick={() => ctx.setTab('top10')}>{t('Enter it on the Top 10 tab.')}</button></p>}
        {unclassified > 0 && <p className="hint">{t('{n} open holdings are not classified by horizon and are left out. Mark long-term ones on the overview page.', { n: unclassified })}</p>}
        <div className="btn-row">
          <Link className="btn secondary" to="/agents?tool=portfolio">{t('Full model settings')}</Link>
        </div>
        {loadError && <p className="risk-note">{t('Company data could not be loaded for: {s}', { s: loadError })}</p>}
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
                  <td className="num" data-label={t('Implied %/year')}>{r.kind === 'core' ? '—' : v ? signedPct(v.annualPct.mid / 100, 1) : '—'}</td>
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
        {proposal.sectors.length === 0 ? <p className="subtle">{t('No sector data yet.')}</p> : (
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

      <PlanPerformance ctx={ctx} rows={plan.rows} prices={prices} />
      <PlanControls model={savedModel} onSave={setModel} />
    </div>
  )
}

function PlanControls({ model, onSave }: { model: AllocModel; onSave(m: AllocModel): void }) {
  const t = useT()
  const toForm = (m: AllocModel) => ({ slots: String(m.slots ?? 10), conviction: String(m.convictionPct ?? 6.5) })
  const [f, setF] = useState(() => toForm(model))
  const [applied, showApplied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setF(toForm(model)), [model])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { showApplied(false); setF({ ...f, [k]: e.target.value }) }

  function save() {
    const next: AllocModel = { ...model, slots: parseNum(f.slots) ?? NaN, convictionPct: parseNum(f.conviction) ?? NaN }
    if (!isAllocModel(next)) { setError(t('Check the values: slots a whole number from 0 to 50, percentages from 0 to 100.')); return }
    setError(null); onSave(next); showApplied(true)
  }

  return (
    <details className="card lt-details-card">
      <summary className="card-title">{t('Slots and conviction')}</summary>
      <p className="subtle">{t('Changes are saved to your account with the rest of the model.')}</p>
      <div className="lt-form-row">
        <div className="field"><label htmlFor="lt-slots">{t('Stock slots')}</label><input id="lt-slots" inputMode="numeric" value={f.slots} onChange={set('slots')} /></div>
        <div className="field"><label htmlFor="lt-conv">{t('Conviction weight (%)')}</label><input id="lt-conv" inputMode="decimal" value={f.conviction} onChange={set('conviction')} /></div>
      </div>
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn" onClick={save}>{t('Save model')}</button>
        <button type="button" className="btn secondary" onClick={() => { onSave({ ...model, slots: LESSON_MODEL.slots, convictionPct: LESSON_MODEL.convictionPct }); setError(null); showApplied(true) }}>{t('Back to the lesson defaults')}</button>
      </div>
      {applied && <p role="status" className="hint model-feedback">{t('Model applied to this view')} · <bdi>{model.slots} / {model.convictionPct}%</bdi></p>}
      <p className="hint">{t('Mark a name as conviction on its Stock tab. The other model settings (base, ETFs, caps) are in the portfolio builder.')}</p>
    </details>
  )
}
