import LatestCoverage from './ScanCoverage'
import {CloudReport} from './ObserverReport'
import ScanObserver from './ScanObserver'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { useT } from '../lib/i18n'
import { planPosition } from '../lib/calc'
import { canShowAccountData } from '../lib/loadState'
import { money, qty } from '../lib/format'
import { scanStrategies, STRATEGY_TAG, STRATEGY_TIMING, type StrategyHit, type StrategyId } from '../lib/strategyScan'
import { checksStatus, emptyKind, freshness as freshnessOf, scanState, validLevels, type Freshness, type ScanStateInput } from '../lib/resultView'
import type { Bar } from '../lib/indicators'
import type { ScanRaw } from '../lib/market'
import MiniChart from './MiniChart'
import LessonWinRange from './LessonWinRange'
import { LESSON_WIN } from '../lib/wilson'
import EntryGuide from './EntryGuide'
import ResultCard, { ResultDataTime } from './opportunities/ResultCard'
import EmptyStateScan from './opportunities/EmptyStateScan'
import { groupBySymbol, type ScanRow } from '../lib/scanRows'
import type { OpeningData } from '../lib/tws'
import Term from './Term'
import type { TermId } from '../lib/glossary'

const STRATEGY_TERM: Record<StrategyId, TermId> = { scSwing: 'sc_swing', dayAfter: 'day_after', bollinger: 'bollinger', gap: 'gap', scm: 'scm', scr: 'scr' }
const ORDER: StrategyId[] = ['scSwing', 'dayAfter', 'bollinger', 'gap', 'scm', 'scr']
const RULES: Record<StrategyId, string> = {
  scSwing: 'Entry above the inside bar’s high, stop at its low; move the stop each day to the previous day’s low; target 2R–5R (lesson: 3R, 56%).',
  dayAfter: 'Days 2–4 after the big day: entry above the high of the first 30-minute candle, stop at its low, target 1.7R (lesson: 61%). Check that there was real news.',
  bollinger: 'Mean reversion back toward the middle band: look for an open outside the band, enter on the 30-minute chart, hold up to 10 days.',
  gap: 'Same-day strategy: entry above the first 5-minute candle’s high, stop at its low, 2R or close by the end of the day. Shown for review: the entry window has passed.',
  scm: 'Same-day strategy on 1-minute charts: breakout after a pullback to the 20 average, stop at least 15¢, sell 70–80% at 1.5–2R. Shown for review.',
  scr: 'Same-day strategy on 5-minute charts: above the first 5-minute high after 2–5 stall candles, above the 9 average, stop at least 6¢, target 2–4R. Shown for review.',
}

export interface StrategyScanCardProps {
  scan: ScanRaw | null
  bars: Map<string, Bar[]>
  onScan?(): void
  busy?: boolean
  tws?: Set<string>
  opening?: OpeningData | null
  /** Time that came with the data (worker send time / function fetch time), or null when unknown. Never the device clock. */
  sentAt?: string | null
  sentLabel?: 'sent' | 'fetched'
  /** Freshness of the scan as a whole (newest bar date). */
  freshness?: Freshness
  /** Load state from the page; `matches` is filled here. When omitted: loaded, no error, not demo. */
  state?: Omit<ScanStateInput, 'matches' | 'freshness'>
  /** Shown in the "not run yet" empty state. */
  notRunText?: string
  /** Technical hint (CLI command and the like) for the "פרטים טכניים" disclosure of the not-run state. */
  technical?: ReactNode
  /** Embedded as a section of another screen: no card title or description. */
  section?: boolean
}

