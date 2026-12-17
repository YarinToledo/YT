import { Link } from 'react-router-dom'
import { useLang } from '../../lib/i18n'
import { ltr, pct, px, signedMoney, signedPct } from '../../lib/format'
import { isDemo, unconfiguredDeploy } from '../../lib/data'
import { tradeStats } from '../../lib/calc'
import { canShowAccountData } from '../../lib/loadState'
import { useStore } from '../../lib/store'
import { systemStatus, type Mark } from '../../lib/systemStatus'
import { clockLabel } from '../../lib/watchView'
import { useWatchQuotes } from '../../pages/MarketWatch'
import { useSystemBeat } from '../SystemStatus'
import { useTodayPlan } from '../TodayPlanTable'

const LEAD = "Today's plan."
const MANY = '{n} opportunities.'
const ONE = 'One opportunity.'
const NONE = 'No opportunities yet.'
const LOADING = 'Loading the plan…'
const SECTION = '01 / Today'
const PRICES = 'Prices'
const PRICES_AT = 'Prices · {time}'
const NO_PRICES = 'No live prices in demo mode'
const NUMBERS = 'Today in numbers'
const PLANS = 'Plans today'
const SYSTEM = 'System'
const NET = 'Net P&L, closed trades'
const NOT_LOADED = 'Not loaded'
const TICKET = 'Today · {day}'
const NOT_ADVICE = 'Rule check from the lessons, not a recommendation'
const WORD: Record<HeroStatus, string> = { ok: 'Working', warn: 'Needs a look', unknown: 'Not checked', demo: 'Demo', loading: 'Checking…' }

/** Every English key the hero shows (Hebrew in redesign-he.ts, or already in the app). */
export const HERO_KEYS: readonly string[] = [LEAD, MANY, ONE, NONE, LOADING, SECTION, PRICES, PRICES_AT, NO_PRICES, NUMBERS, PLANS, SYSTEM, NET,
  NOT_LOADED, TICKET, NOT_ADVICE, ...Object.values(WORD), 'No price', 'Trades opened today', 'Win rate', 'Open the full plan', "Today's trading plan"]

export type HeroStatus = Mark | 'demo' | 'loading'
export interface HeroQuote { symbol: string; price: number | null; changePct: number | null }
export interface HeroProps {
  day: string | null
  /** Rows in today's plan; null while it loads. */
  count: number | null
  /** null in demo mode: there are no prices to show. */
  quotes: HeroQuote[] | null
  quoteTime: string | null
  stats: { plans: number | null; tradesToday: number | null; status: HeroStatus; net: number | null; winRate: number | null }
}

/** The second headline line. `n` is set when the number is shown apart, in the accent colour. */
export function headline(count: number | null): { key: string; n: number | null } {
  if (count == null) return { key: LOADING, n: null }
  if (count === 0) return { key: NONE, n: null }
  if (count === 1) return { key: ONE, n: null }
  return { key: MANY, n: count }
}

export const statusWord = (s: HeroStatus) => WORD[s]

const MARK = '\u0000'
const dash = '—'

/** The home page's opening: the day's headline, index prices on the left, today's numbers on the right, and the stage
 * for the central 3D element (a placeholder until it arrives). Data is the app's own; nothing here is invented. */
