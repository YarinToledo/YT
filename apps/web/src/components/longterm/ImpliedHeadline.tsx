import { signedPct } from '../../lib/format'
import { useT } from '../../lib/i18n'
import type { ValueOutcome } from '../../lib/ltValue'

const LABEL = 'Implied %/year at today’s price'
const RANGE = '{a} to {b} across the exit multiples'
const NOTE = 'Price return over five years from the course calculator below: EPS grows at g, the stock ends at the exit P/E. Information only, not a forecast; no dividends.'
const NONE = 'Not computed: the course calculator below is missing an input.'

/** The English keys this line shows, for the Hebrew test. */
export const IMPLIED_KEYS: readonly string[] = [LABEL, RANGE, NOTE, NONE]

/** One headline line in the stock's card (site goal 3, in the manner of a projected annual return): the course
 * calculator's implied %/year at today's price, the same middle number as its tile, with the range across the exit
 * multiples. Display only: it reads the calculator's result and adds no rule. */
export default function ImpliedHeadline({ outcome }: { outcome: ValueOutcome | null }) {
  const t = useT()
  const pc = (x: number) => signedPct(x / 100, 1)
  if (!outcome?.ok) {
    return (
      <div className="lt-implied">
        <span className="lt-implied-label">{t(LABEL)}</span>
        <p className="hint">{t(NONE)}</p>
      </div>
    )
  }
  const v = outcome.value.annualPct
  const [a, b] = [v.low, v.high].sort((x, y) => x - y)
  return (
    <div className="lt-implied">
      <span className="lt-implied-label">{t(LABEL)}</span>
      <b className="lt-implied-num" dir="ltr">{pc(v.mid)}</b>
      <span className="lt-implied-range">{t(RANGE, { a: pc(a), b: pc(b) })}</span>
      <p className="hint">{t(NOTE)}</p>
    </div>
  )
}
