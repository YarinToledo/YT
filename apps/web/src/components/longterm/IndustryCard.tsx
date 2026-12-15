import { useState } from 'react'
import { money, signedPct, times } from '../../lib/format'
import { useT } from '../../lib/i18n'
import { FIN_TEXT, INDUSTRY_TEXT as X, NORM_WHY_TEXT, industryView, justifiedView, type JustifiedView } from '../../lib/ltIndustryView'
import type { LtIndustry, Num, ValueResult } from '../../lib/ltTypes'
import { fairValue } from '../../lib/ltValue'

/** Industry tags in the stock tab (damodaran-additions-spec §ב): bank / insurance with ROE, P/BV and a justified
 * P/BV (only with a typed ke, never a default), and the cyclical tag with a normalized EPS. Information only. */
/** The justified P/BV cell: the value, or why there is none (no ke typed, ke ≤ g, not a number). */
export function JustifiedCell({ just }: { just: JustifiedView }) {
  const t = useT()
  if (just.kind === 'value') return <>{times(just.x, 2)}</>
  return <span className="subtle">{t(just.kind === 'low' ? X.keLow : just.kind === 'bad' ? X.keBad : X.keHint)}</span>
}

export default function IndustryCard({ ind, manualCyclical, cap, cur, flags = [], value }: { ind: LtIndustry | null; manualCyclical: boolean | null | undefined; cap: Num; cur: string | null; flags?: readonly string[]; value: ValueResult | null }) {
  const t = useT()
  const [ke, setKe] = useState('')
  if (!ind) return null
  const v = industryView(ind, manualCyclical, cap, cur, flags)
  if (!v.fin && !v.cyc.cyclical && !v.manualOff) return null
  const p1 = (x: Num) => signedPct(x, 1)
  const g = value?.g ?? null
  const just = justifiedView(v.roe, g, ke)
  const norm = v.norm
  return (
    <article className="card lt-industry">
      <h3 className="card-title">{t(X.title)}</h3>
      <p className="lt-ind-tags">
        {v.fin && <span className="lt-ind-tag">{t(FIN_TEXT[v.fin])}</span>}
        {v.cyc.cyclical && <span className="lt-ind-tag">{t(X.cyclical)} <span className="subtle">· {t(v.cyc.src === 'manual' ? X.byHand : X.byIndustry)}</span></span>}
        {v.manualOff && <span className="lt-ind-tag subtle">{t(X.manualOff)}</span>}
      </p>
      {v.bankLike && (
        <>
          <dl className="kv lt-kv">
            <dt>{t(X.roe)}</dt><dd>{p1(v.roe)}</dd>
            <dt>{t(X.roeAvg)}</dt><dd>{p1(v.roeAvg)}{v.roeAvgN > 0 && <span className="subtle"> · {t(X.roeYears, { n: v.roeAvgN })}</span>}</dd>
            <dt>{t(X.pbv)}</dt><dd>{v.pbvWhy ? <span className="subtle">{t(v.pbvWhy === 'adr' ? X.pbvAdr : X.pbvCur)}</span> : times(v.pbv, 2)}</dd>
            <dt>{t(X.pbvJust)} <span className="subtle" dir="ltr">{X.pbvJustF}</span></dt>
            <dd><JustifiedCell just={just} /></dd>
            <dt>{t(X.tier1)}</dt><dd className="subtle">{t(X.tier1Na)}</dd>
          </dl>
          <div className="field lt-ind-ke">
            <label htmlFor="lt-ind-ke">{t(X.ke)}</label>
            <input id="lt-ind-ke" dir="ltr" inputMode="decimal" value={ke} onChange={e => setKe(e.target.value)} />
          </div>
          <p className="hint">{t(X.finNote)}</p>
        </>
      )}
      {norm && (norm.shown ? (
        <>
          <p>
            <span className="subtle">{t(X.epsNorm)}:</span> <b>{money(norm.eps)}</b>{' '}
            <span className="subtle">({t(X.epsNormHow, { m: p1(norm.nmAvg), n: norm.n })})</span>
          </p>
          {value && (
            <p>
              <span className="subtle">{t(X.valueAtNorm)}:</span> <b>{money(fairValue(norm.eps, value.g, value.wacc, value.multiple.mid, value.years))}</b>{' '}
              <span className="subtle">({times(value.multiple.mid)})</span>
            </p>
          )}
          <p className="hint">{value && <>{t(X.valueAtNormHow)} </>}{t(X.noRule)}</p>
        </>
      ) : <p className="subtle">{t(X.epsNorm)}: {t(NORM_WHY_TEXT[norm.why])}</p>)}
    </article>
  )
}
