import {validSymbol} from '../pulse/draft6'
import { Link, useNavigate } from 'react-router-dom'
import ScrollableTable from '../components/living/ScrollableTable'
import './journal.css'
import { useState } from 'react'
import { useLang } from '../lib/i18n'
import { journalHorizon, journalSetup, journalStats, type JournalHorizon } from '../lib/journalStats'
import { useStore } from '../lib/store'
import type { Trade, TradeStatus } from '../lib/types'
import { rAt, rMultiple, targetR, tradePnl } from '../lib/calc'
import { useTargetR } from '../lib/targetR'
import { px, qty, rMult, shortDate, signedMoney, tone } from '../lib/format'
import { useTradeDialog } from '../components/TradeDialog'
import { downloadTradesCsv } from './Settings'

const FILTERS: ('ALL' | TradeStatus)[] = ['ALL', 'CLOSED', 'OPEN', 'PLANNED', 'CANCELLED']

export default function Journal({initialTicker}:{initialTicker?:string}={}) {
  const nav=useNavigate()
  const [focus,focusOn]=useState(()=>validSymbol(initialTicker)?initialTicker:'')
  const { trades, deleteTrade, hasData } = useStore()
  const { lang, t: tr } = useLang()
  const label = (en: string, he: string) => lang === 'he' ? he : en
  const [horizon, setHorizon] = useState<JournalHorizon>('SHORT_TERM')
  const [strategy, setStrategy] = useState<string | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('ALL')
  const [symbol, setSymbol] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [dialog, openDialog] = useTradeDialog()
  const [target, setTarget] = useTargetR()

  const long = horizon === 'LONG_TERM'
  const showR = !long
  const short = horizon === 'SHORT_TERM'
  const unclassified = trades.some(t => journalHorizon(t) === 'UNCLASSIFIED')
  const current = trades.filter(t => journalHorizon(t) === horizon&&(!focus||t.symbol===focus))
  const strategies = new Map(current.map(t => [journalSetup(t), t.setup?.trim() || label('Uncategorized', 'ללא אסטרטגיה')]))
  const query = q.trim().toLowerCase()
  const searched = current.filter(t => !query || t.symbol.toLowerCase().includes(query) || journalSetup(t).includes(query) || (t.setup ? tr(t.setup) : '').toLowerCase().includes(query))
  const strategyStats = [...strategies].map(([key, name]) => ({ key, name, ...journalStats(searched.filter(t => journalSetup(t) === key)) })).filter(g => g.closed > 0).sort((a, b) => b.closed - a.closed)
  const matching = searched.filter(t => !short || strategy === null || journalSetup(t) === strategy)
  const stats = journalStats(matching)
  const longSymbols = [...new Set(matching.map(t => t.symbol))].sort()
  const visibleSymbol = long && symbol && longSymbols.includes(symbol) ? symbol : null
  const entries = visibleSymbol ? matching.filter(t => t.symbol === visibleSymbol && (t.status === 'OPEN' || t.status === 'CLOSED')).sort((a,b) => (b.opened_at ?? b.created_at).localeCompare(a.opened_at ?? a.created_at)) : []

  const rows = matching
    .filter(t => (!visibleSymbol || t.symbol === visibleSymbol) && (filter === 'ALL' || t.status === filter))
    .sort((a, b) => (b.closed_at ?? b.opened_at ?? b.created_at).localeCompare(a.closed_at ?? a.opened_at ?? a.created_at))

  async function remove(t: Trade) {
    if (!confirm(tr('Permanently delete this {s} trade? This cannot be undone.', { s: t.symbol }))) return
    await deleteTrade(t.id).catch(() => {})
  }

  const count = (f: (typeof FILTERS)[number]) => matching.filter(t => (!visibleSymbol || t.symbol === visibleSymbol) && (f === 'ALL' || t.status === f)).length
  const metric = (name: string, value: string | number, className = '') => (
    <div className="card journal-metric"><span>{name}</span><bdi className={className}>{value}</bdi></div>
  )
  const strategyName = strategy === null ? null : tr(strategies.get(strategy) ?? strategy)

  return (
    <section className="journal-workspace" aria-label={tr('Trade Journal')}>
      {focus&&<div className="journalFocus6" dir="rtl">
        <strong>יומן · <bdi>{focus}</bdi></strong>
        <button onClick={()=>{focusOn('');setSymbol(null);setStrategy(null);setQ('');setFilter('ALL');nav('/journal',{replace:true,state:null})}}>כל המניות</button>
        <button onClick={()=>nav('/plan?desk='+encodeURIComponent(focus))}>חזרה לתכנון ←</button>
      </div>}
      <div className="card journal-controls toolbar">
        <div className="tabs" role="group" aria-label={label('Investment horizon', 'טווח השקעה')}>
          {(['SHORT_TERM', 'LONG_TERM', ...(unclassified ? ['UNCLASSIFIED'] : [])] as JournalHorizon[]).map(h => (
            <button key={h} type="button" aria-pressed={horizon === h} className={horizon === h ? 'active' : ''} onClick={() => { setHorizon(h); setStrategy(null); setSymbol(null); setFilter('ALL'); setQ('') }}>
              {h === 'SHORT_TERM' ? label('Short term', 'טווח קצר') : h === 'LONG_TERM' ? label('Long term', 'טווח ארוך') : label('Not classified', 'לא מסווג')}
            </button>
          ))}
        </div>
        {short && <label className="target-select">{label('Strategy', 'אסטרטגיה')}
          <select value={strategy === null ? 'all' : `setup:${strategy}`} onChange={e => { setStrategy(e.target.value === 'all' ? null : e.target.value.slice(6)); setFilter('ALL') }}>
            <option value="all">{label('All strategies', 'כל האסטרטגיות')}</option>
            {[...strategies].sort((a, b) => a[1].localeCompare(b[1], lang)).map(([key, name]) => <option key={key} value={`setup:${key}`}>{tr(name)}</option>)}
          </select>
        </label>}
      </div>
      {hasData && short && <>
        <div className="journal-metrics" aria-label={label('Closed trades statistics', 'נתוני עסקאות סגורות')}>
          {metric(label('Average realized R', 'ממוצע R בפועל'), rMult(stats.average), tone(stats.average ?? 0))}
          {metric(label('Win rate', 'אחוז הצלחה'), stats.winRate != null ? `${Math.round(stats.winRate * 100)}%` : '—')}
          {metric(label('Closed trades', 'עסקאות סגורות'), stats.closed)}
          {metric(label('R coverage', 'כיסוי חישוב R'), `${stats.realizedCount} / ${stats.closed}`)}
        </div>
        <p className="journal-note">{label('Win rate uses net P&L and excludes break-even trades. R uses the saved stop and recorded fees.', 'אחוז ההצלחה מחושב לפי רווח והפסד נטו, בלי עסקאות באיזון. R מחושב לפי הסטופ והעמלות השמורים.')}</p>
        <div className="journal-grid">
          <section className="card journal-panel">
            <h2>{label('Results by strategy', 'תוצאות לפי אסטרטגיה')}</h2>
            <p>{label('Select a strategy to filter the metrics and trade list.', 'בחירת אסטרטגיה מסננת את המדדים ואת רשימת העסקאות.')}</p>
            {strategyStats.length ? <ScrollableTable label={label('Results by strategy', 'תוצאות לפי אסטרטגיה')}>
              <table className="journal-summary-table"><thead><tr><th>{label('Strategy', 'אסטרטגיה')}</th><th>{tr('CLOSED')}</th><th>{label('Wins / wins and losses', 'רווחיות מתוך רווח והפסד')}</th><th>{label('Average R', 'ממוצע R')}</th></tr></thead><tbody>
                {strategyStats.map(g => <tr key={g.key}><td><button type="button" className="btn sm secondary" aria-pressed={strategy === g.key} onClick={() => { setStrategy(strategy === g.key ? null : g.key); setFilter('ALL') }}>{tr(g.name)}</button></td><td>{g.closed}</td><td><bdi>{g.decided ? `${g.profitable}/${g.decided}` : '—'}</bdi></td><td className={tone(g.average ?? 0)}><bdi>{rMult(g.average)}</bdi></td></tr>)}
              </tbody></table></ScrollableTable> : <p>{label('No closed trades to compare.', 'אין עסקאות סגורות להשוואה.')}</p>}
          </section>
          <section className="card journal-panel">
            <h2 dir="auto">{label('2R vs 3R · recorded reach', 'השוואת הגעה ל־2R ול־3R')}</h2>
            <p>{strategyName ? <bdi>{strategyName}</bdi> : label('All strategies', 'כל האסטרטגיות')}</p>
            {stats.reachCount ? [[2, stats.reach2], [3, stats.reach3]].map(([level, value]) => <div className="journal-reach" key={level}>
              <div><bdi>{level}R</bdi><bdi>{value} / {stats.reachCount}</bdi></div>
              <progress aria-label={label(`Recorded reach at ${level}R`, `הגעה מתועדת ליעד ${level}R`)} value={value} max={stats.reachCount} />
            </div>) : <p>{label('No recorded best prices in this selection.', 'אין מחירי שיא מתועדים בסינון הזה.')}</p>}
            <p className="journal-caution">{label('Reaching a level is not a fill. The order of stop and target is unknown; this is not a backtest.', 'הגעה לרמה אינה ביצוע. לא ידוע מה קרה קודם, סטופ או יעד; זו לא בדיקת עבר.')}</p>
          </section>
        </div>
      </>}
      {hasData && long && <>
        <div className="journal-metrics journal-long-metrics">
          {metric(label('Symbols in journal', 'סימולים ביומן'), longSymbols.length)}
          {metric(label('Open journal records', 'רישומים פתוחים'), matching.filter(t => t.status === 'OPEN').length)}
          {metric(label('Closed journal records', 'רישומים סגורים'), matching.filter(t => t.status === 'CLOSED').length)}
        </div>
        {focus&&<div className="journalFocus6" dir="rtl">
        <strong>יומן · <bdi>{focus}</bdi></strong>
        <button onClick={()=>{focusOn('');setSymbol(null);setStrategy(null);setQ('');setFilter('ALL');nav('/journal',{replace:true,state:null})}}>כל המניות</button>
        <button onClick={()=>nav('/plan?desk='+encodeURIComponent(focus))}>חזרה לתכנון ←</button>
      </div>}
      <div className="card journal-controls toolbar">
          <label className="target-select">{label('Investment detail', 'פירוט השקעה')}
            <select value={visibleSymbol ?? ''} onChange={e => { setSymbol(e.target.value || null); setFilter('ALL') }}>
              <option value="">{label('All symbols', 'כל הסימולים')}</option>
              {longSymbols.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <span className="journal-note">{label('Journal records, not broker positions.', 'רישומי יומן, לא אישור ביצוע מהברוקר.')}</span>
        </div>
        {visibleSymbol && <div className="journal-grid">
          <section className="card journal-panel">
            <h2>{label('Recorded entries', 'כניסות שנרשמו ביומן')} · <bdi>{visibleSymbol}</bdi></h2>
            {entries.length ? <ScrollableTable label={label('Recorded entries', 'כניסות שנרשמו ביומן')}><table className="journal-summary-table"><thead><tr><th>{tr('Date')}</th><th>{tr('Entry')}</th><th>{tr('Qty')}</th></tr></thead><tbody>
              {entries.map(t => <tr key={t.id}><td><bdi>{t.opened_at ? shortDate(t.opened_at) : '—'}</bdi></td><td><bdi>{px(t.entry_price)}</bdi></td><td><bdi>{qty(t.quantity)}</bdi></td></tr>)}
            </tbody></table></ScrollableTable> : <p>{label('No recorded entries for this symbol.', 'אין כניסות רשומות לסימול הזה.')}</p>}
          </section>
          <section className="card journal-panel">
            <h2>{label('Thesis and follow-up', 'תזה ומעקב')}</h2>
            <p>{label('The journal does not link or update theses automatically. Open the existing research screen to review your thesis.', 'היומן לא מקשר או מעדכן תזות אוטומטית. אפשר לפתוח את מסך המחקר הקיים כדי לבדוק את התזה שלך.')}</p>
            <dl className="journal-thesis"><dt>{label('Original reasoning', 'סיבת הכניסה')}</dt><dd>—</dd><dt>{label('What would change your mind?', 'מה ישנה את דעתי?')}</dt><dd>—</dd><dt>{label('Earnings follow-up', 'עדכון אחרי דוח')}</dt><dd>—</dd></dl>
            <Link className="btn sm secondary" to={`/research?s=${encodeURIComponent(visibleSymbol)}`}>{label('Open company research', 'פתיחת מחקר חברה')}</Link>
          </section>
        </div>}
      </>}
      <div className="card table-card journal-trades">
      <div className="journal-trades-title"><h2>{label('Journal entries', 'רישומי היומן')}{(strategyName || visibleSymbol) && <> · <bdi>{strategyName || visibleSymbol}</bdi></>}</h2></div>
      <div className="toolbar">
        <div className="tabs" role="group" aria-label={tr('Status')}>
          {FILTERS.map(f => (
            <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {f === 'ALL' ? tr('All') : tr(f)} · {count(f)}
            </button>
          ))}
        </div>
        <div className="btn-row">
          <input className="search" type="search" aria-label={tr('Search symbol or setup')} placeholder={tr('Search symbol or setup')} value={q} onChange={e => setQ(e.target.value)} />
          {showR && <label className="target-select" title={label('Illustrative only; not a backtest', 'להמחשה בלבד, לא בדיקת עבר')}>{tr('Target')}
            <select value={target} onChange={e => setTarget(Number(e.target.value))}>{[1, 1.5, 2, 2.5, 3, 4].map(x => <option key={x} value={x}>{x}R</option>)}</select>
          </label>}
          <button className="btn secondary" onClick={() => downloadTradesCsv(trades)}>{tr('Export CSV')}</button>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="empty">{tr('No trades match.')}</div>
      ) : (
        <ScrollableTable label={tr('Trade Journal')}>
          <table>
            <thead><tr>
              <th>{tr('Date')}</th><th>{tr('Instrument')}</th><th>{tr('Dir')}</th><th>{tr('Setup')}</th><th className="num">{tr('Entry')}</th><th className="num">{tr('Exit')}</th>
              <th className="num">{tr('Qty')}</th><th className="num">{tr('P&L')}</th>{showR && <><th className="num">R</th><th className="num" title={tr('How far the trade went in your favor')}>Max R</th><th className="num" title={tr('Where it stood at the end of the day')}>EOD R</th><th className="num" title={tr('Target R: the target if the best price reached it, otherwise the end-of-day result')}>{label('Illustrative target','יעד להמחשה')} ({target})</th></>}<th>{tr('Status')}</th><th>{tr('Notes')}</th><th className="num">{tr('Actions')}</th>
            </tr></thead>
            <tbody>
              {rows.map(t => {
                const p = tradePnl(t)
                return (
                  <tr key={t.id}>
                    <td>{shortDate(t.closed_at ?? t.opened_at ?? t.created_at)}</td>
                    <td><span className="ticker">{t.symbol}</span>{t.company && <span className="company">{t.company}</span>}</td>
                    <td>{tr(t.direction)}</td>
                    <td>{t.setup ? tr(t.setup) : '—'}</td>
                    <td className="num">{px(t.entry_price)}</td>
                    <td className="num">{px(t.exit_price)}</td>
                    <td className="num">{qty(t.quantity)}</td>
                    <td className={`num ${p == null ? 'warn' : tone(p)}`}>{p == null ? tr('Missing exit price') : t.status === 'CLOSED' ? signedMoney(p) : '—'}</td>
                    {showR && <><td className={`num ${tone(p ?? 0)}`}><bdi>{rMult(rMultiple(t))}</bdi></td>
                    <td className="num"><bdi>{rMult(rAt(t, t.best_price))}</bdi></td>
                    <td className="num"><bdi>{rMult(rAt(t, t.eod_price))}</bdi></td>
                    {(() => { const x = targetR(t, target); return <td className={`num ${tone(x ?? 0)}`}>{rMult(x)}</td> })()}</>}
                    <td><span className={`pill ${t.status}`}>{tr(t.status)}</span></td>
                    <td title={t.notes ?? ''} style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.notes ?? '—'}</td>
                    <td>
                      <div className="row-actions">
                        {t.status === 'OPEN' && <button className="btn sm" onClick={() => openDialog(t, 'close')}>{tr('Close')}</button>}
                        <button className="btn sm secondary" onClick={() => openDialog(t, 'edit')}>{tr('Edit')}</button>
                        <button className="btn sm danger" onClick={() => remove(t)} aria-label={tr('Delete {s} trade', { s: t.symbol })}>{tr('Delete')}</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ScrollableTable>
      )}
      </div>
      {dialog}
    </section>
  )
}
