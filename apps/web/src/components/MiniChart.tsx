import type { Bar } from '../lib/indicators'
import { useT } from '../lib/i18n'

/** Plan lines. A missing or null stop/target is not drawn (e.g. a limit plan whose stop is set at the fill day's close). */
interface Plan { entry: number; stop?: number | null; target?: number | null }
/** Optional names for the plan lines (default: the short E / S / T). */
export interface PlanLineLabels { entry?: string; stop?: string; target?: string }

/** Small candle chart (default: daily, last ~3 months) with the trade plan's entry, stop and target lines.
 * `label` replaces the chart's accessible name (e.g. for 5-minute bars); `labels` names the plan lines. */
export default function MiniChart({ bars, plan, days = 60, label, labels }: { bars: Bar[]; plan?: Plan | null; days?: number; label?: string; labels?: PlanLineLabels }) {
  const t = useT()
  const data = bars.slice(-days)
  if (data.length < 2) return null
  const W = 600, H = 220, padR = 118, padY = 10
  const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v) && v > 0
  const levels = plan ? [plan.entry, plan.stop, plan.target].filter(ok) : []
  const lo = Math.min(...data.map(b => b.low), ...levels)
  const hi = Math.max(...data.map(b => b.high), ...levels)
  const span = hi - lo || 1
  const y = (v: number) => padY + (1 - (v - lo) / span) * (H - 2 * padY)
  const step = (W - padR) / data.length
  const bw = Math.max(1.5, step * 0.62)

  const line = (v: number, cls: string, label: string) => (
    <g className={`mc-level ${cls}`}>
      <line x1={0} x2={W - padR} y1={y(v)} y2={y(v)} />
      <text x={W - padR + 6} y={y(v) + 5}>{label} {v.toFixed(2)}</text>
    </g>
  )

  return (
    <svg className="mini-chart" viewBox={`0 0 ${W} ${H}`} role="img"
      aria-label={label ?? t('Daily chart, last {n} sessions', { n: data.length })}>
      {data.map((b, i) => {
        const x = i * step + step / 2
        const up = b.close >= b.open
        const top = y(Math.max(b.open, b.close)), bot = y(Math.min(b.open, b.close))
        return (
          <g key={b.date} className={up ? 'mc-up' : 'mc-down'}>
            <line x1={x} x2={x} y1={y(b.high)} y2={y(b.low)} />
            <rect x={x - bw / 2} y={top} width={bw} height={Math.max(1, bot - top)} />
          </g>
        )
      })}
      {plan && ok(plan.target) && line(plan.target, 'target', labels?.target ?? t('T'))}
      {plan && ok(plan.entry) && line(plan.entry, 'entry', labels?.entry ?? t('E'))}
      {plan && ok(plan.stop) && line(plan.stop, 'stop', labels?.stop ?? t('S'))}
    </svg>
  )
}
