import { useMemo } from 'react'
import Top10Card from '../Top10Card'
import { useLang, useT } from '../../lib/i18n'
import { usePref } from '../../lib/prefs'
import { isTop10List, type Top10List } from '../../lib/top10'
import { top10Pe, top10Review } from '../../lib/ltPlan'
import { longTermHoldings } from '../../lib/allocation'
import { CRITERIA_SOURCES_V2 } from '../../lib/ltCriteria'
import { heldSymbols, inputsFor, metricsFor, valueFor } from '../../lib/ltApi'
import { companyKey } from '../../lib/shareClass'
import { money, num2, signedPct } from '../../lib/format'
import { SCREEN_CLS, SCREEN_TEXT } from './StockTab'
import type { LtCtx } from '../../pages/LongTerm'

const isTop10OrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)

/** Top 10 tab (spec §3.9, §5): the review date on the first session of the year (top10@04:06–04:37) in New York and
 * Israel time, the screen status of each name (top10@13:00–13:13), and the existing Top 10 card for entering the list. */
export default function Top10Tab({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const { lang } = useLang()
  const [list] = usePref<Top10List | null>('top10', null, isTop10OrNull)
  const review = useMemo(() => top10Review(list?.asOf ?? null, ctx.today), [list, ctx.today])
  const held = useMemo(() => new Set(heldSymbols(ctx.trades).map(companyKey)), [ctx.trades])
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-US', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  const when = { d: day(review.reviewDay), et: review.openEt, il: review.openIsrael }
  const topTen = ctx.criteria.review.topTen
  const maxPe = topTen.maxPe
  // Re-equalise drift (invest-workshop-2@0:54:20–0:54:54): each held Top 10 name's share of the held Top 10 value
  // against an equal share. Values at the stored close, else the snapshot price, else entry cost.
  const drift = useMemo(() => {
    if (!list || topTen.reequalize === 'never') return null
    const px: Record<string, number | null> = {}
    for (const x of ctx.trades) px[x.symbol] = metricsFor(ctx.data.metrics, x.symbol)?.price ?? ctx.facts[x.symbol]?.price ?? null
    const hold = longTermHoldings(ctx.trades, px)
    const rows = list.symbols.map(s => ({ s, value: hold.get(companyKey(s))?.value ?? 0 })).filter(r => r.value > 0)
    const total = rows.reduce((a, r) => a + r.value, 0)
    if (rows.length < 2 || total <= 0) return null
    const equal = 100 / rows.length
    return { equal, rows: rows.map(r => ({ ...r, pct: r.value / total * 100, drift: r.value / total * 100 - equal })) }
  }, [list, topTen.reequalize, ctx.trades, ctx.data.metrics, ctx.facts])

  return (
    <div className="stack lt-tab">
      <article className={`card lt-review${review.due ? ' due' : review.soon ? ' soon' : ''}`}>
        <h2 className="card-title">{t('Annual review')}</h2>
        <p className={review.due ? 'warning' : review.soon ? 'warning' : 'subtle'}>
          {review.due ? t('The annual review is due: it was set for {d} at {et} New York ({il} Israel time).', when)
            : t('Next annual review: {d} at {et} New York ({il} Israel time), the first session of the year.', when)}
        </p>
        {!review.covered && <p className="hint">{t('That year is outside the built-in market calendar, so the date counts weekdays only. Check it on nyse.com.')}</p>}
        {list && list.symbols.length > 0 && (
          <ul className="lt-list lt-top10-status">{list.symbols.map(s => {
            const row = ctx.screen?.find(r => companyKey(r.s) === companyKey(s))
            const m = metricsFor(ctx.data.metrics, s), inp = inputsFor(ctx.inputs, s)?.data
            const v = inp ? valueFor({ price: m?.price ?? ctx.facts[s]?.price, metrics: m, facts: ctx.facts[s], inputs: inp, criteria: ctx.criteria }) : null
            const pe = maxPe == null ? null : top10Pe(m, inp?.ttmEpsAdj) ?? null
            return (
              <li key={s}>
                <button type="button" className="ticker lt-linkbtn" dir="ltr" onClick={() => ctx.openStock(s)}>{s}</button>
                {held.has(companyKey(s)) && <span className="top10-chip ok">{t('Held')}</span>}
                {row ? <span className={`top10-chip ${SCREEN_CLS[row.status]}`}>{t(SCREEN_TEXT[row.status])}</span> : <span className="top10-chip muted">{t('Not screened yet')}</span>}
                {v?.ok && <span className={`top10-chip ${v.value.pass ? 'ok' : 'warn'}`}>{t('Margin {m}', { m: signedPct(v.value.marginPct.mid / 100, 1) })}</span>}
                {maxPe != null && (pe == null ? <span className="top10-chip muted">{t('P/E unknown')}</span>
                  : <span className={`top10-chip ${pe > maxPe ? 'warn' : 'ok'}`}>{pe > maxPe ? t('P/E {p}: above ~{x}', { p: num2(pe, 1), x: maxPe }) : t('P/E {p}: under ~{x}', { p: num2(pe, 1), x: maxPe })}</span>)}
              </li>
            )
          })}</ul>
        )}
        <p className="hint">{t('The lesson keeps a Top 10 name that fails the valuation, with a warning (top10@05:30–05:57); the Plan tab marks it.')}</p>
        {maxPe != null && <p className="hint">{t('The workshop prefers Top 10 names with a P/E roughly under {x} and checks each name rather than taking all ten. P/E basis: adjusted TTM EPS when typed, else GAAP TTM (assumption).', { x: maxPe })} <span className="lt-src" dir="ltr">{CRITERIA_SOURCES_V2['review.topTen.maxPe']}</span></p>}
      </article>

      {drift && (
        <article className="card">
          <h3 className="card-title">{t('Drift from equal weights')}</h3>
          <div className="table-scroll">
            <table className="lt-tri">
              <thead><tr><th>{t('Symbol')}</th><th className="num">{t('Value')}</th><th className="num">{t('Share of the held Top 10')}</th><th className="num">{t('Drift from {x}%', { x: num2(drift.equal, 1) })}</th></tr></thead>
              <tbody>{drift.rows.map(r => (
                <tr key={r.s}><th scope="row" dir="ltr">{r.s}</th><td className="num">{money(r.value)}</td><td className="num" dir="ltr">{num2(r.pct, 1)}%</td><td className="num" dir="ltr">{r.drift >= 0 ? '+' : '−'}{num2(Math.abs(r.drift), 1)}</td></tr>
              ))}</tbody>
            </table>
          </div>
          <p className="hint">{topTen.reequalize === 'optional'
            ? t('Re-equalising to equal weights at the yearly review is optional in the workshop; the drift is shown only, with no required trade.')
            : t('The active rule set re-equalises to equal weights at the yearly review; the drift is shown only.')} <span className="lt-src" dir="ltr">{CRITERIA_SOURCES_V2['review.topTen.reequalize']}</span></p>
          <p className="hint">{t('Values at the latest stored close, else entry cost. Only held Top 10 names count.')}</p>
        </article>
      )}

      <article className="card">
        <h3 className="card-title">{t('Suggestion from the QQQ filing')}</h3>
        <p className="subtle">{t('A suggested list from the SEC N-PORT filing of QQQ, with what stays, leaves and enters, comes with the data build. Until then, copy the ten largest holdings into the card below.')}</p>
      </article>

      <Top10Card />
    </div>
  )
}
