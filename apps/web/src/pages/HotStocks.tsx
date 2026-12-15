import { useEffect, useMemo, useState } from 'react'
import Term, { LabelTerm } from '../components/Term'
import { Link } from 'react-router-dom'
import { planPosition } from '../lib/calc'
import { compact, dateTime, money, pct, qty, ratio, signedPct, times } from '../lib/format'
import { DEFAULT_FILTERS, evaluate, type Candidate, type ScanFilters } from '../lib/hotstocks'
import { useT } from '../lib/i18n'
import { fetchRanking, type RankResult, type ScanRaw } from '../lib/market'
import { useStore } from '../lib/store'
import { canShowAccountData } from '../lib/loadState'
import MiniChart from '../components/MiniChart'
import { barsOf, loadScan, runScan as fetchAndSaveScan } from '../lib/scan'
import { detectLeverage, leverageLabel } from '../lib/leveraged'
import { isDemo } from '../lib/data'
import { checksStatus, emptyKind, freshness, newestBarDay, scanState, sentAt, validLevels } from '../lib/resultView'
import ResultCard from '../components/opportunities/ResultCard'
import EmptyStateScan from '../components/opportunities/EmptyStateScan'

const FILTERS_KEY = 'tradepilot-hot-filters'
const RANK_KEY = 'tradepilot-hot-rank'

function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? { ...fallback, ...JSON.parse(raw) } : fallback } catch { return fallback }
}
function loadRaw<T>(key: string): T | null {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : null } catch { return null }
}
function save(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* storage full or blocked */ }
}

const verdictBias = { enter: 'bullish', wait: 'neutral', avoid: 'bearish' } as const
/** The AI ranking's verdict, labelled as the AI's view (not the app's, and not an order). */
const AI_VIEW = { enter: 'AI view: enter', wait: 'AI view: wait for a setup', avoid: 'AI view: avoid' } as const

/** Hot stocks ("stocks in play" momentum swing). `section`: embedded in another screen (/opportunities), without the
 * strategy card's title and description. /hot and /agents?tool=scout render it as a page. */
