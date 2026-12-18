import { useEffect, useMemo, useState } from 'react'
import LineChart from './LineChart'
import { useT } from '../../lib/i18n'
import { lotsFromTrades, periodReturns, trackVsBenchmarks, type Closes, type TrackMissingReason } from '../../lib/ltTrack'
import { CRITERIA_SOURCES_V2, type EvaluationPeriod } from '../../lib/ltCriteria'
import { addDays, loadCloses, type ClosesSource } from '../../lib/ltApi'
import { money, pct, qty, signedPct } from '../../lib/format'
import type { LtCtx } from '../../pages/LongTerm'

const MISSING_TEXT: Record<TrackMissingReason, string> = {
  no_open_day: 'No open date',
  no_close_day: 'No valid close date',
  no_close: 'No daily closes for this symbol yet',
  no_benchmark_close: 'No {b} close on this day or the next session',
  no_exit: 'No exit price and no close on the sale day',
}
const SRC_TEXT: Record<ClosesSource, string> = {
  lt_prices: 'IBKR closes',
  daily_scan: 'one year of bars from the worker’s daily scan',
  demo: 'fictional closes',
}
const BENCHMARKS = ['QQQ', 'SPY']
const PERIOD_TITLE: Record<EvaluationPeriod, string> = {
  year: 'Returns by calendar year',
  month: 'Returns by month',
  day: 'Returns by day',
}
/** Rows shown for month and day periods, newest first. */
const PERIOD_ROWS_MAX = 36

/** Tracking tab (spec §3.12): the long-term sleeve against shadow QQQ and SPY purchases of the same amounts on the same
 * days, price only. Closes come from lt_prices, with the daily_scan bars as the fallback. */