/** Lesson strategy screens over the same scan data as the hot-stocks list. */
export default function StrategyScanCard({ scan, bars, onScan, busy = false, tws, opening, sentAt = null, sentLabel = 'sent', freshness, state, notRunText, technical, section = false }: StrategyScanCardProps) {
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
  const rows = groupBySymbol(shown, ORDER)
  const ruleIds = only === 'ALL' ? ORDER : [only]
  const now = Date.now()
  const fresh = freshness ?? freshnessOf(null, now)
  const st = scanState({
    demo: false, loaded: true, error: null, total: scan?.candidates.length ?? 0, withoutBars: scan ? scan.candidates.filter(c => !c.bars?.length).length : 0,
    ...state, hasScan: state?.hasScan ?? scan != null, freshness: fresh, matches: hits.filter(h => h.pass).length,
  })
  const empty = emptyKind(st)
  const missing = { n: scan ? scan.candidates.filter(c => !c.bars?.length).length : 0, m: scan?.candidates.length ?? 0 }

  const card = (h: StrategyHit) => {
    const levels = validLevels(h.levels)
    const sized = levels && showAmounts ? planPosition({ direction: 'LONG', entry: levels.entry, stop: levels.stop, target: levels.target, equity: usage.tradingCapital, riskPct: settings.risk_per_trade_pct, fractional: settings.fractional_shares }) : null
    const ago = h.daysSince == null ? null : h.daysSince === 0 ? t('Signal day: the last session') : h.daysSince === 1 ? t('Signal day: one session before the last') : t('Signal day: {n} sessions ago', { n: h.daysSince })
    const lead = h.checks[0]
    const noScenario = h.strategy === 'dayAfter'
      ? t('Big day high {h}; last session {l}–{u}. Entry and stop come from the first 30-minute candle of the session, so they are set on the day.', { h: money(h.refs.bigHigh), l: money(h.refs.lastLow), u: money(h.refs.lastHigh) })
      : h.strategy === 'bollinger'
        ? t('Bands: lower {l} · middle {m} · upper {u}', { l: money(h.refs.lower), m: money(h.refs.mid), u: money(h.refs.upper) })
        : STRATEGY_TIMING[h.strategy] === 'today' ? t('Same-day strategy: no levels are computed for the next session.') : null
    return (
      <ResultCard
        key={h.strategy + h.symbol}
        symbol={h.symbol}
        name={h.name}
        dim={!h.pass}
        tags={<>
          {tws?.has(h.symbol) && <span className="res-tag" title={t('Listed by the TWS scanners')}>TWS</span>}
        </>}
        status={checksStatus(h.checks)}
        reason={<>{lead ? t(lead.key, lead.vars) : t(STRATEGY_TAG[h.strategy])}{ago && <> · {ago}</>}</>}
        freshness={freshnessOf(h.date, now)}
        sentAt={sentAt}
        sentLabel={sentLabel}
        scenario={levels}
        rr={levels ? h.levels!.rr : null}
        noScenario={noScenario}
        actions={<>
          {levels && h.pass && <Link className="btn sm" to={`/?symbol=${h.symbol}&entry=${levels.entry}&stop=${levels.stop}&target=${levels.target}&setup=${encodeURIComponent(STRATEGY_TAG[h.strategy])}`}>{t('Send to trade planner')}</Link>}
          {!h.levels && STRATEGY_TIMING[h.strategy] === 'next' && <Link className="btn sm secondary" to={`/?symbol=${h.symbol}&setup=${encodeURIComponent(STRATEGY_TAG[h.strategy])}`}>{t('Plan with tag')}</Link>}
        </>}
        details={<>
          <p className="subtle"><bdi dir="ltr">{h.date}</bdi> · {t('Close')} {money(h.price)}</p>
          <ul className="check-list">{h.checks.map(c => <li key={c.key} className={c.pass ? 'positive' : 'negative'}><span aria-hidden="true">{c.pass ? '✓' : '✗'}</span> <span className="res-sr">{t(c.pass ? 'Met:' : 'Not met:')}</span> {t(c.key, c.vars)} <span className="subtle" dir="ltr">{c.value}</span></li>)}</ul>
          {bars.has(h.symbol) && <MiniChart bars={bars.get(h.symbol)!} plan={levels ? h.levels : null} />}
          {levels && (showAmounts
            ? sized && 'quantity' in sized && sized.ok && <p>{t('Size at {p}% risk', { p: settings.risk_per_trade_pct })}: <b><bdi>{qty(sized.quantity)}</bdi></b></p>
            : <p className="subtle">{t('No amounts are shown until the account data loads.')}</p>)}
          <EntryGuide hit={h} opening={opening?.candles.has(h.symbol) ? { day: opening.day, candles: opening.candles.get(h.symbol)! } : null} />
        </>}
      />
    )
  }

  const row = (r: ScanRow) => {
    const lv = r.lead ? validLevels(r.lead.levels) : null
    const sameDayOnly = r.hits.every(h => STRATEGY_TIMING[h.strategy] === 'today')
    return (
      <li key={r.symbol}>
        <details className={`scan-row${r.passing.length ? '' : ' dim'}`}>
          <summary>
            <span className="scan-row-caret" aria-hidden="true">▾</span>
            <span className="scan-row-id">
              <b className="ticker" dir="ltr">{r.symbol}</b>
              {r.name && <span className="res-name">{r.name}</span>}
            </span>
            <span className="scan-row-tags">
              {r.hits.map(h => (
                <span key={h.strategy} className={`res-chip ${h.pass ? 'ok' : 'muted'}`} title={t(STRATEGY_TIMING[h.strategy] === 'next' ? 'For the next session' : 'Today’s movers · same-day strategy')}>
                  <span aria-hidden="true">{h.pass ? '✓' : '○'}</span> <span className="res-sr">{t(h.pass ? 'Met:' : 'Near miss')}</span> {t(STRATEGY_TAG[h.strategy])}
                </span>
              ))}
              {tws?.has(r.symbol) && <span className="res-tag" title={t('Listed by the TWS scanners')}>TWS</span>}
            </span>
            {lv
              ? <span className="scan-row-levels">
                  <span>{t('Entry')} <bdi>{money(lv.entry)}</bdi></span>
                  <span className="stop">{t('Stop')} <bdi>{money(lv.stop)}</bdi></span>
                  <span className="target">{t('Target')} <bdi>{money(lv.target)}</bdi></span>
                </span>
              : <span className="scan-row-levels subtle">{t(sameDayOnly ? 'Same-day: no levels for the next session' : 'Levels are set on the day')}</span>}
          </summary>
          <div className="res-list">{r.hits.map(card)}</div>
        </details>
      </li>
    )
  }

  const targetSelect = (
    <label className="target-select">{t('SC Swing target')}
      <select value={targetR} onChange={e => setTargetR(Number(e.target.value))}>{[2, 3, 4, 5].map(x => <option key={x} value={x}>{x}R</option>)}</select>
    </label>
  )
  const run = onScan && <button className="btn" disabled={busy} onClick={onScan}>{busy ? t('Scanning…') : t('Run scan')}</button>

  return (
    <article className={`card strat-scan${section ? ' res-section' : ''}`}>
      <div className="card-head">
        {!section && (
          <div>
            <div className="card-title">{t('Strategy scanner (course lessons)')}</div>
            <div className="subtle">{t('Checks every stock from the last scan against each lesson’s daily-chart conditions. Run the scan after the US close.')}</div>
          </div>
        )}
        <div className="btn-row">
          {section
            ? <details className="res-tech scan-target"><summary>{t('Details')}</summary>{targetSelect}</details>
            : targetSelect}
          {run}
        </div>
      </div>
      <LatestCoverage key={String(sentAt)}/>
      <CloudReport key={sentLabel} source={sentLabel==='fetched'?'FMP':'IBKR'}/>
      <ScanObserver hits={hits} bars={bars} source={sentLabel==='fetched'?'FMP':'IBKR'} at={sentAt}/>
      {st.kind === 'loading' ? <p className="subtle" role="status">{t('Loading…')}</p>
        : st.kind === 'demo' ? <p className="subtle">{t('Not available in demo mode.')}</p>
        : st.kind === 'failed' ? <div className="risk-note danger" role="alert">{t('The scan could not be loaded. This is not the same as zero matches.')} {st.message && <span className="subtle">{st.message}</span>}</div>
        : st.kind === 'not-run' ? <EmptyStateScan kind="not-run" freshness={fresh} notRunText={notRunText ?? t('Press Run scan to check the strategies.')} technical={technical} />
        : <>
          <div className="res-scan-meta">
            <span>{t('{n} stocks checked', { n: bars.size })}</span>
            <ResultDataTime f={fresh} sentAt={sentAt} sentLabel={sentLabel} />
          </div>
          {st.kind === 'ready' && st.issue && st.matches > 0 && <EmptyStateScan kind={st.issue} freshness={fresh} missing={missing} />}
          <div className="sweep-filters res-filters" style={{ padding: 0 }}>
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={only === 'ALL'} className={only === 'ALL' ? 'active' : ''} onClick={() => setOnly('ALL')}>{t('All')} · {new Set(hits.filter(h => h.pass).map(h => h.symbol)).size}</button>
              {ORDER.map(s => <button key={s} role="tab" aria-selected={only === s} className={only === s ? 'active' : ''} onClick={() => setOnly(s)}>{t(STRATEGY_TAG[s])} · {count(s)}</button>)}
            </div>
            <label className="check"><input type="checkbox" checked={showNear} onChange={e => setShowNear(e.target.checked)} /> {t('Show near misses ({n})', { n: near })}</label>
          </div>
          {empty && <EmptyStateScan kind={empty} freshness={fresh} missing={missing} action={empty === 'stale' ? run : undefined} />}
          {!empty && rows.length === 0 && <div className="empty" style={{ marginTop: 14 }}>{t('No stock meets this strategy’s conditions in this scan. Zero matches is a normal result.')}</div>}
          <details className="res-rules">
            <summary>{t('Strategy rules and lesson figures')}</summary>
            <dl className="scan-rules">
              {ruleIds.map(s => (
                <div key={s}>
                  <dt><Term id={STRATEGY_TERM[s]}>{t(STRATEGY_TAG[s])}</Term> <small className="subtle">{t(STRATEGY_TIMING[s] === 'next' ? 'For the next session' : 'Today’s movers · same-day strategy')}</small></dt>
                  <dd className="hint">{t(RULES[s])}{LESSON_WIN[s] && <LessonWinRange p={LESSON_WIN[s]!.p} n={LESSON_WIN[s]!.n} />}</dd>
                </div>
              ))}
            </dl>
            <p className="hint">{t('Which stocks are checked depends on the data source: the TWS scanners only list stocks that moved or traded heavily, so a quiet stock is not covered.')}</p>
          </details>
          {rows.length > 0 && (
            <>
              <p className="scan-rows-note"><b>{t('Scenario computed by the strategy rules')}</b> · {t('Not an order and not a recommendation')}</p>
              <ul className="scan-rows">{rows.map(row)}</ul>
            </>
          )}
          <p className="subtle top10-note">{t('A stock that meets a lesson’s conditions is not a recommendation or a probability of profit. Check the news, the chart and the intraday trigger yourself; the app sends no orders.')}</p>
        </>}
    </article>
  )
}
