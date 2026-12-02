import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { useT } from '../lib/i18n'
import { planPosition } from '../lib/calc'
import { canShowAccountData } from '../lib/loadState'
import { money, qty } from '../lib/format'
import { scanStrategies, STRATEGY_TAG, STRATEGY_TIMING, type StrategyHit, type StrategyId } from '../lib/strategyScan'
import type { Bar } from '../lib/indicators'
import type { ScanRaw } from '../lib/market'
import MiniChart from './MiniChart'
import EntryGuide from './EntryGuide'
import type { OpeningData } from '../lib/tws'

const ORDER: StrategyId[] = ['scSwing', 'dayAfter', 'bollinger', 'gap', 'scm', 'scr']
const RULES: Record<StrategyId, string> = {
  scSwing: 'Entry above the inside bar’s high, stop at its low; move the stop each day to the previous day’s low; target 2R–5R (lesson: 3R, 56% over 53 trades).',
  dayAfter: 'Days 2–4 after the big day: entry above the high of the first 30-minute candle, stop at its low, target 1.7R (lesson: 61%). Check that there was real news.',
  bollinger: 'Mean reversion back toward the middle band: look for an open outside the band, enter on the 30-minute chart, hold up to 10 days.',
  gap: 'Same-day strategy: entry above the first 5-minute candle’s high, stop at its low, 2R or close by the end of the day. Shown for review: the entry window has passed.',
  scm: 'Same-day strategy on 1-minute charts: breakout after a pullback to the 20 average, stop at least 15¢, sell 70–80% at 1.5–2R. Shown for review.',
  scr: 'Same-day strategy on 5-minute charts: above the first 5-minute high after 2–5 stall candles, above the 9 average, stop at least 6¢, target 2–4R. Shown for review.',
}

