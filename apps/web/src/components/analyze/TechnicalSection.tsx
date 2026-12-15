import { Fragment, useMemo, type ReactNode } from 'react'
import { LabelTerm } from '../Term'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { planPosition } from '../../lib/calc'
import { canShowAccountData } from '../../lib/loadState'
import { longScenario, technicals, type Bias } from '../../lib/indicators'
import { weeklyBars } from '../../lib/desk'
import { money, num2, qty, ratio, signedPct } from '../../lib/format'
import type { MarketData } from '../../lib/market'
import { Missing } from './Section'

const BIAS_TEXT: Record<Bias, string> = { bullish: 'Bullish', bearish: 'Bearish', neutral: 'Neutral' }
const BIAS_MARK: Record<Bias, string> = { bullish: '▲', bearish: '▼', neutral: '•' }

/** Section 7: daily and weekly indicators computed from the price history, and the long scenario from the same
 * calculation as before (stop under the nearest support or 2×ATR, target at the minimum reward:risk). */
export default function TechnicalSection({ data }: { data: MarketData }) {
  const t = useT()
  const store = useStore()
  const { settings, usage } = store
  const showAmounts = canShowAccountData(store)
  const tech = useMemo(() => technicals(data.bars), [data])
  const weekly = useMemo(() => { try { return weeklyBars(data.bars) } catch { return [] } }, [data])
  const weekTech = useMemo(() => technicals(weekly), [weekly])
  const scenario = tech ? longScenario(tech, settings.min_reward_risk > 0 ? settings.min_reward_risk : 2) : null
  const sized = scenario && showAmounts ? planPosition({ direction: 'LONG', entry: scenario.entry, stop: scenario.stop, target: scenario.target, equity: usage.tradingCapital, riskPct: settings.risk_per_trade_pct, fractional: settings.fractional_shares }) : null

  if (!tech) return <p className="az-empty-line">{t('Not enough price history for technical analysis.')}</p>
  const short = 'Not enough history'
  const v = (n: number | null | undefined, f: (x: number) => string = money): ReactNode => (n == null || !Number.isFinite(n) ? <Missing reason={short} /> : <bdi>{f(n)}</bdi>)
  const rows: [string, ReactNode][] = [
    ['Trend', t(tech.trend === 'up' ? 'Uptrend' : tech.trend === 'down' ? 'Downtrend' : 'Sideways')],
    ['20-day average', v(tech.sma20)],
    ['50-day average', v(tech.sma50)],
    ['200-day average', v(tech.sma200)],
    ['RSI (14)', v(tech.rsi, x => num2(x, 0))],
    ['MACD', tech.macd ? <bdi>{`${num2(tech.macd.macd)} / ${num2(tech.macd.signal)}`}</bdi> : <Missing reason={short} />],
    ['ATR (14) · daily range', v(tech.atr)],
    ['Nearest support', v(tech.support)],
    ['Nearest resistance', v(tech.resistance)],
    ['52-week range', tech.low52 != null && tech.high52 != null ? <bdi>{`${money(tech.low52)} – ${money(tech.high52)}`}</bdi> : <Missing reason={short} />],
  ]
  const perf: [string, number | null][] = [[t('1M'), tech.perf.m1], [t('3M'), tech.perf.m3], [t('6M'), tech.perf.m6], [t('1Y'), tech.perf.y1]]
  return (
    <div className="az-tech">
      <div className="az-sub-head">
        <h3 className="az-sub-title">{t('Daily')}</h3>
        <span className={`bias ${tech.bias}`}><span aria-hidden="true">{BIAS_MARK[tech.bias]} </span>{t(BIAS_TEXT[tech.bias])}</span>
      </div>
      <p className="subtle">{t('Daily bars · computed from price history')}</p>
      <div className="perf-row">
        {perf.map(([k, p]) => <div key={k}><span>{k}</span>{p == null ? <Missing reason={short} short /> : <b className={`az-num ${p > 0 ? 'positive' : p < 0 ? 'negative' : ''}`}><bdi>{signedPct(p, 1)}</bdi></b>}</div>)}
      </div>
      <dl className="kv az-kv">{rows.map(([k, val]) => <Fragment key={k}><dt><LabelTerm label={k} /></dt><dd className="az-num">{val}</dd></Fragment>)}</dl>
      <ul className="signals">{tech.signals.map((s, i) => <li key={i} className={s.bias}>{t(s.key, s.vars)}</li>)}</ul>

      <div className="az-sub-head"><h3 className="az-sub-title">{t('Weekly technical analysis')}</h3></div>
      <p className="subtle">{t('Completed prior weeks only; the current week is excluded.')} {weekly.length > 0 && t('Last included session: {d}', { d: `⁦${weekly[weekly.length - 1].date}⁩` })}</p>
      {weekTech ? <dl className="kv az-kv">
        <dt><LabelTerm label="20-week average" /></dt><dd className="az-num">{v(weekTech.sma20)}</dd>
        <dt><LabelTerm label="50-week average" /></dt><dd className="az-num">{v(weekTech.sma50)}</dd>
        <dt><LabelTerm label="RSI (14)" /></dt><dd className="az-num">{v(weekTech.rsi, x => num2(x, 1))}</dd>
        <dt><LabelTerm label="MACD (12/26/9)" /></dt><dd className="az-num">{weekTech.macd ? <bdi>{`${num2(weekTech.macd.macd)} / ${num2(weekTech.macd.signal)}`}</bdi> : <Missing reason={short} />}</dd>
        <dt><LabelTerm label="Nearest support" /></dt><dd className="az-num">{v(weekTech.support)}</dd>
        <dt><LabelTerm label="Nearest resistance" /></dt><dd className="az-num">{v(weekTech.resistance)}</dd>
      </dl> : <p className="az-empty-line">{t('At least 30 completed weekly bars are needed; unavailable indicators are left blank.')}</p>}

      {scenario && (
        <div className="az-scenario">
          <div className="az-sub-head"><h3 className="az-sub-title">{t('Calculated long scenario')}</h3></div>
          <p className="subtle">{t('Stop under nearest support (or 2×ATR) · target at your {rr} ratio · risk {p}% of short-term capital', { rr: ratio(scenario.rr), p: settings.risk_per_trade_pct })}</p>
          <div className="perf-row">
            <div><span>{t('Entry')}</span><b className="az-num"><bdi>{money(scenario.entry)}</bdi></b></div>
            <div><span>{t('Stop loss')}</span><b className="az-num"><bdi>{money(scenario.stop)}</bdi></b></div>
            <div><span>{t('Target')}</span><b className="az-num"><bdi>{money(scenario.target)}</bdi></b></div>
            <div><span>{t('R:R')}</span><b className="az-num"><bdi>{ratio(scenario.rr)}</bdi></b></div>
            {sized?.ok && <div><span>{t('Position size:')}</span><b>{t('{n} shares', { n: qty(sized.quantity) })}</b></div>}
            {sized?.ok && <div><span>{t('Risk:')}</span><b className="az-num"><bdi>{money(sized.riskAmount)}</bdi></b></div>}
          </div>
          {!showAmounts && <p className="subtle">{t('No amounts are shown until the account data loads.')}</p>}
          <p className="hint">{t('A calculation from the price history, not an order or a recommendation.')}</p>
          {scenario.resistanceInWay != null && <div className="warning"><span aria-hidden="true">! </span>{t('Resistance at {v} sits before the target; price has to break it.', { v: money(scenario.resistanceInWay) })}</div>}
          {tech.bias === 'bearish' && <div className="warning"><span aria-hidden="true">! </span>{t('The technical picture is bearish. A long trade here goes against the trend.')}</div>}
          <div className="btn-row">
            <Link className="btn secondary" style={{ textDecoration: 'none' }} to={`/?symbol=${encodeURIComponent(data.symbol)}&entry=${scenario.entry}&stop=${scenario.stop}&target=${scenario.target}`}>{t('Send to trade planner')}</Link>
          </div>
        </div>
      )}
    </div>
  )
}
