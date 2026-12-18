import ScrollableTable from '../living/ScrollableTable'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useT } from '../../lib/i18n'
import { usePref } from '../../lib/prefs'
import { useMonthlyTop10 } from '../../lib/useMonthlyTop10'
import { emptyPins, isLtPins, LT_PINS_MAX, type LtPins, type ScreenRow } from '../../lib/ltTypes'
import { compareRows } from '../../lib/ltRules'
import {
  heldSymbols, jobAt, loadSnapFactsMany, LT_CRON_MIGRATION, LT_MIGRATION, metricsFor, missedGates, runBuild, runRefresh, runSetupCheck,
  type BuildResult, type LtError, type LtScreen, type SetupCheck, type SnapFacts,
} from '../../lib/ltApi'
import { companyKey, isSymbol, toAppSymbol } from '../../lib/shareClass'
import { compact, num2, pct, px, signedPct } from '../../lib/format'
import type { LtMetrics } from '../../lib/ltTypes'
import { RULE_TEXT, SCREEN_CLS, SCREEN_TEXT, useScreen } from './StockTab'
import { StageChip } from './LifeCycle'
import type { LtCtx } from '../../pages/LongTerm'

/** Shown for a value lt_metrics does not have: never 0 (18.12). */
export const MISSING = 'Missing'
type CellIn = Pick<LtMetrics, 'sector' | 'price' | 'day' | 'revY' | 'epsY' | 'nm' | 'roe' | 'debtCap'>
const frac = (n: number | null | undefined) => (n == null || !isFinite(n) ? MISSING : pct(n, 1))
/** The lt_metrics columns as text. Ratios are fractions (0.25 = 25%); a null is Missing, a real 0 stays 0.0%. */
export function shortlistCells(m: CellIn | null | undefined) {
  return {
    sector: m?.sector || MISSING,
    price: m?.price == null || !isFinite(m.price) ? MISSING : px(m.price),
    day: m?.day ?? null,
    revY: frac(m?.revY), epsY: frac(m?.epsY), nm: frac(m?.nm), roe: frac(m?.roe), debtCap: frac(m?.debtCap),
  }
}
const EXTRA_COLS = [['revY', 'Revenue growth (yr)'], ['epsY', 'EPS growth (yr)'], ['nm', 'Net margin'], ['roe', 'ROE'], ['debtCap', 'Debt ÷ market cap']] as const

type Chip = 'all' | 'pass' | 'near' | 'data' | 'held' | 'top10'
type Sort = 'valuation' | 'score' | 'cap'
const CHIP_TEXT: Record<Chip, string> = {
  all: 'All',
  pass: 'Passes',
  near: 'One step short',
  data: 'Needs data',
  held: 'Held',
  top10: 'Top 10',
}
const SORT_TEXT: Record<Sort, string> = {
  valuation: 'Valuation first',
  score: 'Score',
  cap: 'Market cap',
}
/** Setup steps (design-longSpec §8). Each is marked done from what the app can see: the tables, the function's own
 * check, the jobs it wrote, the price day and the loaded metrics. */
