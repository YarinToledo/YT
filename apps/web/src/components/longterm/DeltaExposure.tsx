import { money, num2, pct } from '../../lib/format'
import { useT } from '../../lib/i18n'
import { deltaExposure, type DeltaInput } from '../../lib/ltDelta'

/** The option's stock-equivalent exposure under the call card's results; nothing when the delta is empty. */
export default function DeltaExposure({ x }: { x: DeltaInput }) {
  const t = useT()
  const e = deltaExposure(x)
  if (!e) return null
  return (
    <div className="lt-delta">
      <div className="lt-tiles">
        <div className="lt-tile">
          <span>{t('Stock-equivalent exposure')}</span>
          <b>{t('{n} shares · {d}', { n: num2(e.shares, 0), d: money(e.dollars) })}</b>
          {e.pctOfPortfolio != null && <span>{t('{p} of the portfolio', { p: pct(e.pctOfPortfolio / 100, 1) })}</span>}
        </div>
      </div>
      <p className="hint">{t('Delta × 100 × contracts × stock price. A call moves like this many shares, so its real exposure is larger than the premium paid (Damodaran). Information only.')}</p>
    </div>
  )
}
