import { useEffect, useMemo, useState } from 'react'
import StrategyScanCard from '../components/StrategyScanCard'
import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { barsOf, loadScan, runScan } from '../lib/scan'
import { loadTwsScan, type TwsScan } from '../lib/tws'
import { dateTime } from '../lib/format'
import { isDemo } from '../lib/data'
import type { ScanRaw } from '../lib/market'

/** Strategy scanner page: the course lessons' screens over the end-of-day scan, seeded with the TWS scanner. */
export default function Scanner() {
  const t = useT()
  const { watchlist } = useStore()
  const [scan, setScan] = useState<ScanRaw | null>(() => loadScan())
  const [tws, setTws] = useState<TwsScan | null>(null)
  const [useTws, setUseTws] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const bars = useMemo(() => barsOf(scan), [scan])
  const twsSet = useMemo(() => new Set((tws?.picks ?? []).map(p => p.symbol)), [tws])

  useEffect(() => { let alive = true; loadTwsScan().then(x => { if (alive) setTws(x) }); return () => { alive = false } }, [])

  async function run() {
    setBusy(true); setError(null)
    try {
      const fresh = useTws ? await loadTwsScan() : null
      if (fresh) setTws(fresh)
      setScan(await runScan(watchlist.map(w => w.symbol), useTws ? (fresh ?? tws)?.picks.map(p => p.symbol) ?? [] : []))
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="stack">
      <article className="card">
        <div className="card-head">
          <div>
            <div className="card-title">{t('TWS scanner (IBKR)')}</div>
            <div className="subtle">{t('The IBKR worker runs the TWS market scanners (top % gainers, hot by volume, opening gainers) every 10 minutes during the session. Their symbols go first into the strategy scan; daily bars come from FMP.')}</div>
          </div>
          <label className="check"><input type="checkbox" checked={useTws} onChange={e => setUseTws(e.target.checked)} /> {t('Include the TWS scanner')}</label>
        </div>
        {isDemo ? <p className="subtle">{t('Not available in demo mode.')}</p> : !tws || tws.picks.length === 0 ? (
          <p className="warning">{t('No TWS scanner results in the last 5 days. The IBKR worker must be running with IB Gateway or TWS logged in during US market hours.')}{tws?.lastBeat && <> {t('Last worker heartbeat: {d}', { d: dateTime(tws.lastBeat) })}</>}</p>
        ) : (
          <>
            <p className="subtle">{t('{n} symbols · latest snapshot {d}', { n: tws.picks.length, d: tws.at ? dateTime(tws.at) : '—' })}{tws.lastBeat && <> · {t('Last worker heartbeat: {d}', { d: dateTime(tws.lastBeat) })}</>}</p>
            <div className="top10-chips">{tws.picks.slice(0, 24).map(p => <span key={p.symbol} className={`top10-chip ${p.changePct != null && p.changePct > 0 ? 'ok' : 'muted'}`} dir="ltr" title={p.sources.join(', ')}>{p.symbol}{p.changePct != null && <small> {p.changePct > 0 ? '+' : ''}{p.changePct.toFixed(1)}%</small>}</span>)}</div>
            {tws.picks.length > 12 && <p className="hint">{t('The first 12 (newest) go into the scan; the scan takes up to 20 symbols of your own.')}</p>}
            <p className="hint">{t('The worker’s scanners skip stocks under $5, so small caps under $5 come only from the FMP lists.')}</p>
          </>
        )}
      </article>
      {error && <div className="risk-note danger">{t(error)}</div>}
      {scan && (() => {
        const failed = scan.candidates.filter(c => !c.bars?.length)
        if (!failed.length) return null
        const codes = [...new Set(failed.map(c => c.error ?? '—'))].join(', ')
        return <div className="warning">{t('{n} of {m} symbols in the scan came back without price history (FMP: {e}). They were not checked.', { n: failed.length, m: scan.candidates.length, e: codes })} <span dir="ltr">{failed.slice(0, 20).map(c => c.symbol).join(' ')}</span></div>
      })()}
      {scan && Object.keys(scan.errors).length > 0 && <div className="subtle">{t('Some data was unavailable: {list}', { list: Object.entries(scan.errors).map(([k, v]) => `${k} (${v})`).join(', ') })}</div>}
      <StrategyScanCard scan={scan} bars={bars} onScan={run} busy={busy} tws={twsSet} />
    </div>
  )
}
