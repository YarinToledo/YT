import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useStore } from '../lib/store'
import { canShowAccountData } from '../lib/loadState'
import { useT } from '../lib/i18n'
import { planPosition } from '../lib/calc'
import { money, qty } from '../lib/format'
import { entryGuide } from '../lib/entryGuide'
import { triggerLevels } from '../lib/entryCalc'
import { fetchCatalyst, type CatalystResult } from '../lib/market'
import { STRATEGY_TAG, type StrategyHit } from '../lib/strategyScan'
import { isDemo } from '../lib/data'
import type { OpeningCandles } from '../lib/alerts'

const CACHE = 'tradepilot-catalyst'
const readCache = (): Record<string, CatalystResult> => { try { return JSON.parse(localStorage.getItem(CACHE) ?? '{}') } catch { return {} } }
function writeCache(k: string, v: CatalystResult) {
  try {
    const all = readCache(); all[k] = v
    const keys = Object.keys(all); for (const old of keys.slice(0, Math.max(0, keys.length - 60))) delete all[old]
    localStorage.setItem(CACHE, JSON.stringify(all))
  } catch { /* storage full or blocked: keep it in memory only */ }
}

const KIND: Record<string, string> = {
  earnings: 'Earnings', guidance: 'Guidance', fda_clinical: 'FDA / clinical', contract_partnership: 'Contract / partnership',
  merger_acquisition: 'Merger / acquisition', product: 'Product', analyst: 'Analyst', offering_dilution: 'Offering / dilution',
  reverse_split: 'Reverse split', sector_or_market: 'Sector / market move', promotion: 'Promotion', no_news: 'No news', other: 'Other',
}

/** "How to enter" for one scan result: the lesson's steps, a trigger-candle calculator and an on-demand news check. */
/** Amounts here come from the account settings and equity, which are placeholders until the account data loads. */
export default function EntryGuide(props: { hit: StrategyHit; opening?: { day: string; candles: OpeningCandles } | null }) {
  const t = useT()
  if (!canShowAccountData(useStore())) return <p className="subtle">{t('No amounts are shown until the account data loads.')}</p>
  return <Guide {...props} />
}