export default function HotStocks({ section = false, onBusy }: { section?: boolean; onBusy?(busy: boolean): void }) {
  const t = useT()
  const store = useStore()
  const { settings, usage, watchlist, addWatch } = store
  // Placeholder settings (starting capital 1,000) are never used for sizes and never sent to the AI ranking.
  const showAmounts = canShowAccountData(store)
  const [filters, setFilters] = useState<ScanFilters>(() => load(FILTERS_KEY, DEFAULT_FILTERS))
  const [scan, setScan] = useState<ScanRaw | null>(() => loadScan())
  const [rank, setRank] = useState<RankResult | null>(() => loadRaw(RANK_KEY))
  const [busy, setBusy] = useState<'scan' | 'rank' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showRejected, setShowRejected] = useState(false)
  // Tell the host screen while a scan or a paid AI ranking runs (it must not remount this section meanwhile).
  useEffect(() => { onBusy?.(busy != null) }, [busy, onBusy])
  useEffect(() => () => onBusy?.(false), [onBusy])
  const rr = settings.min_reward_risk > 0 ? settings.min_reward_risk : 2

  const barsBySymbol = useMemo(() => barsOf(scan), [scan])
  const names = useMemo(() => new Map((scan?.candidates ?? []).map(c => [c.symbol, c.name])), [scan])
  const evaluated = useMemo(() => {
    if (!scan) return [] as Candidate[]
    return scan.candidates
      .filter(c => barsBySymbol.has(c.symbol))
      .filter(c => !(filters.hideLeveraged && detectLeverage(c.symbol, c.name)))
      .map(c => evaluate(c.symbol, c.name, c.source, barsBySymbol.get(c.symbol)!, filters, rr))
      .filter((c): c is Candidate => c != null)
      .sort((a, b) => Number(b.pass) - Number(a.pass) || b.score - a.score)
  }, [scan, barsBySymbol, filters, rr])
  const leveragedCount = useMemo(() => (scan?.candidates ?? []).filter(c => detectLeverage(c.symbol, c.name)).length, [scan])
  const passed = evaluated.filter(c => c.pass)
  const rejected = evaluated.filter(c => !c.pass)
  const picks = new Map((rank?.ranking.picks ?? []).map(p => [p.symbol, p]))
  // When a ranking exists, order the passing stocks by the AI's rank.
  const ordered = rank ? [...passed].sort((a, b) => (picks.get(a.symbol)?.rank ?? 99) - (picks.get(b.symbol)?.rank ?? 99)) : passed
  const now = Date.now()
  const at = sentAt('fmp', null, scan?.fetchedAt)
  const fresh = useMemo(() => freshness(newestBarDay(scan?.candidates), Date.now()), [scan])
  const withoutBars = scan ? scan.candidates.filter(c => !c.bars?.length).length : 0
  const missing = { n: withoutBars, m: scan?.candidates.length ?? 0 }
  const state = scanState({ demo: isDemo, loaded: true, error, hasScan: scan != null, total: scan?.candidates.length ?? 0, withoutBars, freshness: fresh, matches: passed.length })
  const empty = emptyKind(state)
  /** "n/a" with the reason instead of a bare dash. */
  const na = (s: string) => (s === '—' ? t('Not enough history') : s)

  function setFilter<K extends keyof ScanFilters>(k: K, v: ScanFilters[K]) {
    const next = { ...filters, [k]: v }
    setFilters(next); save(FILTERS_KEY, next)
  }

  async function runScan() {
    setBusy('scan'); setError(null)
    try {
      const s = await fetchAndSaveScan(watchlist.map(w => w.symbol))
      setScan(s)
      setRank(null); try { localStorage.removeItem(RANK_KEY) } catch { /* ignore */ }
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  async function runRank() {
    if (passed.length === 0 || !showAmounts) return
    setBusy('rank'); setError(null)
    try {
      const candidates = passed.slice(0, 12).map(c => ({
        symbol: c.symbol, name: c.name, date: c.date, price: c.price, changePct: +(c.changePct * 100).toFixed(2),
        relVolume: c.relVolume && +c.relVolume.toFixed(2), closeLocation: +c.closeLocation.toFixed(2), rsi14: c.rsi && +c.rsi.toFixed(1),
        extensionAbove20d: c.extension && +(c.extension * 100).toFixed(1), perf3mPct: c.perf3m && +(c.perf3m * 100).toFixed(1),
        belowHigh52Pct: +(c.fromHigh52 * 100).toFixed(1), atr14: c.atr && +c.atr.toFixed(2), score: c.score, plan: c.plan,
      }))
      const trader = { equityUsd: +usage.tradingCapital.toFixed(2), riskPerTradePct: settings.risk_per_trade_pct, rewardRiskRatio: rr, maxOpenPositions: settings.max_open_positions, openPositions: usage.openCount, longOnly: true }
      const r = await fetchRanking(candidates, trader)
      setRank(r); save(RANK_KEY, r)
    } catch (e) { setError((e as Error).message) } finally { setBusy(null) }
  }

  const runButton = <button className="btn" disabled={busy != null} onClick={runScan}>{busy === 'scan' ? t('Scanning…') : t('Run scan')}</button>

  const filterFields: { k: keyof ScanFilters; label: string; step: string; scale?: number }[] = [
    { k: 'minPrice', label: t('Minimum price ($)'), step: '1' },
    { k: 'minAvgVolume', label: t('Minimum average volume'), step: '100000' },
    { k: 'minRelVolume', label: t('Minimum relative volume (×)'), step: '0.5' },
    { k: 'minCloseLocation', label: t('Close in top of range (%)'), step: '5', scale: 100 },
    { k: 'minChangePct', label: t('Minimum daily gain (%)'), step: '0.5', scale: 100 },
    { k: 'maxExtension', label: t('Max extension above 20-day (%)'), step: '5', scale: 100 },
  ]

  return (
    <div className="stack">

      <article className={`card${section ? ' res-section' : ''}`}>
        <div className="card-head">
          <div>
            <div className="card-title">{t('Strategy: momentum swing on stocks in play')}</div>
            {!section && <div className="subtle">{t('Run after the US close (23:00 Israel time). Uses end-of-day data.')}</div>}
          </div>
          <div className="btn-row">{runButton}</div>
        </div>
        <details className="res-rules">
          <summary>{t('Strategy rules')}</summary>
        <ul className="signals">
          <li className="bullish">{t('Unusual volume: at least {v}× the 50-day average, usually because of news', { v: filters.minRelVolume })}</li>
          <li className="bullish">{t('Closed near the high of the day and up on the day')}</li>
          <li className="bullish">{t('In an uptrend: above the 50- and 200-day averages, not over-extended')}</li>
          <li>{t('Entry: buy-stop just above the signal day high. Stop: under the signal day low (max 2×ATR). Target: your {rr} ratio. Size: {p}% risk.', { rr: ratio(rr), p: settings.risk_per_trade_pct })}</li>
        </ul>
        </details>
        <details className="filters">
          <summary>{t('Filter settings')}</summary>
          <div className="form-grid" style={{ marginTop: 12 }}>
            {filterFields.map(f => (
              <div className="field" key={f.k}>
                <label>{f.label}</label>
                <input type="number" inputMode="decimal" step={f.step} min="0"
                  value={String(+((filters[f.k] as number) * (f.scale ?? 1)).toFixed(4))}
                  onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) setFilter(f.k, (v / (f.scale ?? 1)) as never) }} />
              </div>
            ))}
            <label className="check"><input type="checkbox" checked={filters.requireUptrend} onChange={e => setFilter('requireUptrend', e.target.checked)} /> {t('Require uptrend (above 50- and 200-day)')}</label>
            <label className="check"><input type="checkbox" checked={filters.hideLeveraged} onChange={e => setFilter('hideLeveraged', e.target.checked)} /> {t('Hide leveraged and inverse ETFs')}</label>
            <div className="form-actions"><button type="button" className="btn secondary" onClick={() => { setFilters(DEFAULT_FILTERS); save(FILTERS_KEY, DEFAULT_FILTERS) }}>{t('Reset to defaults')}</button></div>
          </div>
        </details>
        {scan && <div className="subtle" style={{ marginTop: 10 }}>{t('Last scan {d} · {n} stocks checked · {p} passed', { d: at ? `\u2066${dateTime(at)}\u2069` : t('Fetch time unknown'), n: evaluated.length, p: passed.length })}</div>}
        {!scan && state.kind === 'failed' && <div className="risk-note danger" role="alert">{t('The scan could not be loaded. This is not the same as zero matches.')} {state.message && <span className="subtle"><bdi>{t(state.message)}</bdi></span>}</div>}
        {!scan && state.kind === 'not-run' && <EmptyStateScan kind="not-run" freshness={fresh} notRunText={t('Press Run scan to fetch end-of-day data and check the rules.')} />}
        {isDemo && !scan && <p className="subtle">{t('Not available in demo mode.')}</p>}
        {scan && filters.hideLeveraged && leveragedCount > 0 && <div className="subtle">{t('{n} leveraged ETFs hidden', { n: leveragedCount })}</div>}
        {scan && Object.keys(scan.errors).length > 0 && <div className="subtle">{t('Some data was unavailable: {list}', { list: Object.entries(scan.errors).map(([k, v]) => `${k} (${v})`).join(', ') })}</div>}
      </article>

      {/* With no scan the failed state above already carries the message. */}
      {error && state.kind !== 'failed' && <div className="risk-note danger" role="alert">{t(error)}</div>}

      {!section && <div className="risk-note"><Link to="/opportunities?src=scan">{t('The course strategy screens (SC Swing, day after, Bollinger, gap, SCM, SCR) are on the Strategy Scanner page →')}</Link></div>}

      {scan && (
        <section className="card res-hot">
          <div className="card-head">
            <div>
              <div className="card-title">{t('Hot stocks')}</div>
              <div className="subtle">{rank ? t('Stocks that passed every rule, in the order the AI ranking returned') : t('Stocks that passed every rule, ordered by the sort value (volume surge, close, 3-month trend, distance from the 52-week high, minus the RSI points above 80)')}</div>
            </div>
            <button className="btn" disabled={busy != null || passed.length === 0 || !showAmounts} onClick={runRank}>{busy === 'rank' ? t('Analyzing…') : rank ? t('Rank again with AI') : t('Rank with AI')}</button>
          </div>
          {!showAmounts && <p className="subtle">{t('No amounts are shown until the account data loads.')}</p>}
          {busy === 'rank' && <p className="subtle" role="status">{t('The analyst is checking the news behind each move. This can take up to a minute.')}</p>}
          {rank && <div className="risk-note"><b>{t('AI market note:')}</b> {rank.ranking.market_note}</div>}
          {state.kind === 'ready' && state.issue && passed.length > 0 && <EmptyStateScan kind={state.issue} freshness={fresh} missing={missing} />}
          {empty && empty !== 'not-run' ? (
            <EmptyStateScan kind={empty} freshness={fresh} missing={missing} action={empty === 'stale' ? runButton : undefined} />
          ) : (
            <div className="res-list">
              {ordered.map(c => {
                const ai = picks.get(c.symbol)
                const lev = detectLeverage(c.symbol, c.name)
                const levBase = lev && evaluated.find(x => x.symbol === lev.underlying)
                const levKids = evaluated.filter(x => x.symbol !== c.symbol && detectLeverage(x.symbol, names.get(x.symbol))?.underlying === c.symbol)
                const levels = validLevels(c.plan)
                const sized = levels && showAmounts ? planPosition({ direction: 'LONG', entry: levels.entry, stop: levels.stop, target: levels.target, equity: usage.tradingCapital, riskPct: settings.risk_per_trade_pct, fractional: settings.fractional_shares }) : null
                return (
                  <ResultCard
                    key={c.symbol}
                    symbol={c.symbol}
                    name={c.name}
                    tags={<>
                      {lev && <span className="lev-tag" title={t('Leveraged ETF')}>{t('{f} on {u}', { f: leverageLabel(lev), u: lev.underlying })}</span>}
                      {ai && <span className={`res-tag ai ${verdictBias[ai.verdict]}`}>{t(AI_VIEW[ai.verdict])}</span>}
                    </>}
                    price={{ value: c.price, changePct: c.changePct }}
                    status={checksStatus(c.checks)}
                    reason={t('Volume {rv} the 50-day average · {chg} on the day · closed at {loc} of the day’s range', { rv: na(times(c.relVolume)), chg: signedPct(c.changePct), loc: pct(c.closeLocation, 0) })}
                    freshness={freshness(c.date, now)}
                    sentAt={at}
                    sentLabel="fetched"
                    scenario={levels}
                    rr={levels ? c.plan!.rr : null}
                    noScenario={t('No levels: the rule could not compute a valid entry and stop from the signal day.')}
                    notice={(lev || levKids.length > 0) ? (
                      <div className="lev-note">
                        {lev && <>
                          {lev.factor < 0 ? t('Inverse ETF: it rises when {u} falls.', { u: lev.underlying }) + ' ' : ''}
                          {t('Leveraged ETF: it moves about {f} of {u} each day and resets daily, so it loses value when held through choppy days. Suited to short holds; trade the underlying for longer swings.', { f: leverageLabel(lev), u: lev.underlying })} <Term id="leveraged_etf" />
                          {levBase && ' ' + t('{u} itself is also in this scan, so this is the same move twice.', { u: lev.underlying })}
                        </>}
                        {levKids.length > 0 && <>{lev ? ' ' : ''}{t('Also in this scan as a leveraged ETF: {list}', { list: levKids.map(x => x.symbol).join(', ') })}</>}
                      </div>
                    ) : undefined}
                    actions={<>
                      {levels && <Link className="btn sm" to={`/?symbol=${c.symbol}&entry=${levels.entry}&stop=${levels.stop}&target=${levels.target}`}>{t('Send to trade planner')}</Link>}
                      {!watchlist.some(w => w.symbol === c.symbol) && <button className="btn sm secondary" onClick={() => addWatch({ symbol: c.symbol, company: c.name, note: t('Hot stocks scan {d}', { d: c.date }) }).catch(() => {})}>{t('Add to watchlist')}</button>}
                    </>}
                    details={<>
                      <dl className="res-metrics">
                        <div><dt><LabelTerm label="Rel. volume" /></dt><dd><bdi>{na(times(c.relVolume))}</bdi></dd></div>
                        <div><dt>{t('Avg volume')}</dt><dd><bdi>{na(compact(c.avgVolume))}</bdi></dd></div>
                        <div><dt><LabelTerm label="RSI" /></dt><dd><bdi>{c.rsi != null && Number.isFinite(c.rsi) ? c.rsi.toFixed(0) : t('Not enough history')}</bdi></dd></div>
                        <div><dt>{t('3M')}</dt><dd><bdi>{na(signedPct(c.perf3m, 1))}</bdi></dd></div>
                        <div><dt>{t('From 52w high')}</dt><dd><bdi>{signedPct(-c.fromHigh52, 1)}</bdi></dd></div>
                        <div><dt>{t('Sort value')}</dt><dd><bdi>{c.score}</bdi></dd></div>
                      </dl>
                      <p className="hint">{t('The sort value only orders the list: it adds the volume surge, the close location, the 3-month trend and the distance from the 52-week high, and subtracts the RSI points above 80. It is not a probability of profit.')}</p>
                      <ul className="check-list">{c.checks.map(x => <li key={x.key} className={x.pass ? 'positive' : 'negative'}><span aria-hidden="true">{x.pass ? '✓' : '✗'}</span> <span className="res-sr">{t(x.pass ? 'Met:' : 'Not met:')}</span> {t(x.key, { v: failValue(x.key, filters) })} <span className="subtle" dir="ltr">{x.value}</span></li>)}</ul>
                      {barsBySymbol.has(c.symbol) && <MiniChart bars={barsBySymbol.get(c.symbol)!} plan={levels ? c.plan : null} />}
                      {levels && sized?.ok && <p>{t('Position size:')} <b><bdi>{t('{n} shares', { n: qty(sized.quantity) })}</bdi></b> · {t('Risk:')} <b className="negative"><bdi>{money(sized.riskAmount)}</bdi></b></p>}
                      {ai && (
                        <div className="hot-ai">
                          <div className="subtle">{t('AI analysis, not a recommendation')}</div>
                          <div><b>{t('Why it moved:')}</b> {ai.why_moving}</div>
                          <div><b>{t('Assessment:')}</b> {ai.reason}</div>
                          <div><b>{t('Main risk:')}</b> {ai.risk}</div>
                        </div>
                      )}
                    </>}
                  />
                )
              })}
            </div>
          )}
          {rank && rank.sources.length > 0 && (
            <div className="ai-sources">
              <span className="subtle">{t('Sources:')}</span>
              {rank.sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noopener noreferrer">{s.title || s.url}</a>)}
            </div>
          )}
        </section>
      )}

      {scan && rejected.length > 0 && (
        <section className="card">
          <div className="card-head">
            <div><div className="card-title">{t('Did not pass')}</div><div className="subtle">{t('{n} stocks and the first rule each one failed', { n: rejected.length })}</div></div>
            <button className="btn sm secondary" aria-expanded={showRejected} onClick={() => setShowRejected(s => !s)}>{showRejected ? t('Hide') : t('Show')}</button>
          </div>
          {showRejected && (
            <ul className="res-rejects">
              {rejected.map(c => {
                const fail = c.checks.find(x => !x.pass)!
                const l = detectLeverage(c.symbol, c.name)
                return (
                  <li key={c.symbol}>
                    <div className="res-reject-id">
                      <Link to={`/analyze?s=${c.symbol}`} className="ticker" dir="ltr">{c.symbol}</Link>
                      {l && <span className="lev-tag">{t('{f} on {u}', { f: leverageLabel(l), u: l.underlying })}</span>}
                    </div>
                    <div className="res-reject-nums">
                      <span><bdi>{money(c.price)}</bdi></span>
                      <span className={c.changePct >= 0 ? 'positive' : 'negative'}><span aria-hidden="true">{c.changePct >= 0 ? '▲' : '▼'} </span><bdi>{signedPct(c.changePct)}</bdi></span>
                      <span>{t('Rel. volume')} <bdi>{na(times(c.relVolume))}</bdi></span>
                    </div>
                    <div className="res-reject-rule"><span aria-hidden="true">✗ </span>{t(fail.key, { v: failValue(fail.key, filters) })} <span className="subtle" dir="ltr">({fail.value})</span></div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}

      <div className="subtle">{t('Automated screen based on historical patterns; most breakouts fail and past results do not guarantee future ones. This is decision support, not investment advice.')}</div>
    </div>
  )
}

function failValue(key: string, f: ScanFilters): string {
  if (key.startsWith('Price')) return String(f.minPrice)
  if (key.startsWith('Average volume')) return f.minAvgVolume.toLocaleString()
  if (key.startsWith('Relative volume')) return String(f.minRelVolume)
  if (key.startsWith('Up at least')) return `${(f.minChangePct * 100).toFixed(1)}%`
  return ''
}

/** HotStocks as a section of another screen (/opportunities): `embedded` drops the page-level card titles and long
 * descriptions. The page route renders the default export. */
export function HotStocksResults({ embedded = true, onBusy }: { embedded?: boolean; onBusy?(busy: boolean): void }) {
  return <HotStocks section={embedded} onBusy={onBusy} />
}
/** Same as HotStocksResults with `embedded`. */
export const HotStocksSection = () => <HotStocksResults embedded />
