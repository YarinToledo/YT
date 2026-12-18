import { useEffect, useMemo, useState } from 'react'
import { useLang } from '../../lib/i18n'
import { signedMoney, signedPct } from '../../lib/format'
import { addDays, loadCloses, type PriceInfo } from '../../lib/ltApi'
import type { PlanRow } from '../../lib/allocation'
import { actualStockReturns, dateMonthsBefore, relativeReturn, sectorBenchmark } from '../../lib/planPerformance'
import { isDemo, supabase } from '../../lib/data'
import type { Closes } from '../../lib/ltTrack'
import type { LtCtx } from '../../pages/LongTerm'
import ScrollableTable from '../living/ScrollableTable'
import TrackingTab from './TrackingTab'

export default function PlanPerformance({ ctx, rows, prices }: { ctx: LtCtx; rows: PlanRow[]; prices: Record<string, PriceInfo> }) {
  const { lang, t } = useLang()
  const l = (he: string, en: string) => lang === 'he' ? he : en
  const plan = rows.filter(x => x.kind === 'stock' && x.sector)
  const active = ctx.trades.filter(x => x.direction === 'LONG' && x.status === 'OPEN' && x.investment_horizon === 'LONG_TERM').map(x => x.symbol)
  const key = [...new Set([...active, ...plan.flatMap(r => [r.symbol, sectorBenchmark(r.sector)].filter((x): x is string => !!x))])].sort().join(',')
  const year = dateMonthsBefore(ctx.today, 12), half = dateMonthsBefore(ctx.today, 6)
  const [history, setHistory] = useState<{ key: string; today: string; closes: Closes } | null>(null)
  useEffect(() => {
    let active = true
    const symbols = key.split(',').filter(Boolean)
    if (!symbols.length) return
    ;(async () => {
      const closes = (await loadCloses(symbols, addDays(year, -8), ctx.today)).closes
      if (supabase && !isDemo) {
        const near = (d: string, s: string) => Object.keys(closes[s] ?? {}).some(x => x <= d && x >= addDays(d, -7))
        const missing = symbols.filter(s => [year, half, ctx.today].some(d => !near(d, s)))
        for (let i = 0; active && i < missing.length; i += 8) {
          const result = await supabase.functions.invoke<{ closes: Closes }>('market-data', { body: { planHistory: missing.slice(i, i + 8) } }).catch(() => null)
          for (const [symbol, series] of Object.entries(result?.data?.closes ?? {})) {
            // Use one price series from the same source for all endpoints.
            if (missing.includes(symbol) && Object.keys(series).length) closes[symbol] = series
          }
        }
      }
      if (active) setHistory({ key, today: ctx.today, closes })
    })().catch(() => { if (active) setHistory({ key, today: ctx.today, closes: {} }) })
    return () => { active = false }
  }, [key, year, half, ctx.today])
  const updated = history?.key === key && history?.today === ctx.today ? history : null
  const returns = useMemo(() => {
    const from = addDays(ctx.today, -7)
    const recent: Record<string, { day: string; price: number }> = {}
    for (const [symbol, series] of Object.entries(updated?.closes ?? {})) {
      const day = Object.keys(series).filter(d => d >= from && d <= ctx.today).sort().pop()
      if (day) recent[symbol] = { day, price: series[day] }
    }
    for (const [symbol, quote] of Object.entries(prices)) {
      if (quote.day && quote.day >= from && quote.day <= ctx.today && (!recent[symbol] || quote.day >= recent[symbol].day)) {
        recent[symbol] = { day: quote.day, price: quote.price }
      }
    }
    return actualStockReturns(ctx.trades, Object.fromEntries(Object.entries(recent).map(([symbol, q]) => [symbol, q.price])))
  }, [ctx.trades, prices, ctx.today, updated])
  const compare = (s: string, b: string | null, d: string) => {
    const r = b && updated ? relativeReturn(updated.closes, s, b, d, ctx.today) : null
    return r ? <bdi title={`${r.from} → ${r.to}`}>{signedPct(r.stock)} / {signedPct(r.benchmark)}</bdi> : l('חסר נתון', 'Data unavailable')
  }
  const title = l('תשואת ההשקעות בפועל', 'Actual investment returns')
  const sectorTitle = l('מניות בתוכנית מול הסקטור', 'Planned stocks vs. sector')
  return <>
    <section className="card table-card">
      <h3 className="card-title">{title}</h3>
      <p className="subtle">{l('עסקאות ארוכות פתוחות וסגורות לפי סגירה יומית אחרונה או מחיר מכירה בפועל, אחרי עמלות שנרשמו וללא דיבידנדים או מס. הסה״כ משוקלל לפי עלות העסקאות; הוא לא תשואה שנתית או תשואת המזומן.', 'Open and closed long-term trades using a recent close or actual exit, net of recorded fees, excluding dividends and taxes. The total is cost-weighted, not an annual or cash return.')}</p>
      <ScrollableTable label={title}><table className="lt-table">
        <thead><tr><th>{t('Symbol')}</th><th>{l('רווח / הפסד', 'Profit / loss')}</th><th>{l('תשואה', 'Return')}</th></tr></thead>
        <tbody>{returns.rows.map(x => <tr key={x.symbol}><th scope="row"><bdi>{x.symbol}</bdi></th><td><bdi>{x.missing ? '—' : signedMoney(x.pnl)}</bdi></td><td><bdi>{x.return == null ? '—' : signedPct(x.return)}</bdi></td></tr>)}</tbody>
        <tfoot><tr><th scope="row">{l('סה״כ', 'Total')}</th><td><bdi>{returns.total == null ? '—' : signedMoney(returns.pnl)}</bdi></td><td><bdi>{returns.total == null ? '—' : signedPct(returns.total)}</bdi></td></tr></tfoot>
      </table></ScrollableTable>
      {returns.missing > 0 && <p className="hint">{l('הסה״כ יוצג כשיהיה מחיר תקף לכל העסקאות.', 'The total requires a valid price for every trade.')}</p>}
    </section>
    <section className="card table-card">
      <h3 className="card-title">{sectorTitle}</h3>
      <p className="subtle">{l('תשואת מחיר: מניה / קרן שמייצגת את הסקטור, באותם ימי מסחר. ללא דיבידנדים.', 'Price returns: stock / sector ETF on matched trading days, excluding dividends.')}</p>
      {!plan.length ? <p className="subtle">{l('אין מניות מסווגות להשוואה.', 'No classified stocks to compare.')}</p> : !updated ? <p role="status">{t('Loading…')}</p> :
        <ScrollableTable label={sectorTitle}><table className="lt-table">
          <thead><tr><th>{t('Symbol')}</th><th>{t('Sector')}</th><th>{l('6 חודשים', '6 months')}</th><th>{l('12 חודשים', '12 months')}</th></tr></thead>
          <tbody>{plan.map(r => { const b = sectorBenchmark(r.sector); return <tr key={r.symbol}><th scope="row"><bdi>{r.symbol}</bdi></th><td>{r.sector} {b && <bdi>({b})</bdi>}</td><td>{compare(r.symbol, b, half)}</td><td>{compare(r.symbol, b, year)}</td></tr> })}</tbody>
        </table></ScrollableTable>}
    </section>
    <TrackingTab ctx={ctx} calendarOnly />
  </>
}