export default function TrackingTab({ ctx, calendarOnly = false }: { ctx: LtCtx; calendarOnly?: boolean }) {
  const t = useT()
  const { lots } = useMemo(() => lotsFromTrades(ctx.trades), [ctx.trades])
  const symbols = useMemo(() => [...new Set([...BENCHMARKS, ...lots.map(l => l.s)])].sort(), [lots])
  const since = useMemo(() => {
    const first = lots.reduce<string | null>((a, l) => (!a || l.openDay < a ? l.openDay : a), null)
    return addDays(first ?? addDays(ctx.today, -365), -7)
  }, [lots, ctx.today])
  const [closes, setCloses] = useState<Closes | null>(null)
  const [src, setSrc] = useState<Record<string, ClosesSource>>({})
  const [cutFrom, setCutFrom] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const key = symbols.join(',')

  useEffect(() => {
    let alive = true
    setCloses(null); setError(null); setCutFrom(null)
    loadCloses(key.split(','), since, ctx.today).then(r => { if (alive) { setCloses(r.closes); setSrc(r.src); setCutFrom(r.cutFrom) } })
      .catch(e => { if (alive) { setError((e as Error).message); setCloses({}) } })
    return () => { alive = false }
  }, [key, since, ctx.today])

  const res = useMemo(() => (closes ? trackVsBenchmarks(ctx.trades, closes, { today: ctx.today, benchmarks: BENCHMARKS }) : null), [closes, ctx.trades, ctx.today])
  const last = res?.points[res.points.length - 1] ?? null
  const period: EvaluationPeriod = calendarOnly ? 'year' : ctx.criteria.review.evaluationPeriod
  const periods = useMemo(() => (res ? periodReturns(res.points, period).reverse() : []), [res, period])
  const sources = [...new Set(Object.values(src))]

  if (!lots.length) {
    return (
      <article className="card lt-tab">
        <h2 className="card-title">{t('Tracking')}</h2>
        <div className="empty bare">{t('No long-term lots yet. Mark open or closed positions as long term on the overview page to track them here.')}</div>
      </article>
    )
  }

  return (
    <div className="stack lt-tab">
      {periods.length > 0 && (!calendarOnly || (res?.coveragePct === 100 && res.missing.length === 0 && !cutFrom && last != null && last.day >= addDays(ctx.today, -7))) && (
        <section className="card table-card">
          <div className="card-head"><h2 className="card-title">{t(PERIOD_TITLE[period])}</h2></div>
          <div className="table-scroll">
            <table className="lt-table lt-periods">
              <thead><tr><th>{t('Period')}</th><th className="num">{t('Your sleeve')}</th>{BENCHMARKS.map(b => <th key={b} className="num" dir="ltr">{b}</th>)}<th className="num">{t('Sleeve minus QQQ')}</th></tr></thead>
              <tbody>{periods.slice(0, PERIOD_ROWS_MAX).map(r => (
                <tr key={r.period} className={`lt-row${r.partial ? ' partial' : ''}`}>
                  <td className="lt-cell-head"><span dir="ltr">{r.period}</span>{r.partial && <> </>}{r.partial && <span className="top10-chip lt-tag muted">{t('Part of the period')}</span>}</td>
                  <td className="num" data-label={t('Your sleeve')}><span dir="ltr" className={r.pct >= 0 ? 'positive' : 'negative'}>{signedPct(r.pct / 100, 1)}</span></td>
                  {BENCHMARKS.map(b => <td key={b} className="num" data-label={b}><span dir="ltr">{r.bench[b] == null ? '—' : signedPct(r.bench[b] / 100, 1)}</span></td>)}
                  <td className="num" data-label={t('Sleeve minus QQQ')}><span dir="ltr">{r.bench.QQQ == null ? '—' : signedPct((r.pct - r.bench.QQQ) / 100, 1)}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="reach">
            <p className="hint">{t('The lesson judges a strategy by the year, not by the day or the month.')} <span className="lt-src" dir="ltr">{CRITERIA_SOURCES_V2['review.evaluationPeriod']}</span></p>
            <p className="hint">{t('Time-weighted: money added during a period enters at cost, so it does not count as gain; QQQ and SPY get the same flows (assumption). “Part of the period” marks the first period and the one still running.')}</p>
            {period !== 'year' && periods.length > PERIOD_ROWS_MAX && <p className="hint">{t('The newest {n} periods are shown.', { n: PERIOD_ROWS_MAX })}</p>}
          </div>
        </section>
      )}

      {calendarOnly && (!res || !periods.length || res.coveragePct < 100 || res.missing.length > 0 || cutFrom || !last || last.day < addDays(ctx.today, -7)) && (
        <article className="card">
          <h2 className="card-title">{t('Returns by calendar year')}</h2>
          <p className="subtle">{t(!res ? 'Loading…' : 'Not available')}</p>
        </article>
      )}

      {!calendarOnly && <article className="card">
        <h2 className="card-title">{t('Long-term sleeve vs QQQ and SPY')}</h2>
        <p className="subtle">{t('Every lot also “buys” QQQ and SPY for the same amount on the same day and “sells” them when the lot is sold. Price only: no dividends, fees or taxes.')}</p>
        {!res ? <p className="subtle">{t('Loading…')}</p> : (
          <>
            <div className="lt-tiles">
              <div className="lt-tile"><span>{t('Your sleeve')}</span><b dir="ltr" className={last && last.pct >= 0 ? 'positive' : 'negative'}>{last ? signedPct(last.pct / 100, 1) : '—'}</b></div>
              {BENCHMARKS.map(b => <div key={b} className="lt-tile"><span dir="ltr">{b}</span><b dir="ltr">{last ? signedPct(last.bench[b].pct / 100, 1) : '—'}</b></div>)}
              <div className="lt-tile"><span>{t('Invested in tracked lots')}</span><b dir="ltr">{money(last?.invested ?? null)}</b></div>
              <div className="lt-tile"><span>{t('Coverage')}</span><b dir="ltr">{pct(res.coveragePct / 100, 0)}</b></div>
            </div>
            {res.points.length >= 2 ? (
              <LineChart
                days={res.points.map(p => p.day)}
                fmt={x => signedPct(x / 100, 1)}
                label={t('Return of the sleeve against QQQ and SPY since the first lot')}
                series={[
                  { key: 'sleeve', label: t('Your sleeve'), values: res.points.map(p => p.pct), cls: 'sleeve' },
                  ...BENCHMARKS.map((b, i) => ({ key: b, label: b, values: res.points.map(p => p.bench[b].pct), cls: `bench${i + 1}` })),
                ]}
              />
            ) : <p className="hint">{t('Not enough closes to draw a chart yet.')}</p>}
            {sources.length > 0 && <p className="hint">{t('Closes: {list}.', { list: sources.map(s => t(SRC_TEXT[s])).join(', ') })}</p>}
            {cutFrom && <p className="warning">{t('Too many closes to load at once: IBKR closes are shown from {day}, and lots opened before it are left out.', { day: cutFrom })}</p>}
          </>
        )}
        {error && <p className="risk-note">{error}</p>}
      </article>}

      {!calendarOnly && res && (
        <section className="card table-card">
          <div className="card-head"><div className="card-title">{t('Lots')}</div></div>
          <div className="table-scroll">
            <table className="lt-table">
              <thead><tr><th>{t('Symbol')}</th><th>{t('Opened')}</th><th>{t('Sold')}</th><th className="num">{t('Quantity')}</th><th className="num">{t('Cost')}</th><th className="num">{t('Proceeds')}</th></tr></thead>
              <tbody>{res.lots.map(l => (
                <tr key={l.id} className="lt-row">
                  <td className="lt-cell-head"><button type="button" className="ticker lt-linkbtn" dir="ltr" onClick={() => ctx.openStock(l.s)}>{l.s}</button></td>
                  <td data-label={t('Opened')}><span dir="ltr">{l.openDay}</span></td>
                  <td data-label={t('Sold')}><span dir="ltr">{l.closeDay ?? '—'}</span></td>
                  <td className="num" data-label={t('Quantity')}><span dir="ltr">{qty(l.qty)}</span></td>
                  <td className="num" data-label={t('Cost')}>{money(l.cost)}</td>
                  <td className="num" data-label={t('Proceeds')}>{money(l.proceeds)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {res.missing.length > 0 && (
            <div className="reach">
              <div className="ai-sub">{t('Left out ({n})', { n: res.missing.length })}</div>
              <ul className="lt-list">{res.missing.map(m => (
                <li key={`${m.id}-${m.reason}`}><span className="ticker" dir="ltr">{m.s}</span> <span className="subtle">{t(MISSING_TEXT[m.reason], { b: m.benchmark ?? '' })}{m.day ? <> · <span dir="ltr">{m.day}</span></> : null}</span></li>
              ))}</ul>
            </div>
          )}
          <div className="reach"><p className="hint">{t('Lots come from LONG positions marked long term. A sale uses its exit price, or the close on the sale day when the exit price is missing (an assumption).')}</p></div>
        </section>
      )}
    </div>
  )
}
