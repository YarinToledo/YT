import { signedPct } from '../../lib/format'
import { useT } from '../../lib/i18n'
import type { CheckAt } from '../../lib/ltCriteria'
import { reverseDcf } from '../../lib/ltReverse'
import { BASIS_TEXT, type RevenueHistory } from '../../lib/ltScenarios'
import type { LtSustain } from '../../lib/ltTypes'
import type { ValueOutcome } from '../../lib/ltValue'
import Term from '../Term'

const LABEL = 'Growth implied by today’s price'
const PER = 'a year for {y} years · analysts: {a}'
const RANGE = '{a} to {b} across the exit multiples'
const AT_MIN = 'Growth needed for a {m} margin: {g}'
const INFO = 'Information only'
const NOTE = 'The EPS growth at which today’s price is exactly fair in the course calculator, with the exit multiple and r held fixed. One input solved, the rest held fixed (Damodaran). Information only: not from the lessons, not a forecast.'
const SUST = 'The price already assumes growth above what the company can fund ({b}).'
const SUST_MAX = 'The price already assumes growth above the upper bound of what the company can fund ({b}).'
const HIST = 'The price assumes growth above the revenue history ({h}, {basis}).'
const HIST_NO_BASIS = 'The price assumes growth above the revenue history ({h}).'
const FALL = 'The price assumes falling earnings.'
const ABOVE = 'above 100%'
const UNDEFINED = 'not defined'

/** The English keys this block shows, for the Hebrew test (RANGE is ImpliedHeadline's, already translated). */
export const REVERSE_KEYS: readonly string[] = [LABEL, PER, AT_MIN, INFO, NOTE, SUST, SUST_MAX, HIST, HIST_NO_BASIS, FALL, ABOVE, UNDEFINED]

/** A growth as shown: above 100% and at or below −100% are words (spec §5), else a signed percent. The words sit in a
 * first-strong isolate (U+2068…U+2069): inside the number's dir="ltr" and inside a Hebrew line they keep their own
 * order ("מעל 100%" stays whole). */
export function gText(x: number, t: (k: string) => string): string {
  if (x > 1) return `\u2068${t(ABOVE)}\u2069`
  if (!(x > -1)) return `\u2068${t(UNDEFINED)}\u2069`
  return signedPct(x, 1)
}

/** Under ImpliedHeadline: the growth today's price implies (g₀), next to the analysts' g, and the growth the 40% margin
 * needs (g₄₀). No exit P/E line (it waits for decision B2), no colour on g₀ and no "cheap" or "expensive". Not shown
 * when the calculator cannot run: ImpliedHeadline already says what is missing. */
export default function ReverseDcf({ outcome, price, minMarginPct, checkAt, sust, hist }: {
  outcome: ValueOutcome | null; price: number | null | undefined; minMarginPct: number; checkAt: CheckAt; sust?: LtSustain | null; hist?: RevenueHistory | null
}) {
  const t = useT()
  if (!outcome?.ok || price == null || !(price > 0)) return null
  const v = outcome.value
  const r = reverseDcf(v, price, { minMarginPct, checkAt, sust, hist })
  if (!r) return null
  const g = (x: number) => gText(x, t)
  const [a, b] = [r.g0.low, r.g0.high].sort((x, y) => x - y)
  const flags: [string, string][] = []
  if (r.aboveSust) flags.push(['⚠️', t(r.aboveSust.kind === 'max' ? SUST_MAX : SUST, { b: signedPct(r.aboveSust.v, 1) })])
  if (r.aboveHist) flags.push(['⚠️', r.aboveHist.basis ? t(HIST, { h: signedPct(r.aboveHist.g, 1), basis: t(BASIS_TEXT[r.aboveHist.basis]) }) : t(HIST_NO_BASIS, { h: signedPct(r.aboveHist.g, 1) })])
  if (r.belowZero) flags.push(['ℹ️', t(FALL)])
  return (
    <div className="lt-implied lt-reverse">
      <span className="lt-implied-label"><Term id="implied_growth">{t(LABEL)}</Term> <span className="lt-info-chip">{t(INFO)}</span></span>
      <b className="lt-implied-num" dir="ltr">{g(r.g0[checkAt])}</b>
      <span className="lt-implied-range">{t(PER, { y: `⁦${v.years}⁩`, a: signedPct(r.analysts, 1) })}</span>
      {a !== b && <span className="lt-implied-range">{t(RANGE, { a: g(a), b: g(b) })}</span>}
      <span className="lt-reverse-sub">{t(AT_MIN, { m: `⁦${minMarginPct}%⁩`, g: g(r.gAtMin) })}</span>
      {flags.length > 0 && <ul className="lt-reverse-flags">{flags.map(([mark, text]) => <li key={text}><span aria-hidden="true">{mark} </span>{text}</li>)}</ul>}
      <p className="hint">{t(NOTE)}</p>
    </div>
  )
}