export function HomeHeroView({ day, count, quotes, quoteTime, stats }: HeroProps) {
  const { t, lang } = useLang()
  const dir = lang === 'he' ? 'rtl' : 'ltr'
  const h = headline(count)
  const [before, after] = h.n == null ? [t(h.key), null] : t(h.key, { n: MARK }).split(MARK)
  const rows: [string, string][] = [
    [PLANS, stats.plans == null ? dash : ltr(String(stats.plans))],
    ['Trades opened today', stats.tradesToday == null ? dash : ltr(String(stats.tradesToday))],
    [NET, stats.net == null ? t(NOT_LOADED) : signedMoney(stats.net)],
    ['Win rate', stats.winRate == null || !isFinite(stats.winRate) ? t(NOT_LOADED) : pct(stats.winRate, 0)],
  ]
  return (
    <section className="ttt-hero" aria-labelledby="ttt-hero-title">
      <div className="ttt-hero-grid">
        <aside className="ttt-side ttt-side-prices" dir={dir} aria-label={t(PRICES)}>
          <p className="ttt-label">{quoteTime ? t(PRICES_AT, { time: ltr(quoteTime) }) : t(PRICES)}</p>
          {quotes == null ? <p className="ttt-mono-note">{t(NO_PRICES)}</p> : (
            <ul className="ttt-ticks">
              {quotes.map(q => (
                <li key={q.symbol}>
                  <b dir="ltr">{q.symbol}</b>
                  <span className="ttt-px">{q.price == null ? t('No price') : px(q.price)}</span>
                  {q.price != null && q.changePct != null && <span className={q.changePct >= 0 ? 'ttt-up' : 'ttt-down'}>{signedPct(q.changePct / 100)}</span>}
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div className="ttt-stage" aria-hidden="true">
          <span className="ttt-orb" />
          <span className="ttt-blob b1" /><span className="ttt-blob b2" /><span className="ttt-blob b3" /><span className="ttt-blob b4" />
        </div>
        <aside className="ttt-side ttt-side-stats" dir={dir} aria-label={t(NUMBERS)}>
          <p className="ttt-label">{t(NUMBERS)}</p>
          <dl className="ttt-stats">
            {rows.map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}
            <div><dt>{t(SYSTEM)}</dt><dd className={`ttt-sys ${stats.status}`}>{t(WORD[stats.status])}</dd></div>
          </dl>
        </aside>
      </div>
      <div className="ttt-hero-copy" dir={dir}>
        <p className="ttt-label">{t(SECTION)}{day && <> · {ltr(day)}</>}</p>
        <h2 id="ttt-hero-title" className="ttt-display">
          <span>{t(LEAD)}</span>
          <span>{after == null ? before : <>{before}<em className="ttt-accent">{ltr(String(h.n))}</em>{after}</>}</span>
        </h2>
        <p className="ttt-mono-note">{t(NOT_ADVICE)}</p>
      </div>
      <Link className="ttt-ticket" to="/plan" dir={dir}>
        <span className="ttt-ticket-text">
          <small>{day ? t(TICKET, { day: ltr(day) }) : t("Today's trading plan")}</small>
          <b>{t('Open the full plan')}</b>
        </span>
        <span className="ttt-barcode" aria-hidden="true" />
      </Link>
    </section>
  )
}

export default function HomeHero() {
  const store = useStore()
  const { view } = useTodayPlan()
  const watch = useWatchQuotes('SPY,QQQ,IWM')
  const { beat, now, loaded, checkFailed, lastCheck } = useSystemBeat()
  const model = systemStatus({ beat, loaded, now, demo: isDemo, unconfigured: unconfiguredDeploy, checkFailed, lastCheck })
  const status: HeroStatus = model.kind === 'status' ? model.summary.mark : model.kind
  const account = canShowAccountData(store)
  const s = account ? tradeStats(store.trades) : null
  const at = Object.values(watch.quotes).reduce<number | null>((m, q) => (q.at != null && (m == null || q.at > m) ? q.at : m), null)
  const quotes = watch.demo ? null : ['SPY', 'QQQ', 'IWM'].map(symbol => {
    const q = watch.quotes[symbol]
    return { symbol, price: q?.price ?? null, changePct: q?.changePct ?? null }
  })
  return <HomeHeroView
    day={view?.day ?? null}
    count={view ? view.rows.length : null}
    quotes={quotes}
    quoteTime={at == null || watch.demo ? null : clockLabel(at, watch.now)}
    stats={{ plans: view ? view.rows.length : null, tradesToday: view?.tradesToday ?? null, status, net: s ? s.net : null, winRate: s && s.closed > 0 ? s.winRate : null }} />
}
