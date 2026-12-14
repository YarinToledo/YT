import { money, pct } from '../../lib/format'
import { useT } from '../../lib/i18n'
import { CONTRACT_SIZE } from '../../lib/ltOptions'
import { deltaExposure, type DeltaInput } from '../../lib/ltDelta'

/** A signed amount as one left-to-right isolate (U+2066 … U+2069) with a real minus sign (U+2212), so a Hebrew line
 * cannot move the sign to the far end ("120- מניות"); a word joiner (U+2060) keeps a narrow screen from breaking the
 * line between the sign and the amount. */
const ISO = /[\u2066-\u2069]/g
const signed = (x: number, body: (abs: number) => string) => `\u2066${x < 0 ? '\u2212\u2060' : ''}${body(Math.abs(x))}\u2069`
const shares = (x: number) => signed(x, a => Math.round(a).toLocaleString('en-US'))
const dollars = (x: number) => signed(x, a => money(a).replace(ISO, ''))
const share = (x: number) => signed(x, a => pct(a / 100, 1).replace(ISO, ''))

/** The option's stock-equivalent exposure under the call card's results; nothing when the delta is empty. Beside it, the
 * premium paid as a share of the same base, so the two percents are not confused. */
export default function DeltaExposure({ x, premium = null }: { x: DeltaInput; premium?: number | null }) {
  const t = useT()
  const e = deltaExposure(x)
  if (!e) return null
  const premPct = premium != null && premium > 0 && x.portfolio > 0 ? (premium * CONTRACT_SIZE * x.contracts / x.portfolio) * 100 : null
  return (
    <div className="lt-delta">
      <div className="lt-tiles">
        <div className="lt-tile">
          <span>{t('Stock-equivalent exposure')}</span>
          <b>{t('{n} shares · {d}', { n: shares(e.shares), d: dollars(e.dollars) })}</b>
          {e.pctOfPortfolio != null && <span>{t('Exposure = {p} of the portfolio base ({base})', { p: share(e.pctOfPortfolio), base: money(x.portfolio) })}</span>}
          {e.pctOfPortfolio != null && premPct != null && <span>{t('Premium paid = {q} of the base', { q: share(premPct) })}</span>}
        </div>
      </div>
      <p className="hint">{t('Delta × 100 × contracts × stock price. A call moves like this many shares, so its real exposure is larger than the premium paid (Damodaran). Information only.')}</p>
    </div>
  )
}
