import { useMemo, useState } from 'react'
import { useT } from '../../lib/i18n'
import { usePref } from '../../lib/prefs'
import { isTop10List, type Top10List } from '../../lib/top10'
import { emptyPins, isLtPins, LT_PINS_MAX, type LtPins, type ScreenRow, type ScreenStatus } from '../../lib/ltTypes'
import { heldSymbols, inputsFor, LT_MIGRATION, metricsFor, valueFor } from '../../lib/ltApi'
import { companyKey } from '../../lib/shareClass'
import { sessionsBetween } from '../../lib/marketClock'
import { compact, num2, signedPct } from '../../lib/format'
import { SCREEN_CLS, SCREEN_TEXT } from './StockTab'
import type { LtCtx } from '../../pages/LongTerm'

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
/** Setup steps. Only the migration is in the repo; the data function, its schedule, the price load and the rule screen
 * ship later (WP3/WP4), so those steps say what they will do, with no command to run, and carry "Coming later". */
const STEP_TEXT: Record<string, string> = {
  migration: 'Apply the migration {file} in Supabase.',
  function: 'A long-term Edge Function collects the company data.',
  cron: 'A daily schedule keeps that data current.',
  universe: 'The first run reads SEC data for about 1,520 companies (about 4.5 hours).',
  prices: 'The IBKR worker loads the daily closes (about 4.3 hours the first time).',
  rules: 'The rule screen then fills this list, re-checked in this browser whenever the rules change.',
}
const STEPS = ['migration', 'function', 'cron', 'universe', 'prices', 'rules']
const LATER_STEPS: ReadonlySet<string> = new Set(['function', 'cron', 'universe', 'prices', 'rules'])
const PAGE_ROWS = 50
const STATUS_RANK: Record<ScreenStatus, number> = { pass: 0, near: 1, data: 2, fail: 3 }
const isTop10OrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)

/** Shortlist tab (spec §5). Until the data build and the rule screen run, it shows the setup steps; demo mode shows
 * eight fictional rows. Statuses describe the lesson rules, not advice. */
export default function ShortlistTab({ ctx }: { ctx: LtCtx }) {
  if (!ctx.screen) return <Building ctx={ctx} />
  return <Rows ctx={ctx} rows={ctx.screen} />
}