const STEP_TEXT: Record<string, string> = {
  migration: 'Apply the migration {file} in Supabase.',
  function: 'The long-term Edge Function answers (Check the setup).',
  secrets: 'Its secrets are set: SEC_USER_AGENT, LT_CRON_SECRET and INGEST_SECRET (Check the setup shows which).',
  cron: 'The schedules of {cron} run the data collection with the Mac off.',
  universe: 'The first run reads SEC data for about 1,520 companies (about 4.5 hours; Build a batch runs 12 now).',
  prices: 'The IBKR worker loads the daily closes in the evening (python worker.py --lt-prices --all the first time, about 4.3 hours).',
  rules: 'The rule screen then fills this list, re-checked in this browser whenever the rules or inputs change.',
}
const STEPS = ['migration', 'function', 'secrets', 'cron', 'universe', 'prices', 'rules']
/** Secrets the setup check reports (names only, never values). */
const SECRET_TEXT: Record<string, string> = {
  SEC_USER_AGENT: 'SEC contact (User-Agent)',
  LT_CRON_SECRET: 'Schedule secret',
  INGEST_SECRET: 'Worker secret',
  TELEGRAM: 'Telegram bot',
}
const PAGE_ROWS = 50
/** The facts schedule runs every 2 minutes (design-longSpec §2.2); a run within a day shows it is set up (A). */
const CRON_RECENT_MS = 24 * 3600_000
/** The long-term function's facts outcome for one symbol (FactsOutcome), in words. */
const REFRESH_STATUS_TEXT: Record<string, string> = {
  ok: 'Fetched',
  too_large: 'Fetched from the SEC concept files (the full file is too large)',
  missing: 'SEC has no data for this company',
  failed: 'The SEC fetch failed',
  deferred: 'Not finished in this run: it will be fetched again',
}

