import { useMemo, useState } from 'react'
import Top10Card from '../Top10Card'
import { useLang, useT } from '../../lib/i18n'
import { useMonthlyTop10 } from '../../lib/useMonthlyTop10'
import { top10Pe, top10Review } from '../../lib/ltPlan'
import { longTermHoldings } from '../../lib/allocation'
import { CRITERIA_SOURCES_V2 } from '../../lib/ltCriteria'
import { heldSymbols, inputsFor, metricsFor, valueFor } from '../../lib/ltApi'
import { companyKey } from '../../lib/shareClass'
import { money, num2, signedPct } from '../../lib/format'
import { SCREEN_CLS, SCREEN_TEXT } from './StockTab'
import type { LtCtx } from '../../pages/LongTerm'

/** Top 10 tab (spec §3.9, §5): the review date on the first session of the year (top10@04:06–04:37) in New York and
 * Israel time, the screen status of each name (top10@13:00–13:13), and the existing Top 10 card for entering the list. */
export default function Top10Tab({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const { lang } = useLang()
  const { list } = useMonthlyTop10()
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
      {list && <HybridPreview ctx={ctx} symbols={list.symbols} asOf={list.asOf} he={lang==='he'} />}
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

      <Top10Card />
    </div>
  )
}

/** Read-only valuation of the selected Top 10 + Winner sleeve. No cash, trades or saved plan changes. */
function HybridPreview({ctx, symbols, asOf, he}: {ctx: LtCtx; symbols: readonly string[]; asOf: string; he: boolean}) {
  const tr = (h:string,e:string) => he ? h : e
  const [ticker,setTicker] = useState(ctx.today.slice(0,4)==='2026' ? 'SNDK' : '')
  const [pct,setPct] = useState(25)
  const [extra,setExtra] = useState('')
  const winner = companyKey(ticker.trim().toUpperCase())
  const all = [...new Set(symbols.map(companyKey))]
  const rest = all.filter(s => s!==winner)
  const amounts = new Map<string,number>()
  const missing = new Set<string>()
  for(const x of ctx.trades){
    if(x.investment_horizon!=='LONG_TERM'||x.status!=='OPEN'||x.direction!=='LONG') continue
    const k=companyKey(x.symbol)
    if(!all.includes(k)&&k!==winner) continue
    const price=metricsFor(ctx.data.metrics,x.symbol)?.price ?? ctx.facts[x.symbol]?.price
    if(!price || price<=0 || !Number.isFinite(price)){missing.add(k);continue}
    amounts.set(k,(amounts.get(k)??0)+price*x.quantity)
  }
  const total=[...amounts.values()].reduce((a,b)=>a+b,0)
  const base=total+Number(extra)
  const usd=(x:number)=>x.toLocaleString('en-US',{style:'currency',currency:'USD'})
  const keys=[winner,...rest]
  const valid=/^[A-Z][A-Z0-9.-]{0,10}$/.test(winner)&&Number(extra)>=0&&Number.isFinite(base)
  return <article className="card" dir={he?'rtl':'ltr'}>
    <h2 className="card-title">TTT Hybrid · {100-pct}/{pct}</h2>
    <p className="subtle">{tr('סימולציה בלבד · רשימת TTT מתאריך','Preview only · TTT list dated')} <bdi>{asOf}</bdi> · {tr('נתוני מחיר שמורים, ללא מזומן או קרנות','Saved prices, excluding cash and funds')}</p>
    <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
      <label>Winner <input dir="ltr" style={{width:90}} value={ticker} placeholder="Ticker" maxLength={11} onChange={e=>setTicker(e.target.value.toUpperCase())}/></label>
      <label>{tr('משקל','Weight')} <select value={pct} onChange={e=>setPct(Number(e.target.value))}>{[10,15,20,25,30].map(n=><option key={n} value={n}>{n}%</option>)}</select></label>
      <label>{tr('תוספת מדומה בדולר','Simulated extra USD')} <input style={{width:95}} type="number" min="0" step="0.01" placeholder="0" value={extra} onChange={e=>setExtra(e.target.value)}/></label>
    </div>
    <p className="subtle">{tr('בחירה ידנית לשנה, בדיקת משקל חודשית. SNDK היא דוגמת 2026 בלבד. הרשימה עשויה להתעדכן. אין ביצוע או שמירה.','Manual annual selection, monthly weight review. SNDK is a 2026 example only. List may refresh. No trades or saves.')}</p>
    {all.length!==10 ? <p>{tr('דרושות עשר חברות ייחודיות','Ten distinct companies required')}</p> :
    !valid ? <p>{tr('יש לבחור סימול תקין ותוספת לא שלילית','Enter a ticker and nonnegative amount')}</p> :
    missing.size ? <p>{tr('חסרים מחירים','Missing prices')} {[...missing].join(', ')}</p> :
    <div aria-live="polite">
      <strong>{tr('שווי נוכחי של המניות ברשימה ובחירת ה־Winner','Current value of list and Winner holdings')} <bdi>{usd(total)}</bdi></strong>
      <p>{tr('יעד משוער','Model total')} <bdi>{usd(base)}</bdi> · {rest.length} × {( (100-pct)/rest.length).toFixed(2)}% + {pct}%</p>
      <div style={{overflowX:'auto'}}><table style={{width:'100%',textAlign:'start',fontVariantNumeric:'tabular-nums'}}>
      <thead><tr>{(he?['סימול','כעת','יעד','פער']:['Ticker','Now','Target','Gap']).map(h=><th style={{textAlign:'start'}} key={h}>{h}</th>)}</tr></thead>
      <tbody>{keys.map((k,i)=>{
        const now=amounts.get(k)??0, goal=base*(i===0?pct:(100-pct)/rest.length)/100
        return <tr key={k}><th style={{textAlign:'start'}}>{k}</th>{[now,goal,goal-now].map((n,j)=><td key={j}><bdi>{usd(n)}</bdi></td>)}</tr>
      })}</tbody></table></div>
      <p className="subtle">{tr('הפער הוא יעד פחות שווי נוכחי. חפיפה נספרת פעם אחת. יתר התיק מחוץ לחישוב. ללא מס ועמלות.','Gap is target less current value. Overlap counts once. Other positions, fees and taxes excluded.')}</p>
    </div>}
  </article>
}
