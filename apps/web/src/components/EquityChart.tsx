import { useId, useMemo, useRef, useState } from 'react'
import { useT } from '../lib/i18n'
import { equityCurve, missingExitTrades } from '../lib/calc'
import { money, shortDate, signedMoney } from '../lib/format'
import { useStore } from '../lib/store'

const W = 700, H = 230, PAD_T = 20, PAD_B = 20

/** Keys this chart emits (Hebrew in portfolio-he.ts). */
export const EQUITY_CHART_KEYS = Object.freeze({
  title: 'Cumulative realized P&L',
  sub: 'Closed trades by close date · {n}-day change {v}',
  capital: 'Net deposited capital {d} · equity {e}',
  flowsNote: 'Deposits and withdrawals change the capital, not this line: they are not profit.',
  missing: 'Not including {n} closed trades without an exit price',
  flowDay: 'deposit/withdrawal {v}',
  base: 'no profit',
  aria: 'Cumulative realized P&L over the last {n} days, from {a} to {b}',
  days: '{n}D',
  explore: 'Explore daily values',
  date: 'Chart date',
})

/** Performance chart: cumulative realized market P&L (closed trades, by close date). Deposits and withdrawals are cash
 * flows, not performance, so they never move the line (UX review §4.1); the net deposited capital and the equity are
 * shown beside it as text, and a day with a cash flow is marked on the axis. */
export default function EquityChart({ days: initialDays = 30, adjustable = false, compact = false }: { days?: number; adjustable?: boolean; compact?: boolean }) {
  const areaId = useId()
  const [range, setRange] = useState(initialDays)
  const days = adjustable ? range : initialDays
  const { settings, trades, cashFlows } = useStore()
  const t = useT()
  const pts = useMemo(() => equityCurve(settings, trades, days, new Date(), cashFlows), [settings, trades, days, cashFlows])
  const missing = useMemo(() => missingExitTrades(trades).length, [trades])
  const [hover, setHover] = useState<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  const vals = pts.map(p => p.pnl)
  let lo = Math.min(...vals, 0)
  let hi = Math.max(...vals, 0)
  if (hi - lo < 1) { lo -= 10; hi += 10 }
  const pad = (hi - lo) * 0.12
  lo -= pad; hi += pad
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (v: number) => PAD_T + (1 - (v - lo) / (hi - lo)) * (H - PAD_T - PAD_B)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.pnl).toFixed(1)}`).join(' ')
  const baseY = y(0)
  const area = `${line} L${W} ${baseY} L0 ${baseY}Z`
  const labelIdx = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(f * (pts.length - 1)))
  const first = vals[0], last = vals[vals.length - 1]
  const lastPt = pts[pts.length - 1]
  const selectedIndex = Math.min(selected ?? pts.length - 1, pts.length - 1)
  const selectedPoint = pts[selectedIndex]
  const selectedValue = `${shortDate(selectedPoint.date)} · ${signedMoney(selectedPoint.pnl)}`
  // Days on which the net deposited capital changed (a deposit or a withdrawal is dated that day).
  const flowOn = (i: number) => (i > 0 ? pts[i].netDeposited - pts[i - 1].netDeposited : 0)
  const flowDays = pts.map((_, i) => i).filter(i => Math.abs(flowOn(i)) > 1e-9)

  function onMove(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect()
    const i = Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1))
    setHover(Math.max(0, Math.min(pts.length - 1, i)))
  }

  return (
    <article className={compact ? 'ttt-home-chart' : 'card'}>
      <div className="card-head">
        <div>
          <div className="card-title">{t(EQUITY_CHART_KEYS.title)}</div>
          <div className="subtle">{t(EQUITY_CHART_KEYS.sub, { n: days, v: signedMoney(last - first) })}</div>
          {!compact && <div className="subtle">{t(EQUITY_CHART_KEYS.capital, { d: money(lastPt.netDeposited), e: money(lastPt.equity) })}</div>}
        </div>
        {adjustable ? <div className="portfolio-ranges">
          {[7, 30, 90, 365].map(n => <button key={n} type="button" aria-pressed={days === n} onClick={() => {
            setHover(null)
            setSelected(null)
            setRange(n)
          }}>{t(EQUITY_CHART_KEYS.days, { n })}</button>)}
        </div> : !compact && <span className="subtle">{t(EQUITY_CHART_KEYS.days, { n: days })}</span>}
      </div>
      <div className="chart-wrap" ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t(EQUITY_CHART_KEYS.aria, { n: days, a: signedMoney(first), b: signedMoney(last) })}>
          <defs>
            <linearGradient id={areaId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#b87aef" stopOpacity=".24" />
              <stop offset="100%" stopColor="#b87aef" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="chart-grid" d={`M0 ${PAD_T}H${W} M0 ${(H - PAD_B + PAD_T) / 2}H${W} M0 ${H - PAD_B}H${W}`} />
          <path className="chart-base" d={`M0 ${baseY}H${W}`} />
          <path d={area} fill={`url(#${areaId})`} />
          <path className="chart-line" d={line} />
          {flowDays.map(i => <path key={i} className="chart-base" d={`M${x(i)} ${H - PAD_B - 8}V${H - PAD_B}`} />)}
        </svg>
        <span className="chart-y" style={{ top: `${(baseY / H) * 100}%` }}>{`${money(0)} · ${t(EQUITY_CHART_KEYS.base)}`}</span>
        {hover != null && (
          <>
            <div className="chart-cursor" style={{ left: `${(hover / (pts.length - 1)) * 100}%` }} />
            <div className="chart-tip" style={{ left: `${Math.min(88, Math.max(12, (hover / (pts.length - 1)) * 100))}%` }}>
              {shortDate(pts[hover].date)} · <b>{signedMoney(pts[hover].pnl)}</b>
              {Math.abs(flowOn(hover)) > 1e-9 && <> · {t(EQUITY_CHART_KEYS.flowDay, { v: signedMoney(flowOn(hover)) })}</>}
            </div>
          </>
        )}
      </div>
      <div className="chart-labels">{labelIdx.map(i => <span key={i}>{shortDate(pts[i].date).toUpperCase()}</span>)}</div>
      <details className="equity-explore">
        <summary>{t(EQUITY_CHART_KEYS.explore)}</summary>
        <label>
          {t(EQUITY_CHART_KEYS.date)}
          <input type="range" dir="ltr" min={0} max={pts.length - 1} value={selectedIndex}
            aria-valuetext={selectedValue} onChange={event => setSelected(event.currentTarget.valueAsNumber)} />
        </label>
        <output><bdi>{selectedValue}</bdi>{Math.abs(flowOn(selectedIndex)) > 1e-9 &&
          <> · {t(EQUITY_CHART_KEYS.flowDay, { v: signedMoney(flowOn(selectedIndex)) })}</>}</output>
      </details>
      {(!compact || missing > 0) && <p className="hint">{!compact && t(EQUITY_CHART_KEYS.flowsNote)}{missing > 0 && <>{!compact && ' · '}<span className="warn">{t(EQUITY_CHART_KEYS.missing, { n: missing })}</span></>}</p>}
    </article>
  )
}
