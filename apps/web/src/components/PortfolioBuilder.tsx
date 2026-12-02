import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { canShowAccountData } from '../lib/loadState'
import { AccountDataUnavailable } from './PortfolioSummary'
import { useT } from '../lib/i18n'
import { usePref } from '../lib/prefs'
import { fetchMarketData, fetchQuotes } from '../lib/market'
import { isDemo } from '../lib/data'
import { isTop10List, type Top10List } from '../lib/top10'
import { buildPlan, isAllocModel, LESSON_MODEL, longTermHoldings, type AllocModel, type PlanRow, type Profile } from '../lib/allocation'
import { money, pct, qty } from '../lib/format'

const STATUS_CLS: Record<PlanRow['status'], string> = { missing: 'muted', under: 'warn', ok: 'ok', over: 'danger', outside: 'muted' }

/** Long-term portfolio builder: the diversification lesson's model next to the long-term holdings. Display only. */
/** Amounts here come from the account settings and equity, which are placeholders until the account data loads. */
export default function PortfolioBuilder() {
  if (!canShowAccountData(useStore())) return <AccountDataUnavailable />
  return <Builder />
}

function Builder() {
  const t = useT()
  const { trades, usage, settings } = useStore()
  const [model, setModel] = usePref<AllocModel>('allocModel', LESSON_MODEL, isAllocModel)
  const [top10] = usePref<Top10List | null>('top10', null, (v): v is Top10List | null => v === null || isTop10List(v))
  const [prices, setPrices] = useState<Record<string, number | null>>({})
  const [profiles, setProfiles] = useState<Record<string, Profile>>({})
  const [loading, setLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const ltSymbols = useMemo(() => [...new Set(trades.filter(x => x.status === 'OPEN' && x.direction === 'LONG' && x.investment_horizon === 'LONG_TERM').map(x => x.symbol))], [trades])
  const unclassified = trades.filter(x => x.status === 'OPEN' && x.direction === 'LONG' && !x.investment_horizon).length
  const symbols = useMemo(() => [...new Set([...model.core.map(c => c.symbol), ...(top10?.symbols ?? []), ...ltSymbols])].sort(), [model.core, top10, ltSymbols])
  const coreSet = useMemo(() => new Set(model.core.map(c => c.symbol)), [model.core])
  const key = symbols.join(',')

  useEffect(() => {
    let alive = true
    fetchQuotes(key ? key.split(',') : []).then(q => { if (alive) setPrices(Object.fromEntries(Object.entries(q).map(([s, x]) => [s, x.price]))) }).catch(() => { if (alive) setError(t('Prices are unavailable. Holdings are valued at entry cost.')) })
    return () => { alive = false }
  }, [key, t])

  const plan = useMemo(() => buildPlan({ model, equity: usage.equity, top10: top10?.symbols ?? [], holdings: longTermHoldings(trades, prices), prices, profiles, fractional: settings.fractional_shares }), [model, usage.equity, top10, trades, prices, profiles, settings.fractional_shares])

  async function loadProfiles() {
    setError(null)
    const need = symbols.filter(s => !coreSet.has(s) && !profiles[s])
    const got: Record<string, Profile> = {}, failed: string[] = []
    for (const s of need) {
      setLoading(s)
      try { const d = await fetchMarketData(s); got[s] = { sector: d.profile?.sector ?? null, marketCap: d.profile?.marketCap ?? null } }
      catch { failed.push(s) }
    }
    setProfiles(p => ({ ...p, ...got })); setLoading(null)
    if (failed.length) setError(t('Company data could not be loaded for: {s}', { s: failed.join(', ') }))
  }

  const status = (r: PlanRow) => r.status === 'over' && r.overCap != null ? t('Above the {x}% cap', { x: r.overCap }) : t({ missing: 'Not held', under: 'Below the model', ok: 'On the model', over: 'Above the model', outside: 'Outside the model' }[r.status])
  const kind = (r: PlanRow) => t(r.kind === 'core' ? 'Index ETF' : r.kind === 'stock' ? 'Top 10' : 'Other holding')

  return (
    <div className="stack">
      <article className="card">
        <h2 className="card-title">{t('Long-term portfolio builder')}</h2>
        <p>{t('Lays the diversification lesson’s model over your long-term holdings: core index ETFs at fixed weights, stocks from your Top 10 list at a set weight, caps on a single stock, a small company and a sector.')}</p>
        <div className="desk-metrics">
          <div className="desk-metric"><span>{t('Plan base ({p}% of equity)', { p: model.basePct })}</span><b dir="ltr">{money(plan.base)}</b></div>
          <div className="desk-metric"><span>{t('Held long term')}</span><b dir="ltr">{money(plan.heldTotal)} · {pct(plan.base > 0 ? plan.heldTotal / plan.base : null, 0)}</b></div>
          <div className="desk-metric"><span>{t('Model total')}</span><b dir="ltr">{plan.plannedPct}%</b></div>
          <div className="desk-metric"><span>{t('Left unplanned / cash')}</span><b dir="ltr">{plan.unplannedPct}%</b></div>
        </div>
        {plan.unplannedPct < 0 && <p className="warning">{t('The model adds up to more than 100% of the base. Lower some weights in the settings.')}</p>}
        {!top10 && <p className="hint">{t('No Top 10 list yet, so only the index ETFs are planned.')} <Link to="/">{t('Enter it on the overview page.')}</Link></p>}
        {unclassified > 0 && <p className="hint">{t('{n} open holdings are not classified by horizon and are left out. Mark long-term ones on the overview page.', { n: unclassified })}</p>}
        <div className="btn-row">
          <button className="btn secondary" onClick={loadProfiles} disabled={loading != null || isDemo}>{loading ? t('Loading {s}…', { s: loading }) : t('Load sectors and company size')}</button>
        </div>
        {error && <p className="risk-note">{error}</p>}
      </article>

      <section className="card table-card">
        <div className="card-head"><div className="card-title">{t('Model vs holdings')}</div></div>
        <div className="table-scroll">
          <table>
            <thead><tr>
              <th>{t('Symbol')}</th><th>{t('Type')}</th><th className="num">{t('Model')}</th><th className="num">{t('Model amount')}</th>
              <th className="num">{t('Held')}</th><th className="num">{t('Weight')}</th><th className="num">{t('Gap to model')}</th><th className="num">{t('≈ shares to model')}</th><th>{t('Status')}</th>
            </tr></thead>
            <tbody>{plan.rows.map(r => (
              <tr key={r.symbol}>
                <td><Link className="ticker" to={`/analyze?s=${encodeURIComponent(r.symbol)}`}>{r.symbol}</Link>{(r.sector || r.smallCap) && <span className="company">{[r.sector, r.smallCap ? t('Small company') : null].filter(Boolean).join(' · ')}</span>}</td>
                <td>{kind(r)}</td>
                <td className="num">{r.targetPct == null ? '—' : `${r.targetPct}%`}</td>
                <td className="num">{money(r.target)}</td>
                <td className="num">{r.held ? money(r.held) : '—'}</td>
                <td className="num">{pct(r.heldPct, 1)}</td>
                <td className="num">{r.diff == null ? '—' : <span dir="ltr">{r.diff >= 0 ? '+' : '−'}{money(Math.abs(r.diff))}</span>}</td>
                <td className="num">{r.shares ? qty(r.shares) : '—'}</td>
                <td><span className={`top10-chip ${STATUS_CLS[r.status]}`}>{status(r)}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="reach">
          <div className="ai-sub">{t('Sectors of the individual stocks')}</div>
          {plan.sectors.length === 0 ? <p className="subtle">{t('Load sectors and company size to see this.')}</p> : (
            <div className="reach-bars">{plan.sectors.map(s => (
              <div key={s.sector} className="reach-bar sector-bar">
                <span>{s.sector}</span><div className="bar"><i style={{ width: `${Math.min(100, s.pct / (model.maxSectorPct / 100) * 100)}%`, background: s.over ? 'var(--red, #e5484d)' : undefined }} /></div><b>{pct(s.pct, 1)}</b>
              </div>
            ))}</div>
          )}
          {plan.sectors.some(s => s.over) && <p className="hint warning">{t('A sector is above the {x}% cap you set.', { x: model.maxSectorPct })}</p>}
          {plan.unknownProfiles > 0 && plan.sectors.length > 0 && <p className="hint">{t('{n} held stocks have no company data yet.', { n: plan.unknownProfiles })}</p>}
          <p className="hint">{t('QQQ and SMH are both heavy in technology, and the Top 10 names overlap with QQQ, so the real technology exposure is higher than the stock sectors show. The lesson also sets 15–20% for options, which is not modeled here.')}</p>
          <p className="hint">{t('Holdings are valued at the latest quote when available, otherwise at entry cost. The base uses account equity from recorded capital and closed trades.')}</p>
          <p className="subtle top10-note">{t('This measures the gap between your holdings and the rules you set. It is not a recommendation to buy or sell; check each company on its merits.')}</p>
        </div>
      </section>

      <ModelSettings model={model} onSave={setModel} />
    </div>
  )
}

function ModelSettings({ model, onSave }: { model: AllocModel; onSave(m: AllocModel): void }) {
  const t = useT()
  const toForm = (m: AllocModel) => ({ base: String(m.basePct), core: m.core.map(c => `${c.symbol} ${c.pct}`).join(', '), stock: String(m.stockPct), max: String(m.maxStockPct), small: String(m.smallCapPct), smallUnder: String(m.smallCapUnder / 1e9), sector: String(m.maxSectorPct) })
  const [f, setF] = useState(() => toForm(model))
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setF(toForm(model)), [model])
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })

  function save() {
    const core = f.core.toUpperCase().split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).map(s => { const [symbol, p] = s.split(/\s+/); return { symbol, pct: Number(p) } })
    // ...model keeps the fields this form does not show (slots, convictionPct, optionsPct from the long-term page)
    const next: AllocModel = { ...model, basePct: Number(f.base), core, stockPct: Number(f.stock), maxStockPct: Number(f.max), smallCapPct: Number(f.small), smallCapUnder: Number(f.smallUnder) * 1e9, maxSectorPct: Number(f.sector) }
    if (!isAllocModel(next)) { setError(t('Check the values: percentages between 0 and 100, and ETFs written as "SYMBOL percent", separated by commas.')); return }
    setError(null); onSave(next)
  }

  return (
    <details className="card cash-flows">
      <summary className="card-title">{t('Model settings')}</summary>
      <p className="subtle">{t('Defaults come from the diversification lesson. Saved to your account.')}</p>
      <div className="form-grid">
        <div className="field"><label htmlFor="am-base">{t('Plan share of equity (%)')}</label><input id="am-base" type="number" inputMode="decimal" value={f.base} onChange={set('base')} /></div>
        <div className="field full"><label htmlFor="am-core">{t('Index ETFs and weights (%)')}</label><input id="am-core" dir="ltr" value={f.core} onChange={set('core')} placeholder="QQQ 15, SPY 15, IWM 10, SMH 10" /></div>
        <div className="field"><label htmlFor="am-stock">{t('Weight per Top 10 stock (%)')}</label><input id="am-stock" type="number" inputMode="decimal" value={f.stock} onChange={set('stock')} /></div>
        <div className="field"><label htmlFor="am-max">{t('Cap on one stock (%)')}</label><input id="am-max" type="number" inputMode="decimal" value={f.max} onChange={set('max')} /></div>
        <div className="field"><label htmlFor="am-small">{t('Cap on a small company (%)')}</label><input id="am-small" type="number" inputMode="decimal" value={f.small} onChange={set('small')} /></div>
        <div className="field"><label htmlFor="am-under">{t('Small company: market cap under ($ billions)')}</label><input id="am-under" type="number" inputMode="decimal" value={f.smallUnder} onChange={set('smallUnder')} /></div>
        <div className="field"><label htmlFor="am-sector">{t('Cap on one sector (%)')}</label><input id="am-sector" type="number" inputMode="decimal" value={f.sector} onChange={set('sector')} /></div>
      </div>
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="top10-actions">
        <button className="btn" onClick={save}>{t('Save model')}</button>
        <button className="btn secondary" onClick={() => { onSave(LESSON_MODEL); setError(null) }}>{t('Back to the lesson defaults')}</button>
      </div>
    </details>
  )
}