function Guide({ hit, opening }: { hit: StrategyHit; opening?: { day: string; candles: OpeningCandles } | null }) {
  const t = useT()
  const { settings, usage } = useStore()
  const g = entryGuide(hit)
  const [open, setOpen] = useState(false)
  // The worker's first 30 minutes of the session after the signal (IBKR): fills the day-after calculator.
  const live = opening && opening.day > hit.date ? opening.candles : null
  const auto = g.calc?.candle === 'First 30-minute candle' ? live?.first30 ?? null : null
  const [hi, setHi] = useState(auto ? String(auto.high) : '')
  const [lo, setLo] = useState(auto ? String(auto.low) : '')
  const [rr, setRr] = useState(g.calc?.rr ?? 2)
  const key = `${hit.symbol}|${hit.signalDate ?? hit.date}`
  const [news, setNews] = useState<CatalystResult | null>(() => readCache()[key] ?? null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const lv = g.calc ? triggerLevels(Number(hi), Number(lo), rr, 0.01, g.calc.minStop) : null
  const sized = lv ? planPosition({ direction: 'LONG', entry: lv.entry, stop: lv.stop, target: lv.target, equity: usage.tradingCapital, riskPct: settings.risk_per_trade_pct, fractional: settings.fractional_shares }) : null

  async function check() {
    setBusy(true); setErr(null)
    try {
      const r = await fetchCatalyst(hit.symbol, hit.signalDate ?? hit.date, hit.movePct != null ? Math.round(hit.movePct * 10) / 10 : null)
      setNews(r); writeCache(key, r)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  const tone = (v: string) => (v === 'yes' ? 'ok' : v === 'no' ? 'warn' : 'muted')

  return (
    <div className="entry-guide">
      <button className="btn sm secondary" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? t('Hide entry guide') : t('How to enter')}</button>
      {open && <div className="entry-body">
        <p className={g.mode === 'expired' ? 'warning' : 'hint'}>{t(g.mode === 'plan' ? 'Orders can be placed before the session.' : g.mode === 'trigger' ? 'Entry levels come from a candle in the next session.' : g.mode === 'review' ? 'Same-day strategy: the entry window of the signal session has passed. Use this for review or the next time it appears.' : 'Entry window closed.')}</p>
        {g.steps.length > 0 && <ol className="entry-steps">{g.steps.map((s, i) => <li key={i}>{t(s.key, s.vars)}</li>)}</ol>}
        {g.open.map((s, i) => <p key={i} className="subtle">{t('Not in the lesson:')} {t(s.key, s.vars)}</p>)}

        {live && opening && (
          <p className="hint">{t('IBKR, session {d}: open {o} · first 30 minutes {l}–{h}', { d: opening.day, o: money(live.first5.open), l: money((live.first30 ?? live.first5).low), h: money((live.first30 ?? live.first5).high) })}
            {hit.strategy === 'bollinger' && hit.refs.lower != null && <> · {t(live.first5.open < hit.refs.lower ? 'opened below the lower band' : 'did not open below the lower band')}</>}
            {hit.strategy === 'scSwing' && hit.levels && <> · {t((live.first30 ?? live.first5).high >= hit.levels.entry ? 'the trigger was touched' : 'the trigger was not touched yet')}</>}
          </p>
        )}
        {g.calc && g.mode !== 'expired' && (
          <div className="entry-calc">
            <div className="ai-sub">{t('Calculator: {c}', { c: t(g.calc.candle) })}{auto && <span className="sweep-best">{t('filled from IBKR')}</span>}</div>
            <div className="entry-calc-row">
              <label>{t('Candle high')}<input inputMode="decimal" dir="ltr" value={hi} onChange={e => setHi(e.target.value)} placeholder="0.00" /></label>
              <label>{t('Candle low')}<input inputMode="decimal" dir="ltr" value={lo} onChange={e => setLo(e.target.value)} placeholder="0.00" /></label>
              <label>{t('Target')}<select value={rr} onChange={e => setRr(Number(e.target.value))}>{g.calc.rrOptions.map(x => <option key={x} value={x}>{x}R</option>)}</select></label>
            </div>
            {lv ? (
              <div className="perf-row">
                <div><span>{t('Entry (buy-stop)')}</span><b>{money(lv.entry)}</b></div>
                <div><span>{t('Stop loss')}</span><b className="negative">{money(lv.stop)}</b></div>
                <div><span>{t('Target')} ({rr}R)</span><b className="positive">{money(lv.target)}</b></div>
                {sized && 'quantity' in sized && sized.ok && <div><span>{t('Size at {p}% risk', { p: settings.risk_per_trade_pct })}</span><b>{qty(sized.quantity)}</b></div>}
              </div>
            ) : (hi || lo) ? <p className="subtle">{t('Enter a high above the low.')}</p> : null}
            {g.calc.minStop > 0 && <p className="hint">{t('The stop is widened to at least {c}¢ below the entry, per the lesson.', { c: Math.round(g.calc.minStop * 100) })}</p>}
            {lv && <Link className="btn sm" style={{ textDecoration: 'none' }} to={`/?symbol=${hit.symbol}&entry=${lv.entry}&stop=${lv.stop}&target=${lv.target}&setup=${encodeURIComponent(STRATEGY_TAG[hit.strategy])}`}>{t('Send to trade planner')}</Link>}
          </div>
        )}

        <div className="entry-news">
          <div className="ai-sub">{t('News behind the move')}</div>
          {!news && <p className="hint">{t('The scanner cannot tell whether real news drove the move. This asks Claude to search the web for the {d} move (a paid call, about 10–30¢).', { d: hit.signalDate ?? hit.date })}</p>}
          {!isDemo && <button className="btn sm secondary" disabled={busy} onClick={check}>{busy ? t('Searching news…') : news ? t('Check again') : t('Check news')}</button>}
          {isDemo && <p className="subtle">{t('Not available in demo mode.')}</p>}
          {err && <p className="risk-note danger">{err}</p>}
          {news && <div className="news-result">
            <div className="top10-chips">
              <span className={`top10-chip ${tone(news.check.found)}`}>{t('News found')}: {t(news.check.found)}</span>
              <span className={`top10-chip ${tone(news.check.significant)}`}>{t('Significant')}: {t(news.check.significant)}</span>
              <span className="top10-chip muted">{t(KIND[news.check.kind] ?? news.check.kind)}</span>
            </div>
            {news.check.headline && <p><b>{news.check.headline}</b>{news.check.news_date && <span className="subtle"> · {news.check.news_date}</span>}</p>}
            {news.check.summary_he && <p>{news.check.summary_he}</p>}
            {news.check.reason_he && <p className="subtle">{news.check.reason_he}</p>}
            {news.check.red_flags_he.length > 0 && <ul className="check-list">{news.check.red_flags_he.map((f, i) => <li key={i} className="negative">⚠ {f}</li>)}</ul>}
            {news.sources.length > 0 && <ul className="sources">{news.sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener" dir="ltr">{s.title || s.url}</a></li>)}</ul>}
            <p className="subtle">{t('Checked {at} by AI search; verify the sources yourself.', { at: new Date(news.generatedAt).toLocaleString() })}</p>
          </div>}
        </div>
      </div>}
    </div>
  )
}
