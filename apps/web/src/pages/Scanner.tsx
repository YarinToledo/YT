import { useEffect, useMemo, useState } from 'react'
import StrategyScanCard from '../components/StrategyScanCard'
import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { barsOf, loadScan, runScan } from '../lib/scan'
import { loadDailyScan, loadOpening, loadTwsScan, type DailyScan, type OpeningData, type TwsScan } from '../lib/tws'
import { dateTime } from '../lib/format'
import { isDemo } from '../lib/data'
import type { ScanRaw } from '../lib/market'

type Source = 'ibkr' | 'fmp'

/** Strategy scanner page: the course lessons' screens over daily bars. The main source is the IBKR worker's
 * after-close scan (TWS scanners + a year of daily bars from TWS); the FMP scan is a fallback. */
export default function Scanner() {
  const t = useT()
  const { watchlist } = useStore()
  const [daily, setDaily] = useState<DailyScan | null>(null)
  const [fmp, setFmp] = useState<ScanRaw | null>(() => loadScan())
  const [source, setSource] = useState<Source>('ibkr')
  const [tws, setTws] = useState<TwsScan | null>(null)
  const [opening, setOpening] = useState<OpeningData | null>(null)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function loadIbkr() {
    const [d, s, o] = await Promise.all([loadDailyScan(), loadTwsScan(), loadOpening().catch(() => null)])
    setDaily(d); setTws(s); setOpening(o); setLoaded(true)
    return d
  }
  useEffect(() => { loadIbkr().catch(() => setLoaded(true)) }, [])

  const scan = source === 'ibkr' ? daily?.scan ?? null : fmp
  const bars = useMemo(() => barsOf(scan), [scan])
  const twsSet = useMemo(() => new Set(source === 'ibkr' ? (daily?.scan.candidates ?? []).filter(c => c.source.some(s => !['INDEX', 'WATCH', 'RECENT_MOVER'].includes(s))).map(c => c.symbol) : (tws?.picks ?? []).map(p => p.symbol)), [source, daily, tws])

  async function run() {
    setBusy(true); setError(null)
    try {
      if (source === 'ibkr') {
        const d = await loadIbkr()
        if (!d) setError(t('No IBKR daily scan yet. The worker sends it after the US close (16:15 New York, 23:15 Israel), or run it now with: python worker.py --daily-scan'))
      } else {
        setFmp(await runScan(watchlist.map(w => w.symbol), (tws?.picks ?? []).map(p => p.symbol)))
      }
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const failed = scan ? scan.candidates.filter(c => !c.bars?.length) : []

  return (
    <div className="stack">
      <article className="card">
        <div className="card-head">
          <div>
            <div className="card-title">{t('Data source')}</div>
            <div className="subtle">{t('IBKR: after the US close the worker runs the TWS scanners (top % gainers, hot by volume, most active, opening gainers, from $1) and sends a year of daily bars from TWS for each stock, plus QQQ, SPY and recent big movers.')}</div>
          </div>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={source === 'ibkr'} className={source === 'ibkr' ? 'active' : ''} onClick={() => setSource('ibkr')}>IBKR (TWS)</button>
            <button role="tab" aria-selected={source === 'fmp'} className={source === 'fmp' ? 'active' : ''} onClick={() => setSource('fmp')}>FMP</button>
          </div>
        </div>
        {isDemo ? <p className="subtle">{t('Not available in demo mode.')}</p> : source === 'ibkr' ? (
          !loaded ? <p className="subtle">{t('Loading…')}</p> : daily ? (
            <p className="subtle">{t('Session {d} · {n} stocks · sent {at}', { d: daily.day, n: daily.scan.candidates.length, at: daily.at ? dateTime(daily.at) : '—' })}</p>
          ) : (
            <p className="warning">{t('No IBKR daily scan yet. The worker sends it after the US close (16:15 New York, 23:15 Israel), or run it now with: python worker.py --daily-scan')}</p>
          )
        ) : (
          <p className="hint">{t('FMP’s free plan returns price history for only a few large stocks (402 for the rest), so this source checks few symbols.')}</p>
        )}
        {!isDemo && tws?.lastBeat && <p className="hint">{t('Last worker heartbeat: {d}', { d: dateTime(tws.lastBeat) })}</p>}
      </article>
      {error && <div className="risk-note danger">{error}</div>}
      {failed.length > 0 && <div className="warning">{t('{n} of {m} symbols in the scan came back without price history (FMP: {e}). They were not checked.', { n: failed.length, m: scan!.candidates.length, e: [...new Set(failed.map(c => c.error ?? '—'))].join(', ') })} <span dir="ltr">{failed.slice(0, 20).map(c => c.symbol).join(' ')}</span></div>}
      {scan && Object.keys(scan.errors).length > 0 && <div className="subtle">{t('Some data was unavailable: {list}', { list: Object.entries(scan.errors).map(([k, v]) => `${k} (${v})`).join(', ') })}</div>}
      <StrategyScanCard scan={scan} bars={bars} onScan={run} busy={busy} tws={twsSet} opening={source === 'ibkr' ? opening : null} />
    </div>
  )
}
