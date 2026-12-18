import { useMemo, useState } from 'react'
import Term from './Term'
import { useStore } from '../lib/store'
import { useLang, useT } from '../lib/i18n'
import { compareTop10, parseTop10 } from '../lib/top10'
import { useMonthlyTop10 } from '../lib/useMonthlyTop10'

const today = () => new Date().toLocaleDateString('en-CA')

/** Annual "Top 10" review from the index lesson. Shows the state of the long-term portfolio against a list the user enters. */
/** No server answer reads as "no data"; an answer with no verified month keeps its own text. */
export function top10EmptyText(loading: boolean, failed: boolean) {
  return loading ? 'Loading…' : failed ? 'No data' : 'No verified monthly snapshot yet. A saved manual list can be used as a fallback.'
}

export default function Top10Card() {
  const t = useT()
  const { lang } = useLang()
  const { trades } = useStore()
  const { list, monthly, manual, setManual: setList, loading, failed, monthCurrent, staleSince } = useMonthlyTop10()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [asOf, setAsOf] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const c = useMemo(() => (list ? compareTop10(list.symbols, trades) : null), [list, trades])
  const dateLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })

  function edit() { setText(list?.symbols.join(', ') ?? ''); setAsOf(today()); setError(null); setEditing(true) }
  function save() {
    const p = parseTop10(text)
    if (p.error) { setError(t(p.error, p.vars)); return }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || asOf > today()) { setError(t('Choose the date the list was taken (not in the future).')); return }
    const v = { symbols: p.symbols, asOf }
    setList(v); setEditing(false)
  }
  function clear() { setList(null); setEditing(false) }

  const chips = (xs: string[], cls: string) => xs.length ? <div className="top10-chips">{xs.map(s => <span key={s} className={`top10-chip ${cls}`} dir="ltr">{s}</span>)}</div> : <p className="subtle">—</p>

  return (
    <section className="card top10-card">
      <div className="card-head">
        <div>
          <h2 className="card-title">{t('Monthly QQQ Top 10')}</h2>
          <p className="subtle">{t('The ten largest QQQ companies by fund weight. List refresh does not place trades.')} <Term id="qqq_spy" /></p>
        </div>
        {!editing && !monthly && !loading && <button className="btn secondary sm" onClick={edit}>{t(list ? 'Update list' : 'Enter list')}</button>}
      </div>

      {(editing && !monthly) ? (
        <div className="top10-form">
          <div className="field">
            <label htmlFor="top10-symbols">{t('The ten largest QQQ holdings')}</label>
            <textarea id="top10-symbols" rows={3} dir="ltr" value={text} onChange={e => setText(e.target.value)} placeholder="AAPL, MSFT, NVDA, …" autoCapitalize="characters" spellCheck={false} />
            <p className="hint">{t('Copy them from the holdings page of QQQ (for example on Seeking Alpha or Yahoo Finance). Separate with commas or spaces. GOOGL and GOOG count as one company.')}</p>
          </div>
          <div className="field">
            <label htmlFor="top10-date">{t('List date')}</label>
            <input id="top10-date" type="date" value={asOf} max={today()} onChange={e => setAsOf(e.target.value)} />
          </div>
          {error && <p className="risk-note danger" role="alert">{error}</p>}
          <div className="top10-actions">
            <button className="btn" onClick={save}>{t('Save list')}</button>
            <button className="btn secondary" onClick={() => setEditing(false)}>{t('Cancel')}</button>
            {manual && <button className="btn secondary" onClick={clear}>{t('Remove list')}</button>}
          </div>
        </div>
      ) : !list || !c ? (
        <div className="empty">{t(top10EmptyText(loading, failed))}</div>
      ) : (
        <>
          <p className={monthCurrent ? 'subtle' : 'warning'}>
            {t('List from {d}', { d: dateLabel(list.asOf) })} · {list.symbols.length}/10
            {monthly ? <> · {monthly.provider === 'fmp' ? 'FMP' : 'SEC N-PORT'} · {t('Checked {d}', { d: dateLabel(monthly.checkedOn) })}{!monthCurrent && <> · {t('Showing the last verified month')}</>}</> : <> · {t('Manual fallback')}</>}
          </p>
          {staleSince && <p className="warning">{t('Not updated since {d}', { d: dateLabel(staleSince) })}</p>}
          <div className="top10-groups">
            <div><div className="ai-sub">{t('In the list and held long term')} ({c.held.length})</div>{chips(c.held, 'ok')}</div>
            <div><div className="ai-sub">{t('In the list, not held')} ({c.notHeld.length})</div>{chips(c.notHeld, 'muted')}</div>
            {c.otherHorizon.length > 0 && <div><div className="ai-sub">{t('In the list, held but not marked long term')} ({c.otherHorizon.length})</div>{chips(c.otherHorizon, 'muted')}</div>}
            <div><div className="ai-sub">{t('Long-term holdings outside the list')} ({c.outside.length})</div>{chips(c.outside, 'warn')}</div>
          </div>

        </>
      )}
      <p className="subtle top10-note">{t('This shows the state only and is not a recommendation. The lesson’s 2008–2023 results are past data, before taxes and fees, from an exceptional period for large technology stocks; ten names from one sector are a concentrated position.')}</p>
    </section>
  )
}
