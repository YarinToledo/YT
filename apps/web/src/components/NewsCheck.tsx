import { useCallback, useState } from 'react'
import { useT } from '../lib/i18n'
import { fetchCatalyst, type CatalystResult } from '../lib/market'

/** Results are shared with the scanner's entry guide (same storage key and `SYMBOL|date` keys), so a move checked
 * there is not paid for again here. */
const CACHE = 'tradepilot-catalyst'
const readCache = (): Record<string, CatalystResult> => { try { return JSON.parse(localStorage.getItem(CACHE) ?? '{}') ?? {} } catch { return {} } }
function writeCache(k: string, v: CatalystResult) {
  try {
    const all = readCache(); all[k] = v
    const keys = Object.keys(all); for (const old of keys.slice(0, Math.max(0, keys.length - 60))) delete all[old]
    localStorage.setItem(CACHE, JSON.stringify(all))
  } catch { /* storage full or blocked: keep it in memory only */ }
}

/** "I checked the news" marks, per plan key, in this browser only (a viewer convenience, never sent anywhere). */
const CHECKED = 'tradepilot-news-checked'
const readChecked = (): Record<string, number> => {
  try { const v = JSON.parse(localStorage.getItem(CHECKED) ?? '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} } catch { return {} }
}

/** Whether the user ticked "I checked the news" for this plan. The mark only changes how the manual news check is
 * shown; it never changes the rule's grade (manual checks never block). */
export function useNewsChecked(planKey: string): [boolean, (v: boolean) => void] {
  const [checked, setState] = useState(() => readChecked()[planKey] != null)
  const set = useCallback((v: boolean) => {
    setState(v)
    try {
      const all = readChecked()
      if (v) all[planKey] = Date.now(); else delete all[planKey]
      // keep the newest 200 marks
      const keys = Object.keys(all).sort((a, b) => all[a] - all[b])
      for (const old of keys.slice(0, Math.max(0, keys.length - 200))) delete all[old]
      localStorage.setItem(CHECKED, JSON.stringify(all))
    } catch { /* storage blocked: the mark lasts for this visit */ }
  }, [planKey])
  return [checked, set]
}

const tk = (key: string) => key
const KIND: Record<string, string> = {
  earnings: tk('Earnings'), guidance: tk('Guidance'), fda_clinical: tk('FDA / clinical'), contract_partnership: tk('Contract / partnership'),
  merger_acquisition: tk('Merger / acquisition'), product: tk('Product'), analyst: tk('Analyst'), offering_dilution: tk('Offering / dilution'),
  reverse_split: tk('Reverse split'), sector_or_market: tk('Sector / market move'), promotion: tk('Promotion'), no_news: tk('No news'), other: tk('Other'),
}

/** On-demand news check for one plan (the existing paid `fetchCatalyst`: Claude with web search, about 10–30¢). It runs
 * only when tapped and returns facts with source links; it is not a recommendation. Offered for the rules whose lesson
 * asks for real news behind the move (Gap, Day After, Reversal, Spring). */
export default function NewsCheck({ symbol, date, movePct, checked, onChecked, demo }: {
  symbol: string
  /** ET day of the move the news should explain (the big day for Day After, the plan day otherwise). */
  date: string
  /** The move in percent (e.g. 6.5), when known. */
  movePct: number | null
  checked: boolean
  onChecked(v: boolean): void
  demo: boolean
}) {
  const t = useT()
  const key = `${symbol}|${date}`
  const [news, setNews] = useState<CatalystResult | null>(() => readCache()[key] ?? null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  async function check() {
    setBusy(true); setErr(null)
    try {
      const r = await fetchCatalyst(symbol, date, movePct != null && Number.isFinite(movePct) ? Math.round(movePct * 10) / 10 : null)
      setNews(r); writeCache(key, r)
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const tone = (v: string) => (v === 'yes' ? 'ok' : v === 'no' ? 'warn' : 'muted')

  return (
    <div className="plan-news">
      <div className="plan-sub">{t('News behind the move')}</div>
      {!news && <p className="hint">{t('The rules cannot tell whether real news drove the move. This asks Claude to search the web for news on {d} (a paid call, about 10–30¢).', { d: date })}</p>}
      {demo
        ? <p className="subtle">{t('Not available in demo mode.')}</p>
        : <button type="button" className="btn secondary plan-btn" disabled={busy} onClick={check}>{busy ? t('Searching news…') : news ? t('Check again') : t('Check news (paid, about 10–30¢)')}</button>}
      {err && <p className="risk-note danger">{err}</p>}
      {news && <div className="news-result">
        <div className="top10-chips">
          <span className={`top10-chip ${tone(news.check.found)}`}>{t('News found')}: {t(news.check.found)}</span>
          <span className={`top10-chip ${tone(news.check.significant)}`}>{t('Significant')}: {t(news.check.significant)}</span>
          <span className="top10-chip muted">{t(KIND[news.check.kind] ?? news.check.kind)}</span>
        </div>
        {news.check.headline && <p><b>{news.check.headline}</b>{news.check.news_date && <span className="subtle"> · <span dir="ltr">{news.check.news_date}</span></span>}</p>}
        {news.check.summary_he && <p>{news.check.summary_he}</p>}
        {news.check.reason_he && <p className="subtle">{news.check.reason_he}</p>}
        {news.check.red_flags_he.length > 0 && <ul className="check-list">{news.check.red_flags_he.map((f, i) => <li key={i} className="negative">⚠ {f}</li>)}</ul>}
        {news.sources.length > 0 && <ul className="sources">{news.sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener" dir="ltr">{s.title || s.url}</a></li>)}</ul>}
        <p className="subtle">{t('Checked {at} by AI search; verify the sources yourself.', { at: new Date(news.generatedAt).toLocaleString() })}</p>
      </div>}
      <label className="check plan-check-toggle">
        <input type="checkbox" checked={checked} onChange={e => onChecked(e.target.checked)} />
        {t('I checked the news')}
      </label>
    </div>
  )
}