export default function ShortlistTab({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const screen = useScreen(ctx)
  return (
    <div className="stack lt-tab">
      {screen && screen.rows.length > 0 && ctx.fresh.building && (
        <p className="warning">{t('Building data: {n} of {m}', { n: ctx.fresh.facts ?? 0, m: ctx.fresh.universe ?? 0 })} · {t('The list grows as the build goes on.')}</p>
      )}
      {screen && screen.rows.length > 0 ? <Rows ctx={ctx} rows={screen.rows} /> : <Setup ctx={ctx} open />}
      {screen && screen.rows.length > 0 && <WhyNot ctx={ctx} screen={screen} />}
      {screen && screen.rows.length > 0 && <Setup ctx={ctx} open={false} />}
    </div>
  )
}

function Setup({ ctx, open }: { ctx: LtCtx; open: boolean }) {
  const t = useT()
  const f = ctx.fresh
  const [check, setCheck] = useState<SetupCheck | null>(null)
  const [built, setBuilt] = useState<BuildResult | null>(null)
  const [busy, setBusy] = useState<'check' | 'build' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const factsAt = jobAt(ctx.data.jobs, 'facts')
  const done = (step: string): boolean | null => {
    switch (step) {
      case 'migration': return !ctx.data.missing
      case 'function': return check ? true : ctx.data.jobs.length > 0 ? true : null
      case 'secrets': return check ? ['SEC_USER_AGENT', 'LT_CRON_SECRET', 'INGEST_SECRET'].every(k => check.secrets[k]) : null
      case 'cron': return factsAt ? Date.now() - Date.parse(factsAt) < CRON_RECENT_MS : null
      case 'universe': return !!f.universe
      case 'prices': return !!f.priceDay
      default: return Object.keys(ctx.data.metrics).length > 0
    }
  }
  const run = async (kind: 'check' | 'build') => {
    setBusy(kind); setError(null)
    try {
      if (kind === 'check') setCheck(await runSetupCheck())
      else { setBuilt(await runBuild()); await ctx.reload() }
    } catch (e) { const x = e as LtError; setError(t(x.message, x.vars)) } finally { setBusy(null) }
  }

  return (
    <details className="card lt-building lt-details-card" open={open || undefined}>
      <summary className="card-title">{open ? t('Shortlist') : t('Data setup')}</summary>
      {f.universe ? (
        <p className="subtle">{t('Building data: {n} of {m}', { n: f.facts ?? 0, m: f.universe })}</p>
      ) : (
        <p className="subtle">{t('The shortlist screens about 1,520 US companies (the S&P 1500 plus QQQ, your holdings and extra names) with the lesson rules, once their data is collected.')}</p>
      )}
      <ol className="lt-steps">{STEPS.map(s => {
        const d = done(s)
        return (
          <li key={s} className={d ? 'done' : ''}>
            <span className="lt-mark" aria-hidden="true">{d ? '✓' : d === false ? '✗' : '·'}</span>
            <span>{t(STEP_TEXT[s], { file: LT_MIGRATION, cron: LT_CRON_MIGRATION })}</span>
          </li>
        )
      })}</ol>
      {check && (
        <ul className="check-list lt-rules">
          {Object.entries(check.secrets).map(([k, ok]) => (
            <li key={k} className={`lt-rule ${ok ? 'pass' : 'fail'}`}><span className="lt-mark" aria-hidden="true">{ok ? '✓' : '✗'}</span><span>{t(SECRET_TEXT[k] ?? k)} <span className="lt-src" dir="ltr">{k}</span></span></li>
          ))}
          {([['sec', 'SEC answers'], ['wiki', 'Wikipedia answers']] as const).map(([k, label]) => {
            const p = check[k]
            return <li key={k} className={`lt-rule ${p?.ok ? 'pass' : 'fail'}`}><span className="lt-mark" aria-hidden="true">{p?.ok ? '✓' : '✗'}</span><span>{t(label)}{p?.ms != null && <span className="subtle" dir="ltr"> · {Math.round(p.ms)} ms</span>}</span></li>
          })}
        </ul>
      )}
      {built && <p className="hint">{t('{n} companies processed; {due} still due.', { n: built.done.length, due: built.due ?? '—' })}</p>}
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn secondary" onClick={() => run('check')} disabled={ctx.demo || !!busy}>{busy === 'check' ? t('Checking…') : t('Check the setup')}</button>
        <button type="button" className="btn secondary" onClick={() => run('build')} disabled={ctx.demo || !!busy || !!ctx.data.missing}>{busy === 'build' ? t('Building…') : t('Build a batch now')}</button>
        {open && <button type="button" className="btn secondary" onClick={() => ctx.setTab('stock')}>{t('Open the calculator')}</button>}
      </div>
      <p className="hint">{ctx.demo ? t('Not available in demo mode.') : t('Check the setup reads which secrets are set (never their values) and whether SEC and Wikipedia answer. Build a batch collects up to 12 due companies now, as the schedule does.')}</p>
      {open && <p className="hint">{t('Meanwhile the Plan, the course calculator on the Stock tab, Top 10 and Tracking work with what you enter.')}</p>}
    </details>
  )
}

/** "Why not?": one symbol against the same stats, in this browser; a symbol not collected yet can be fetched now. */
function WhyNot({ ctx, screen }: { ctx: LtCtx; screen: LtScreen }) {
  const t = useT()
  const [text, setText] = useState('')
  const [s, setS] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const row = s ? screen.rows.find(r => companyKey(r.s) === companyKey(s)) ?? null : null

  function go(e: FormEvent) {
    e.preventDefault()
    const x = toAppSymbol(text)
    setMsg(null)
    if (isSymbol(x)) setS(x)
  }
  // The latest reload, read when a refresh ends: a new reload after that refresh must not start another one.
  const reloadRef = useRef(ctx.reload)
  reloadRef.current = ctx.reload
  const shouldFetch = !!s && !row && !ctx.demo && !ctx.data.missing
  useEffect(() => {
    if (!shouldFetch) return
    let active = true
    runRefresh(s).then(async r => {
      if (!active) return
      setMsg(t('{s}: {status}', { s: r.symbol, status: t(REFRESH_STATUS_TEXT[r.status ?? ''] ?? 'Not available') }))
      await reloadRef.current()
    }).catch(e => {
      if (active) { const x = e as LtError; setMsg(t(x.message, x.vars)) }
    })
    return () => { active = false }
    // The explicit symbol lookup already authorizes the refresh. Re-rendering, a new reload or switching language must not repeat it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s, shouldFetch])


  return (
    <article className="card">
      <h3 className="card-title">{t('Why not? (check one symbol)')}</h3>
      <form className="lt-pick" onSubmit={go}>
        <label htmlFor="lt-why" className="lt-sr">{t('Symbol')}</label>
        <input id="lt-why" dir="ltr" value={text} onChange={e => setText(e.target.value.toUpperCase())} placeholder="AAPL" autoCapitalize="characters" spellCheck={false} />
        <button type="submit" className="btn secondary">{t('Check')}</button>
      </form>
      {s && row && (
        <div>
          <p><span dir="ltr" className="ticker">{row.s}</span> <span className={`top10-chip ${SCREEN_CLS[row.status]}`}>{t(SCREEN_TEXT[row.status])}</span></p>
          {missedGates(row).length > 0
            ? <ul className="lt-list">{missedGates(row).map(r => <li key={r.id}>{r.st === 'fail' ? '✗' : '?'} {t(RULE_TEXT[r.id] ?? r.id)}</li>)}</ul>
            : <p className="hint">{t('Every Must rule passes.')}</p>}
          <button type="button" className="btn secondary" onClick={() => ctx.openStock(row.s)}>{t('Every check, with evidence')}</button>
        </div>
      )}
      {s && !row && (
        <div>
          <p className="hint">{t('{s} is not in the collected data yet.', { s })}</p>
          {shouldFetch && !msg && <p role="status">{t('Fetching…')}</p>}
        </div>
      )}
      {msg && <p className="hint">{msg}</p>}
    </article>
  )
}

/** A fallback that stays the same object on every render (usePref returns it as is when nothing is stored). */
const NO_PINS: LtPins = emptyPins()

function Rows({ ctx, rows }: { ctx: LtCtx; rows: ScreenRow[] }) {
  const t = useT()
  const [pins, setPins] = usePref<LtPins>('ltPins', NO_PINS, isLtPins)
  const { list: top10 } = useMonthlyTop10()
  const [chip, setChip] = useState<Chip>('all')
  const [sector, setSector] = useState('')
  const [sort, setSort] = useState<Sort>('valuation')
  const [shown, setShown] = useState(PAGE_ROWS)
  const [openRow, setOpenRow] = useState<string | null>(null)
  const held = useMemo(() => new Set(heldSymbols(ctx.trades).map(companyKey)), [ctx.trades])
  const top = useMemo(() => new Set((top10?.symbols ?? []).map(companyKey)), [top10])
  const sectors = useMemo(() => [...new Set(rows.map(r => metricsFor(ctx.data.metrics, r.s)?.sector).filter((x): x is string => !!x))].sort(), [rows, ctx.data.metrics])
  const counts = useMemo(() => ({ pass: rows.filter(r => r.status === 'pass').length, near: rows.filter(r => r.status === 'near').length, data: rows.filter(r => r.status === 'data').length }), [rows])

  const list = useMemo(() => {
    const keep = rows.filter(r => {
      const k = companyKey(r.s)
      if (chip === 'held' && !held.has(k)) return false
      if (chip === 'top10' && !top.has(k)) return false
      if ((chip === 'pass' || chip === 'near' || chip === 'data') && r.status !== chip) return false
      return !sector || metricsFor(ctx.data.metrics, r.s)?.sector === sector
    })
    const cap = (r: ScreenRow) => metricsFor(ctx.data.metrics, r.s)?.cap ?? -1
    // "Value first" (growth@05:56–06:01): status, then the valuation factor, then the score (spec §3.7).
    return keep.sort((a, b) => sort === 'cap' ? cap(b) - cap(a) : sort === 'score' ? b.score - a.score : compareRows(a, b))
  }, [rows, chip, sector, sort, held, top, ctx.data.metrics])

  // Enrich the visible leading candidates only; a missing or unavailable estimate is never invented.
  const [supplement, setSupplement] = useState<Record<string, SnapFacts>>({})
  const needs = list.slice(0, 8).filter(r => {
    const m = metricsFor(ctx.data.metrics, r.s)
    return m?.cap == null || !m.sector
  }).map(r => r.s).join(',')
  useEffect(() => {
    if (ctx.demo || !needs) return
    let active = true
    void (async () => {
      const symbols = needs.split(',')
      const got = await loadSnapFactsMany(symbols).catch(() => ({} as Record<string, SnapFacts>))
      if (!active) return
      const found = Object.fromEntries(symbols.flatMap(s => { const f = got[s.trim().toUpperCase()]; return f ? [[s, f]] : [] }))
      if (Object.keys(found).length) setSupplement(cur => ({ ...cur, ...found }))
    })()
    return () => { active = false }
  }, [needs, ctx.demo])
  const has = (kind: keyof LtPins, s: string) => pins[kind].some(x => companyKey(x) === companyKey(s))
  function toggle(kind: 'include' | 'exclude', s: string) {
    const k = companyKey(s), drop = (l: string[]) => l.filter(x => companyKey(x) !== k), on = has(kind, s)
    const next: LtPins = { ...pins, [kind]: on ? drop(pins[kind]) : [...drop(pins[kind]), s].slice(-LT_PINS_MAX) }
    if (!on) { const other = kind === 'include' ? 'exclude' : 'include'; next[other] = drop(next[other]) }
    setPins(next)
  }

  return (
    <section className="card table-card lt-shortlist">
      <div className="card-head">
        <div>
          <div className="card-title">{t('Shortlist')}</div>
          <p className="subtle">{t('{n} companies checked against the lesson rules', { n: rows.length })} · {t('{p} pass, {n} one step short, {d} need data', { p: counts.pass, n: counts.near, d: counts.data })}</p>
        </div>
      </div>
      <div className="lt-filters">
        <div className="chips lt-chips" role="group" aria-label={t('Filter')}>
          {(Object.keys(CHIP_TEXT) as Chip[]).map(c => <button key={c} type="button" className={`chip${chip === c ? ' active' : ''}`} aria-pressed={chip === c} onClick={() => { setChip(c); setShown(PAGE_ROWS) }}>{t(CHIP_TEXT[c])}</button>)}
        </div>
        <div className="lt-form-row">
          <div className="field"><label htmlFor="lt-sl-sector">{t('Sector')}</label>
            <select id="lt-sl-sector" value={sector} onChange={e => { setSector(e.target.value); setShown(PAGE_ROWS) }}>
              <option value="">{t('All sectors')}</option>{sectors.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="lt-sl-sort">{t('Sort')}</label>
            <select id="lt-sl-sort" value={sort} onChange={e => setSort(e.target.value as Sort)}>
              {(Object.keys(SORT_TEXT) as Sort[]).map(s => <option key={s} value={s}>{t(SORT_TEXT[s])}</option>)}
            </select>
          </div>
        </div>
      </div>
      <ScrollableTable label={t('Shortlist')}>
        <table className="lt-table">
          <thead><tr>
            <th>{t('Symbol')}</th><th>{t('Status')}</th><th className="num">{t('Price')}</th><th className="num">{t('Market cap')}</th><th>{t('Sector')}</th><th>{t('Grades P/G/V')}</th><th className="num">{t('P/E vs sector')}</th><th className="num">{t('Margin')}</th>{EXTRA_COLS.map(([k, h]) => <th key={k} className="num">{t(h)}</th>)}<th>{t('Plan pins')}</th>
          </tr></thead>
          <tbody>{list.slice(0, shown).map(r => {
            const m = metricsFor(ctx.data.metrics, r.s)
            const cap = m?.cap ?? supplement[r.s]?.cap
            const sectorName = m?.sector ?? supplement[r.s]?.sector
            const pe = r.rules.find(x => x.id === 'val')?.items?.find(i => i.k === 'pe')
            const value = r.rules.find(x => x.id === 'value')
            const margin = typeof value?.v.marginPct === 'number' ? value.v.marginPct : null
            const missed = r.status === 'pass' ? [] : missedGates(r)
            const c = shortlistCells(m)
            const open = openRow === r.s
            const miss = (v: string) => (v === MISSING ? <span className="subtle">{t(MISSING)}</span> : <span dir="ltr">{v}</span>)
            return (
              <tr key={r.s} className={`lt-row${open ? ' open' : ''}`}>
                <td className="lt-cell-head">
                  <button type="button" className="ticker lt-linkbtn" dir="ltr" onClick={() => ctx.openStock(r.s)}>{r.s}</button>
                  <span className="company">{[m?.name, sectorName].filter(Boolean).join(' · ')}</span>
                  {r.flags.includes('stale_price') && <span className="top10-chip warn">{t('Stale price')}</span>}
                  {r.flags.includes('small_cap') && <span className="top10-chip muted">{t('Small company')}</span>}
                  <StageChip lc={m?.lc} cur={m?.cur} />
                  <button type="button" className="btn secondary sm lt-more-btn" aria-expanded={open} onClick={() => setOpenRow(open ? null : r.s)}>{t(open ? 'Fewer details' : 'More details')}</button>
                </td>
                <td data-label={t('Status')}>
                  <span className={`top10-chip ${SCREEN_CLS[r.status]}`}>{t(SCREEN_TEXT[r.status])}</span>
                  {missed.length > 0 && <span className="subtle lt-why"> {missed.slice(0, 2).map(x => t(RULE_TEXT[x.id] ?? x.id)).join(' · ')}</span>}
                </td>
                <td className="num" data-label={t('Price')}>{miss(c.price)}{c.price !== MISSING && c.day && <small className="subtle" dir="ltr"> {c.day}</small>}</td>
                <td className="num" data-label={t('Market cap')}><span dir="ltr">{cap == null ? '—' : `$${compact(cap)}`}</span>{m?.cap == null && cap != null && <small className="subtle"> FMP</small>}</td>
                <td className="lt-more" data-label={t('Sector')}>{c.sector === MISSING ? <span className="subtle">{t(MISSING)}</span> : c.sector}</td>
                <td className="lt-more" data-label={t('Grades P/G/V')}><span dir="ltr">{r.grades.prof ?? '—'} / {r.grades.growth ?? '—'} / {r.grades.val ?? '—'}</span></td>
                <td className="num lt-more" data-label={t('P/E vs sector')}>{pe && pe.val != null ? <span dir="ltr" className={pe.better ? 'positive' : ''}>{num2(pe.val, 1)} · {num2(pe.med, 1)}</span> : '—'}</td>
                <td className="num lt-more" data-label={t('Margin')}>{margin != null ? <span className={value?.st === 'pass' ? 'positive' : 'warn'}>{signedPct(margin / 100, 1)}</span> : '—'}</td>
                {EXTRA_COLS.map(([k, h]) => <td key={k} className="num lt-more" data-label={t(h)}>{miss(c[k])}</td>)}
                <td data-label={t('Plan pins')}>
                  <span className="lt-pins sm">
                    <button type="button" className={`btn secondary sm${has('include', r.s) ? ' on' : ''}`} aria-pressed={has('include', r.s)} onClick={() => toggle('include', r.s)}>{t('Include')}</button>
                    <button type="button" className={`btn secondary sm${has('exclude', r.s) ? ' on' : ''}`} aria-pressed={has('exclude', r.s)} onClick={() => toggle('exclude', r.s)}>{t('Exclude')}</button>
                  </span>
                </td>
              </tr>
            )
          })}</tbody>
        </table>
        {list.length === 0 && <div className="empty">{t('No companies match this filter.')}</div>}
      </ScrollableTable>
      {list.length > shown && <div className="reach"><button type="button" className="btn secondary" onClick={() => setShown(shown + PAGE_ROWS)}>{t('Show {n} more', { n: Math.min(PAGE_ROWS, list.length - shown) })}</button></div>}
      <div className="reach"><p className="hint">{t('P/E vs sector: the company’s P/E next to the sector median, as the lesson compares them (opra-1@04:56–05:03). Margin shows when calculator inputs are saved. Most companies need data until their estimates and checklist are entered: missing data never passes.')}</p></div>
    </section>
  )
}
