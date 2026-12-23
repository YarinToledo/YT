import { useEffect, useMemo, useState } from 'react'
import StrategyScanCard from '../components/StrategyScanCard'
import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { barsOf, loadScan, runScan } from '../lib/scan'
import { loadDailyScan, loadOpening, loadTwsScan, type DailyScan, type OpeningData, type TwsScan } from '../lib/tws'
import { dateTime } from '../lib/format'
import { isDemo } from '../lib/data'
import { freshness, newestBarDay, sentAt } from '../lib/resultView'
import type { ScanRaw } from '../lib/market'

type Source = 'ibkr' | 'fmp'

/** Strategy scanner: the course lessons' screens over daily bars. The main source is the IBKR worker's after-close
 * scan (TWS scanners + a year of daily bars from TWS); the FMP scan is a fallback.
 * `section`: embedded in another screen (/opportunities), without the card titles and long descriptions. /scanner
 * renders it as a page. */
export default function Scanner({ section = false, onBusy }: { section?: boolean; onBusy?(busy: boolean): void }) {
  const t = useT()
  const { watchlist } = useStore()
  const [daily, setDaily] = useState<DailyScan | null>(null)
  const [fmp, setFmp] = useState<ScanRaw | null>(() => loadScan())
  const [source, setSource] = useState<Source>('ibkr')
  const [tws, setTws] = useState<TwsScan | null>(null)
  const [opening, setOpening] = useState<OpeningData | null>(null)
  const [checked, markChecked] = useState<{source: 'ibkr'|'fmp', time: string, available: boolean} | null>(null)
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)
  // One error per source: a failed IBKR reload never shows on the FMP tab, and the reverse.
  const [loadError, setLoadError] = useState<string | null>(null)
  const [fmpError, setFmpError] = useState<string | null>(null)

  async function loadIbkr() {
    const [d, s, o] = await Promise.all([loadDailyScan(), loadTwsScan(), loadOpening().catch(() => null)])
    setDaily(d); setTws(s); setOpening(o); setLoaded(true); setLoadError(null)
    return d
  }
  useEffect(() => { loadIbkr().catch(e => { setLoadError((e as Error).message || null); setLoaded(true) }) }, [])

  const scan = source === 'ibkr' ? daily?.scan ?? null : fmp
  const bars = useMemo(() => barsOf(scan), [scan])
  const twsSet = useMemo(() => new Set(source === 'ibkr' ? (daily?.scan.candidates ?? []).filter(c => c.source.some(s => !['INDEX', 'WATCH', 'RECENT_MOVER'].includes(s))).map(c => c.symbol) : (tws?.picks ?? []).map(p => p.symbol)), [source, daily, tws])
  const at = sentAt(source, daily, fmp?.fetchedAt)
  const fresh = useMemo(() => freshness(newestBarDay(scan?.candidates), Date.now()), [scan])

  async function run() {
    const src = source
    markChecked(null)
    setBusy(true)
    if (src === 'fmp') setFmpError(null)
    try {
      let available = true
      if (src === 'ibkr') available = !!(await loadIbkr())?.scan
      else setFmp(await runScan(watchlist.map(w => w.symbol), (tws?.picks ?? []).map(p => p.symbol)))
      markChecked({source:src, time:new Date().toLocaleTimeString(), available})
    } catch (e) {
      // An empty message still marks the failure (an empty string would read as "no error").
      const msg = (e as Error).message || t('no reason given')
      if (src === 'ibkr') setLoadError(msg)
      else setFmpError(msg)
    } finally { setBusy(false) }
  }
  const activeError = source === 'ibkr' ? loadError : fmpError
  // Tell the host screen while a run is in flight (it must not remount this section meanwhile).
  useEffect(() => { onBusy?.(busy) }, [busy, onBusy])
  useEffect(() => () => onBusy?.(false), [onBusy])

  const failed = scan ? scan.candidates.filter(c => !c.bars?.length) : []
  const sourceText = source === 'ibkr'
    ? t('IBKR: after the US close the worker runs the TWS scanners (top % gainers, hot by volume, most active, opening gainers, from $1) and sends a year of daily bars from TWS for each stock, plus QQQ, SPY and recent big movers.')
    : t('FMP’s free plan returns price history for only a few large stocks (402 for the rest), so this source checks few symbols.')

  const sourceCard = (
      <article className={`card res-source${section ? ' res-section' : ''}`}>
        <div className="card-head">
          <div>
            <div className="card-title">{t('Data source')}</div>
            {!section && <div className="subtle">{source === 'ibkr' ? t('After-close scan from the service on the computer') : t('End-of-day data from FMP, fetched on demand')}</div>}
          </div>
          <div className="tabs" role="group" aria-label={t('Data source')}>
            <button type="button" aria-pressed={source === 'ibkr'} className={source === 'ibkr' ? 'active' : ''} onClick={() => setSource('ibkr')}>IBKR (TWS)</button>
            <button type="button" aria-pressed={source === 'fmp'} className={source === 'fmp' ? 'active' : ''} onClick={() => setSource('fmp')}>FMP</button>
          </div>
        </div>
        <details className="res-rules">
          <summary>{t('About this source')}</summary>
          <p className="hint">{sourceText}</p>
        </details>
        {!isDemo && tws?.lastBeat && <p className="hint">{t('Last worker heartbeat: {d}', { d: `⁦${dateTime(tws.lastBeat)}⁩` })}</p>}
      </article>
  )

  return (
    <div className="stack scanner-page">
      {/* In /opportunities the source switch is an advanced parameter: kept, but folded under its current value. */}
      {section
        ? <details className="res-details res-source-details"><summary>{t('Data source: {s}', { s: source === 'ibkr' ? 'IBKR (TWS)' : 'FMP' })}</summary>{sourceCard}</details>
        : sourceCard}
      {activeError && scan && (
        // A failed reload or run while older results are on screen: say so above them (with no scan, the card itself
        // shows the failed state).
        <div className="risk-note danger" role="alert">
          <b>{t(source === 'ibkr' ? 'The reload failed. The scan below is the one loaded earlier.' : 'The scan failed. The scan below is the one saved earlier.')}</b>
          {' '}<span className="subtle">{t('Reason')}: <bdi>{activeError}</bdi></span>
        </div>
      )}
      {failed.length > 0 && <div className="warning">{t('{n} of {m} symbols in the scan came back without price history (FMP: {e}). They were not checked.', { n: failed.length, m: scan!.candidates.length, e: [...new Set(failed.map(c => c.error ?? t('no reason given')))].join(', ') })} <span dir="ltr">{failed.slice(0, 20).map(c => c.symbol).join(' ')}</span></div>}
      {scan && Object.keys(scan.errors).length > 0 && <div className="subtle">{t('Some data was unavailable: {list}', { list: Object.entries(scan.errors).map(([k, v]) => `${k} (${v})`).join(', ') })}</div>}
      {checked?.source === source && !busy && !activeError && <p role="status" className="hint scan-feedback">
        {source === 'fmp' ? t('Scan completed') : checked.available ? t('Saved scan reloaded') : t('No saved scan was found')}
        {' · '}<bdi>{checked.time}</bdi>
      </p>}
      <StrategyScanCard
        scan={scan} bars={bars} onScan={run} busy={busy} tws={twsSet} opening={source === 'ibkr' ? opening : null}
        sentAt={at} sentLabel={source === 'ibkr' ? 'sent' : 'fetched'} freshness={fresh} section={section}
        state={{
          demo: isDemo,
          loaded: source === 'ibkr' ? loaded : true,
          error: activeError,
          hasScan: scan != null,
          total: scan?.candidates.length ?? 0,
          withoutBars: failed.length,
        }}
        notRunText={source === 'ibkr'
          ? t('The service on the computer sends the after-close scan once the US session ends. Results appear here after it is sent.')
          : t('Press Run scan to fetch end-of-day data from FMP and check the strategies.')}
        technical={source === 'ibkr' ? <>
          <p>{t('To send the scan now, run this on the computer where the worker runs:')}</p>
          <code dir="ltr">python worker.py --daily-scan</code>
        </> : undefined}
      />
    </div>
  )
}

/** Scanner as a section of another screen (/opportunities): `embedded` drops the page-level card titles and long
 * descriptions. The page route renders the default export. */
export function ScannerResults({ embedded = true, onBusy }: { embedded?: boolean; onBusy?(busy: boolean): void }) {
  return <Scanner section={embedded} onBusy={onBusy} />
}
/** Same as ScannerResults with `embedded`. */
export const ScannerSection = () => <ScannerResults embedded />
