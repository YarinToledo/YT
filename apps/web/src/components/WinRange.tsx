import { useT } from '../lib/i18n'
import { SMALL_SAMPLE, wilson } from '../lib/wilson'

/** The whole range as one left-to-right isolate (U+2066 … U+2069). Two separate isolates with a dash between them are
 * laid out right to left inside a Hebrew line, which shows "69%–42%"; one isolate keeps "42%–69%" in order. */
export const rangeText = (lo: number, hi: number) => `⁦${Math.round(lo * 100)}%–${Math.round(hi * 100)}%⁩`

/** The 95% Wilson range under a win rate: "range 42%–69% · n=50"; grey and marked "small sample" below 20 trades;
 * "no sample" at n = 0. `n` is the win rate's own denominator (decided trades). Information only. */
export default function WinRange({ p, n }: { p: number | null | undefined; n: number }) {
  const t = useT()
  const r = wilson(p, n)
  if (!r) return <span className="wr-range none">{t('no sample')}</span>
  const small = n < SMALL_SAMPLE
  return (
    <span className={`wr-range${small ? ' small' : ''}`} title={t('95% range of the win rate (Wilson). Past trades; it does not predict the next ones.')}>
      {t('range {range} · n={n}', { range: rangeText(r.lo, r.hi), n })}
      {small && <> · {t('small sample')}</>}
    </span>
  )
}
