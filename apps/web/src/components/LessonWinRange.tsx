import { useT } from '../lib/i18n'
import { EXAMPLE_N, LESSON_NO_N, wilson } from '../lib/wilson'
import WinRange, { rangeText } from './WinRange'

/** A lesson's win rate in the scanner with its 95% Wilson range (in-product.md gap 6; damodaran-additions-spec §ד):
 * with the lesson's n, the range and n as in the analytics; without one, the fixed "n not known" line with the range
 * at n = 20, 50 and 100. Information only. */
export default function LessonWinRange({ p, n }: { p: number; n: number | null }) {
  const t = useT()
  const pct = `⁦${Math.round(p * 100)}%⁩`
  if (n != null) return <span className="lesson-wr">{t('Lesson: {p}', { p: pct })} · <WinRange p={p} n={n} /></span>
  const [a, b, c] = EXAMPLE_N.map(k => { const r = wilson(p, k)!; return rangeText(r.lo, r.hi) })
  return <span className="lesson-wr">{t('Lesson: {p}', { p: pct })} · <span className="wr-range small">{t(LESSON_NO_N, { a, b, c })}</span></span>
}