/** Lesson strategy screens over the same scan data as the hot-stocks list. */
export default function StrategyScanCard({ scan, bars, onScan, busy = false, tws, opening }: { scan: ScanRaw | null; bars: Map<string, Bar[]>; onScan?(): void; busy?: boolean; tws?: Set<string>; opening?: OpeningData | null }) {
  const t = useT()
  const store = useStore()
  const { settings, usage } = store
  const showAmounts = canShowAccountData(store)
  const [targetR, setTargetR] = useState(3)
  const [only, setOnly] = useState<'ALL' | StrategyId>('ALL')
  const [showNear, setShowNear] = useState(false)
  const hits = useMemo(() => scan ? scanStrategies(scan.candidates.filter(c => bars.has(c.symbol)).map(c => ({ symbol: c.symbol, name: c.name, bars: bars.get(c.symbol)! })), targetR) : [], [scan, bars, targetR])
  const shown = hits.filter(h => (only === 'ALL' || h.strategy === only) && (showNear || h.pass))
  const near = hits.filter(h => !h.pass && (only === 'ALL' || h.strategy === only)).length
  const count = (s: StrategyId) => hits.filter(h => h.strategy === s && h.pass).length
  const groups = ORDER.map(s => ({ s, items: shown.filter(h => h.strategy === s) })).filter(g => g.items.length)

  const card = (h: StrategyHit) => {
    const sized = h.levels && showAmounts ? planPosition({ direction: 'LONG', entry: h.levels.entry, stop: h.levels.stop, target: h.levels.target, equity: usage.equity, riskPct: settings.risk_per_trade_pct, fractional: settings.fractional_shares }) : null
    const ago = h.daysSince == null ? null : h.daysSince === 0 ? t('Signal day: the last session') : h.daysSince === 1 ? t('Signal day: one session before the last') : t('Signal day: {n} sessions ago', { n: h.daysSince })
    return (
      <article key={h.strategy + h.symbol} className={`card strat-hit${h.pass ? '' : ' near'}`}>
        <div className="card-head">
          <div><Link className="ticker" to={`/analyze?s=${h.symbol}`}>{h.symbol}</Link>{tws?.has(h.symbol) && <span className="sweep-best">TWS</span>}{h.name && <span className="company">{h.name}</span>}</div>
          <span className={`top10-chip ${h.pass ? 'ok' : 'muted'}`}>{h.pass ? t('Meets all conditions') : t('Near miss')}</span>
        </div>
        <div className="subtle">{h.date} · {t('Close')} {money(h.price)}{ago && <> · {ago}</>}</div>
        <ul className="check-list">{h.checks.map(c => <li key={c.key} className={c.pass ? 'positive' : 'negative'}>{c.pass ? '✓' : '✗'} {t(c.key, c.vars)} <span className="subtle" dir="ltr">{c.value}</span></li>)}</ul>
        {bars.has(h.symbol) && <MiniChart bars={bars.get(h.symbol)!} plan={h.levels} />}
        {h.levels ? (
          <div className="perf-row" style={{ marginTop: 10, marginBottom: 8 }}>
            <div><span>{t('Entry (buy-stop)')}</span><b>{money(h.levels.entry)}</b></div>
            <div><span>{t('Stop loss')}</span><b className="negative">{money(h.levels.stop)}</b></div>
            <div><span>{t('Target')} ({h.levels.rr}R)</span><b className="positive">{money(h.levels.target)}</b></div>
            {sized && 'quantity' in sized && sized.ok && <div><span>{t('Size at {p}% risk', { p: settings.risk_per_trade_pct })}</span><b>{qty(sized.quantity)}</b></div>}
            {!showAmounts && <p className="subtle">{t('No amounts are shown until the account data loads.')}</p>}
          </div>
        ) : h.strategy === 'dayAfter' ? (
          <p className="hint">{t('Big day high {h}; last session {l}–{u}. Entry and stop come from the first 30-minute candle of the session, so they are set on the day.', { h: money(h.refs.bigHigh), l: money(h.refs.lastLow), u: money(h.refs.lastHigh) })}</p>
        ) : h.strategy === 'bollinger' ? (
          <p className="hint">{t('Bands: lower {l} · middle {m} · upper {u}', { l: money(h.refs.lower), m: money(h.refs.mid), u: money(h.refs.upper) })}</p>
        ) : null}
        <div className="btn-row">
          {h.levels && h.pass && <Link className="btn sm" style={{ textDecoration: 'none' }} to={`/?symbol=${h.symbol}&entry=${h.levels.entry}&stop=${h.levels.stop}&target=${h.levels.target}&setup=${encodeURIComponent(STRATEGY_TAG[h.strategy])}`}>{t('Send to trade planner')}</Link>}
          {!h.levels && STRATEGY_TIMING[h.strategy] === 'next' && <Link className="btn sm secondary" style={{ textDecoration: 'none' }} to={`/?symbol=${h.symbol}&setup=${encodeURIComponent(STRATEGY_TAG[h.strategy])}`}>{t('Plan with tag')}</Link>}
        </div>
        <EntryGuide hit={h} opening={opening?.candles.has(h.symbol) ? { day: opening.day, candles: opening.candles.get(h.symbol)! } : null} />
      </article>
    )
  }

  return (
    <article className="card strat-scan">
      <div className="card-head">
        <div>
          <div className="card-title">{t('Strategy scanner (course lessons)')}</div>
          <div className="subtle">{t('Checks every stock from the last scan against each lesson’s daily-chart conditions. Run the scan after the US close.')}</div>
        </div>
        <div className="btn-row">
          <label className="target-select">{t('SC Swing target')}
            <select value={targetR} onChange={e => setTargetR(Number(e.target.value))}>{[2, 3, 4, 5].map(x => <option key={x} value={x}>{x}R</option>)}</select>
          </label>
          {onScan && <button className="btn" disabled={busy} onClick={onScan}>{busy ? t('Scanning…') : t('Run scan')}</button>}
        </div>
      </div>
      {scan && <div className="subtle" style={{ marginBottom: 10 }}>{t('Last scan {d} · {n} stocks checked', { d: new Date(scan.fetchedAt).toLocaleString(), n: bars.size })}</div>}
      {!scan ? <div className="empty">{t('Press Run scan to check the strategies.')}</div> : <>
        <div className="sweep-filters" style={{ padding: 0 }}>
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={only === 'ALL'} className={only === 'ALL' ? 'active' : ''} onClick={() => setOnly('ALL')}>{t('All')} · {hits.filter(h => h.pass).length}</button>
            {ORDER.map(s => <button key={s} role="tab" aria-selected={only === s} className={only === s ? 'active' : ''} onClick={() => setOnly(s)}>{t(STRATEGY_TAG[s])} · {count(s)}</button>)}
          </div>
          <label className="check"><input type="checkbox" checked={showNear} onChange={e => setShowNear(e.target.checked)} /> {t('Show near misses ({n})', { n: near })}</label>
        </div>
        {groups.length === 0 ? <div className="empty" style={{ marginTop: 14 }}>{t('No stock in this scan meets the conditions. Zero matches is a normal result.')}</div> : groups.map(g => (
          <section key={g.s} className="strat-group">
            <h3>{t(STRATEGY_TAG[g.s])} <small className="subtle">{t(STRATEGY_TIMING[g.s] === 'next' ? 'For the next session' : 'Today’s movers · same-day strategy')}</small></h3>
            <p className="hint">{t(RULES[g.s])}</p>
            <div className="strat-grid">{g.items.map(card)}</div>
          </section>
        ))}
        <p className="hint">{t('Which stocks are checked depends on the data source: the TWS scanners only list stocks that moved or traded heavily, so a quiet stock is not covered.')}</p>
        <p className="subtle top10-note">{t('A stock that meets a lesson’s conditions is not a recommendation or a probability of profit. Check the news, the chart and the intraday trigger yourself; the app sends no orders.')}</p>
      </>}
    </article>
  )
}
