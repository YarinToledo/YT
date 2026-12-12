import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/data'
import { useLang } from '../lib/i18n'
import ScrollableTable from './living/ScrollableTable'

type Snapshot = {
  from: string; to: string
  cash: { currency: string; ending: number }[]
  positions: { id: string; symbol: string; currency: string; qty: number; value: number }[]
  fills: { id: string; symbol: string; date: string; dateTime: string | null; side: 'BUY' | 'SELL'; qty: number; price: number; currency: string; fee: number | null; feeCurrency: string | null; realized: number | null }[]
}

export default function IBKRFlexPanel() {
  const { lang } = useLang()
  const tr = (en: string, he: string) => lang === 'he' ? he : en
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [loadedAt, setLoadedAt] = useState<Date | null>(null)
  const inFlight = useRef<AbortController | null>(null)
  const [state, setState] = useState<'idle'|'loading'|'pending'|'unavailable'|'unconfigured'>('idle')
  const fmt = new Intl.NumberFormat(lang === 'he' ? 'he-IL' : 'en-US', { maximumFractionDigits: 8 })
  const amount = (v: number | null, c: string | null) => (
    <bdi>{v == null ? '—' : fmt.format(v) + (c && c !== 'BASE_SUMMARY' ? ' ' + c : '')}</bdi>
  )
  const refresh = useCallback(async () => {
    if (!supabase || inFlight.current) return
    const controller = new AbortController()
    inFlight.current = controller
    setState('loading')
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      if (controller.signal.aborted) return
      if (!sessionData.session) { setSnapshot(null); setLoadedAt(null); setState('unconfigured'); return }
      const res = await fetch('/api/ibkr-flex', {
        method: 'POST', headers: { Authorization: 'Bearer ' + sessionData.session.access_token },
        cache: 'no-store', redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
      })
      const body = await res.json().catch(() => null)
      if (controller.signal.aborted) return
      const { data: currentSession } = await supabase.auth.getSession()
      if (controller.signal.aborted) return
      if (currentSession.session?.user.id !== sessionData.session.user.id) {
        setSnapshot(null); setLoadedAt(null); setState('unconfigured'); return
      }
      if (res.ok && body && Array.isArray(body.fills) && Array.isArray(body.positions) && Array.isArray(body.cash)) {
        const data: Snapshot = body
        setSnapshot(data)
        setLoadedAt(new Date())
        setState('idle')
        return
      }
      if (res.status === 401 || res.status === 403 || body?.code === 'unconfigured') {
        setSnapshot(null); setLoadedAt(null)
      }
      setState(body?.code === 'unconfigured' || body?.code === 'forbidden' ? 'unconfigured' : body?.code === 'pending' || body?.code === 'busy' ? 'pending' : 'unavailable')
    } catch {
      if (!controller.signal.aborted) setState('unavailable')
    } finally {
      if (inFlight.current === controller) inFlight.current = null
    }
  }, [])

  useEffect(() => {
    void refresh()
    return () => { inFlight.current?.abort(); inFlight.current = null }
  }, [refresh])

  return <section className="card journal-panel" aria-label={tr('IBKR short-term account', 'חשבון IBKR לטווח הקצר')}>
    <h2><bdi>IBKR</bdi> · {tr('Short-term account', 'חשבון לטווח הקצר')}</h2>
    <p>{tr('The statement loads when you open this tab. It is read-only, not live orders or stops.', 'הדוח נטען בפתיחת הלשונית, לקריאה בלבד. הפקודות והסטופים החיים אינם מוצגים.')}</p>
    <button className="btn secondary" type="button" onClick={refresh} disabled={!supabase || state === 'loading'}>
      {state === 'loading' ? tr('Retrieving statement…', 'מושך דוח…') : tr('Refresh IBKR statement', 'רענון דוח IBKR')}
    </button>
    <p role="status">
      {!supabase || state === 'unconfigured' ? tr('No IBKR connection is configured for this session.', 'לא הוגדר חיבור IBKR לחשבון הזה.') :
        state === 'unavailable' ? tr('Could not retrieve the IBKR report.', 'לא ניתן היה למשוך את הדוח מ־IBKR.') :
        state === 'pending' ? tr('The report is being prepared. Try again shortly.', 'הדוח בהכנה. נסה שוב בעוד רגע.') :
        state === 'loading' ? tr('Retrieving the IBKR statement…', 'טוען את הדוח מ־IBKR…') : null}
    </p>
    {snapshot && <>
      {loadedAt && <p className="journal-note">
        {tr('Last successful retrieval:', 'הדוח האחרון נטען:')}{' '}
        <bdi>{loadedAt.toLocaleString(lang === 'he' ? 'he-IL' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })}</bdi>
      </p>}
      <p>{tr('Statement period:', 'תקופת הדוח:')} <bdi>{snapshot.from} → {snapshot.to}</bdi></p>
      <h3>{tr('Ending cash', 'יתרת מזומן בסוף התקופה')}</h3>
      <ul>{snapshot.cash.map(row => <li key={row.currency}>
        {row.currency === 'BASE_SUMMARY' ? tr('Total in account base currency:', 'סה״כ במטבע הבסיס של החשבון:') : null} {amount(row.ending, row.currency)}
      </li>)}</ul>
      <h3>{tr('Open positions in statement', 'פוזיציות פתוחות בדוח')}</h3>
      {snapshot.positions.length ? <ul>{snapshot.positions.map(row => <li key={row.id}><bdi>{row.symbol} · {fmt.format(row.qty)}</bdi> · {amount(row.value, row.currency)}</li>)}</ul> :
        <p>{tr('No open positions reported.', 'לא דווחו פוזיציות פתוחות.')}</p>}
      <h3>{tr('Executions', 'ביצועים')} · <bdi>{snapshot.fills.length}</bdi></h3>
      {snapshot.fills.length ? <ScrollableTable label={tr('IBKR executions', 'ביצועי IBKR')}><table>
        <thead><tr>{[
          tr('Date / time', 'תאריך / שעה'), tr('Symbol', 'סימול'), tr('Side', 'פעולה'), tr('Quantity', 'כמות'),
          tr('Price', 'מחיר'), tr('Commission¹', 'עמלה¹'), tr('Broker realized P&L', 'רווח והפסד ממומש מהברוקר'),
        ].map(name => <th key={name}>{name}</th>)}</tr></thead>
        <tbody>{snapshot.fills.map(row => <tr key={row.id}>
          <td><bdi>{row.dateTime ?? row.date}</bdi></td><td><bdi>{row.symbol}</bdi></td>
          <td>{row.side === 'BUY' ? tr('Buy', 'קנייה') : tr('Sell', 'מכירה')}</td><td><bdi>{fmt.format(row.qty)}</bdi></td>
          <td>{amount(row.price, row.currency)}</td><td>{amount(row.fee, row.feeCurrency)}</td><td>{amount(row.realized, row.currency)}</td>
        </tr>)}</tbody>
      </table></ScrollableTable> : <p>{tr('No executions in this period.', 'אין ביצועים בתקופה הזאת.')}</p>}
      {snapshot.fills.length > 0 && <p className="journal-note">{tr('¹ Commissions are shown with the sign reported by IBKR.', '¹ העמלות מוצגות עם הסימן שהתקבל מ־IBKR.')}</p>}
    </>}
  </section>
}
