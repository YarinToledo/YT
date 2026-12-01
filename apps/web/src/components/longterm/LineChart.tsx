import { useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import { shortDate } from '../../lib/format'

export interface LineSeries { key: string; label: string; values: (number | null)[]; cls: string }

const W = 700, H = 240, PAD_T = 16, PAD_B = 16

/** Small multi-line chart in an inline SVG. Always left to right (dates run left to right in both languages).
 * `fmt` formats a value for the axis, the legend and the hover read-out. */
export default function LineChart({ days, series, fmt, zero = 0, label }: { days: string[]; series: LineSeries[]; fmt: (n: number) => string; zero?: number | null; label: string }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number | null>(null)
  const n = days.length
  if (n < 2) return <p className="subtle">{t('Not enough closes to draw a chart yet.')}</p>

  const vals = series.flatMap(s => s.values.filter((v): v is number => v != null && Number.isFinite(v)))
  let lo = Math.min(...vals, zero ?? Infinity), hi = Math.max(...vals, zero ?? -Infinity)
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1 }
  if (hi - lo < 1e-9) { lo -= 1; hi += 1 }
  const pad = (hi - lo) * 0.08
  lo -= pad; hi += pad
  const x = (i: number) => (i / (n - 1)) * W
  const y = (v: number) => PAD_T + (1 - (v - lo) / (hi - lo)) * (H - PAD_T - PAD_B)
  const path = (vs: (number | null)[]) => {
    let d = '', pen = false
    vs.forEach((v, i) => {
      if (v == null || !Number.isFinite(v)) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)} `
      pen = true
    })
    return d.trim()
  }
  const last = (vs: (number | null)[]) => { for (let i = vs.length - 1; i >= 0; i--) if (vs[i] != null) return vs[i]; return null }
  const at = hover ?? n - 1

  function onMove(e: React.PointerEvent) {
    const r = ref.current?.getBoundingClientRect()
    if (!r || r.width <= 0) return
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))))
  }

  return (
    <div className="lt-chart" dir="ltr">
      <div className="chart-wrap lt-chart-wrap" ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label}>
          <path className="chart-grid" d={`M0 ${PAD_T}H${W} M0 ${(H - PAD_B + PAD_T) / 2}H${W} M0 ${H - PAD_B}H${W}`} />
          {zero != null && <path className="chart-base" d={`M0 ${y(zero).toFixed(1)}H${W}`} />}
          {series.map(s => <path key={s.key} className={`lt-line ${s.cls}`} d={path(s.values)} />)}
          {hover != null && <path className="lt-cursor" d={`M${x(hover).toFixed(1)} 0V${H}`} />}
        </svg>
        <span className="lt-chart-y lt-chart-y-top">{fmt(hi - pad)}</span>
        <span className="lt-chart-y lt-chart-y-bottom">{fmt(lo + pad)}</span>
      </div>
      <div className="chart-labels"><span>{shortDate(`${days[0]}T12:00:00Z`)}</span><span>{shortDate(`${days[n - 1]}T12:00:00Z`)}</span></div>
      <div className="legend lt-legend">
        <span className="lt-legend-day">{days[at]}</span>
        {series.map(s => { const v = hover != null ? s.values[at] : last(s.values); return <span key={s.key}><i className={`lt-swatch ${s.cls}`} />{s.label} <b>{v == null ? '—' : fmt(v)}</b></span> })}
      </div>
    </div>
  )
}