function Building({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const f = ctx.fresh
  // The universe is built by the Edge Function on its daily schedule, so once it exists those two steps are done too.
  const done = (step: string) => (step === 'migration' ? !ctx.data.missing
    : step === 'function' || step === 'cron' || step === 'universe' ? !!f.universe : step === 'prices' ? !!f.priceDay : false)
  return (
    <article className="card lt-building">
      <h2 className="card-title">{t('Shortlist')}</h2>
      {f.universe ? (
        <p className="warning">{t('Building data: {n} of {m}', { n: f.facts ?? 0, m: f.universe })} · {t('The rule screen is not connected yet.')}</p>
      ) : (
        <p className="subtle">{t('The shortlist screens about 1,520 US companies (the S&P 1500 plus QQQ, your holdings and extra names) with the lesson rules. Its data pipeline is not set up yet.')}</p>
      )}
      <ol className="lt-steps">{STEPS.map(s => {
        const later = LATER_STEPS.has(s) && !done(s)
        return (
          <li key={s} className={done(s) ? 'done' : ''}>
            <span className="lt-mark" aria-hidden="true">{done(s) ? '✓' : '·'}</span>
            <span>{t(STEP_TEXT[s], { file: LT_MIGRATION })}{later && <> <span className="top10-chip lt-tag muted">{t('Coming later')}</span></>}</span>
          </li>
        )
      })}</ol>
      <p className="hint">{t('Meanwhile the Plan, the course calculator on the Stock tab, Top 10 and Tracking work with what you enter.')}</p>
      <div className="btn-row">
        <button type="button" className="btn secondary" disabled title={t('Coming later')}>{t('Why not? (check one symbol)')}</button>
        <button type="button" className="btn secondary" onClick={() => ctx.setTab('stock')}>{t('Open the calculator')}</button>
      </div>
    </article>
  )
}

/** A fallback that stays the same object on every render (usePref returns it as is when nothing is stored). */
const NO_PINS: LtPins = emptyPins()

function Rows({ ctx, rows }: { ctx: LtCtx; rows: ScreenRow[] }) {
  const t = useT()
  const [pins, setPins] = usePref<LtPins>('ltPins', NO_PINS, isLtPins)
  const [top10] = usePref<Top10List | null>('top10', null, isTop10OrNull)
  const [chip, setChip] = useState<Chip>('all')
  const [sector, setSector] = useState('')
  const [sort, setSort] = useState<Sort>('valuation')
  const [shown, setShown] = useState(PAGE_ROWS)
  const held = useMemo(() => new Set(heldSymbols(ctx.trades).map(companyKey)), [ctx.trades])
  const top = useMemo(() => new Set((top10?.symbols ?? []).map(companyKey)), [top10])
  const sectors = useMemo(() => [...new Set(rows.map(r => metricsFor(ctx.data.metrics, r.s)?.sector).filter((x): x is string => !!x))].sort(), [rows, ctx.data.metrics])

  const list = useMemo(() => {
    const keep = rows.filter(r => {
      const k = companyKey(r.s)
      if (chip === 'held' && !held.has(k)) return false
      if (chip === 'top10' && !top.has(k)) return false
      if ((chip === 'pass' || chip === 'near' || chip === 'data') && r.status !== chip) return false
      return !sector || metricsFor(ctx.data.metrics, r.s)?.sector === sector
    })
    const cap = (r: ScreenRow) => metricsFor(ctx.data.metrics, r.s)?.cap ?? -1
    const vf = (r: ScreenRow) => r.valFactor ?? -1
    return keep.sort((a, b) => sort === 'cap' ? cap(b) - cap(a)
      : sort === 'score' ? b.score - a.score
        // "Value first" (growth@05:56–06:01): status, then the valuation factor, then the score.
        : STATUS_RANK[a.status] - STATUS_RANK[b.status] || vf(b) - vf(a) || b.score - a.score)
  }, [rows, chip, sector, sort, held, top, ctx.data.metrics])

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
          <p className="subtle">{t('{n} companies checked against the lesson rules', { n: rows.length })}</p>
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
      <div className="table-scroll">
        <table className="lt-table">
          <thead><tr>
            <th>{t('Symbol')}</th><th>{t('Status')}</th><th>{t('Grades P/G/V')}</th><th className="num">{t('P/E vs sector')}</th><th className="num">{t('Market cap')}</th><th className="num">{t('Margin')}</th><th>{t('Plan pins')}</th>
          </tr></thead>
          <tbody>{list.slice(0, shown).map(r => {
            const m = metricsFor(ctx.data.metrics, r.s)
            const pe = r.rules.find(x => x.id === 'val')?.items?.find(i => i.k === 'pe')
            const inp = inputsFor(ctx.inputs, r.s)?.data
            const v = inp ? valueFor({ price: m?.price, metrics: m, inputs: inp, criteria: ctx.criteria }) : null
            // A price older than stats.maxPriceAgeSessions (10) leaves the P/E statistics (spec §7).
            const stale = !!m?.day && sessionsBetween(m.day, ctx.today) > ctx.criteria.stats.maxPriceAgeSessions
            return (
              <tr key={r.s} className="lt-row">
                <td className="lt-cell-head">
                  <button type="button" className="ticker lt-linkbtn" dir="ltr" onClick={() => ctx.openStock(r.s)}>{r.s}</button>
                  <span className="company">{[m?.name, m?.sector].filter(Boolean).join(' · ')}</span>
                  {stale && <span className="top10-chip warn">{t('Stale price')}</span>}
                </td>
                <td data-label={t('Status')}><span className={`top10-chip ${SCREEN_CLS[r.status]}`}>{t(SCREEN_TEXT[r.status])}</span></td>
                <td data-label={t('Grades P/G/V')}><span dir="ltr">{r.grades.prof ?? '—'} / {r.grades.growth ?? '—'} / {r.grades.val ?? '—'}</span></td>
                <td className="num" data-label={t('P/E vs sector')}>{pe && pe.val != null ? <span dir="ltr" className={pe.better ? 'positive' : ''}>{num2(pe.val, 1)} · {num2(pe.med, 1)}</span> : '—'}</td>
                <td className="num" data-label={t('Market cap')}><span dir="ltr">{m?.cap == null ? '—' : `$${compact(m.cap)}`}</span></td>
                <td className="num" data-label={t('Margin')}>{v?.ok ? <span className={v.value.pass ? 'positive' : 'warn'}>{signedPct(v.value.marginPct.mid / 100, 1)}</span> : '—'}</td>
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
      </div>
      {list.length > shown && <div className="reach"><button type="button" className="btn secondary" onClick={() => setShown(shown + PAGE_ROWS)}>{t('Show {n} more', { n: Math.min(PAGE_ROWS, list.length - shown) })}</button></div>}
      <div className="reach"><p className="hint">{t('P/E vs sector: the company’s P/E next to the sector median, as the lesson compares them (opra-1@04:56–05:03). Margin shows when calculator inputs are saved.')}</p></div>
    </section>
  )
}
