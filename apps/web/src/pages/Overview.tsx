import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PortfolioSummary, { AccountDataUnavailable } from '../components/PortfolioSummary'
import Top10Card from '../components/Top10Card'
import CashFlowsCard from '../components/CashFlowsCard'
import { useT } from '../lib/i18n'
import EquityChart from '../components/EquityChart'
import RiskPanel from '../components/RiskPanel'
import PositionsTable from '../components/PositionsTable'
import TradePlanner from '../components/TradePlanner'
import ActivityFeed from '../components/ActivityFeed'
import { tradeStats } from '../lib/calc'
import { money, pct, signedMoney, tone } from '../lib/format'
import { useStore } from '../lib/store'
import { canShowAccountData } from '../lib/loadState'

export function MetricCards() {
  const store = useStore()
  if (!canShowAccountData(store)) return <AccountDataUnavailable />
  return <MetricCardsLoaded />
}

function MetricCardsLoaded() {
  const { settings, trades, usage, capital } = useStore()
  const t = useT()
  const s = tradeStats(trades)
  const ret = s.net / capital
  return (
    <section className="grid metrics">
      <article className="card"><div className="metric-label">{t('Portfolio equity')}</div><div className="metric-value">{money(usage.equity)}</div><div className="metric-foot">{t('Started at {v}', { v: money(settings.starting_capital) })}</div></article>
      <article className="card"><div className="metric-label">{t('Total P&L')}</div><div className={`metric-value ${tone(s.net)}`}>{signedMoney(s.net)}</div><div className="metric-foot">{t('{v} return · realized', { v: pct(ret) })}</div></article>
      <article className="card"><div className="metric-label">{t('Win rate')}</div><div className="metric-value">{pct(s.winRate, 0)}</div><div className="metric-foot">{t('{w}W · {l}L · {c} closed', { w: s.wins, l: s.losses, c: s.closed })}</div></article>
      <article className="card"><div className="metric-label">{t('Open positions')}</div><div className={`metric-value ${usage.positionsFull ? 'warn' : ''}`}>{String(usage.openCount).padStart(2, '0')}</div><div className="metric-foot">{t('Maximum {n} positions', { n: settings.max_open_positions })}</div></article>
    </section>
  )
}

export default function Overview() {
  const store = useStore()
  // Before a successful load the store holds placeholders (starting capital 1,000, no trades):
  // show the "not loaded" card instead of any account total, chart, risk panel or cash-flow card.
  if (!canShowAccountData(store)) return <><AccountDataUnavailable /><Top10Card /></>
  return <OverviewLoaded />
}

function OverviewLoaded() {
  const { trades } = useStore()
  const t = useT()
  const planner = useRef<HTMLElement>(null)
  // A trade sent from the scanner (?symbol=…) must land on an open planner, not inside a collapsed section.
  const [params] = useSearchParams()
  const [deep, setDeep] = useState(() => params.has('symbol'))
  useEffect(() => { if (params.has('symbol')) setDeep(true) }, [params])
  const active = trades
    .filter(x => x.status === 'OPEN' || x.status === 'PLANNED')
    .sort((a, b) => (a.status === b.status ? 0 : a.status === 'OPEN' ? -1 : 1))
  return (
    <>
      <PortfolioSummary />
      <CashFlowsCard />
      <Top10Card />
      <details className="deep-analysis" open={deep} onToggle={e => setDeep((e.currentTarget as HTMLDetailsElement).open)}><summary>{t('Advanced trading tools')}</summary>
      <section className="grid main-grid"><EquityChart /><RiskPanel /></section>
      <PositionsTable
        title={t('Open Positions')}
        subtitle={t('Open and planned trades · manual entry')}
        trades={active}
        action={<button className="btn" onClick={() => planner.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>{t('＋ New trade')}</button>}
      />
      <section className="grid bottom-grid">
        <TradePlanner ref={planner} />
        <ActivityFeed />
      </section>
      </details>
    </>
  )
}
