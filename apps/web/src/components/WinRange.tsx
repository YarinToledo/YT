import { pct } from '../lib/format'
import { useT } from '../lib/i18n'
import { SMALL_SAMPLE, wilson } from '../lib/wilson'

/** A whole percent, isolated left-to-right in Hebrew (pct), so "42%–69%" keeps its order in a Hebrew line. */
const p0 = (x: number) => pct(x, 0)

/** The 95% Wilson range under a win rate: "range 42%–69% · n=50"; grey and marked "small sample" below 20 trades;
 * "no sample" at n = 0. `n` is the win rate's own denominator (decided trades). Information only. */
export default function WinRange({ p, n }: { p: number | null | undefined; n: number }) {
  const t = useT()
  const r = wilson(p, n)
  if (!r) return <span className="wr-range none">{t('no sample')}</span>
  const small = n < SMALL_SAMPLE
  return (
    <span className={`wr-range${small ? ' small' : ''}`} title={t('95% range of the win rate (Wilson). Past trades; it does not predict the next ones.')}>
      {t('range {lo}–{hi} · n={n}', { lo: p0(r.lo), hi: p0(r.hi), n })}
      {small && <> · {t('small sample')}</>}
    </span>
  )
}
