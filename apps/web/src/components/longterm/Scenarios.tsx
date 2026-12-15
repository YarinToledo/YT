import { money, num2, signedPct, times } from '../../lib/format'
import { useT } from '../../lib/i18n'
import type { LtSustain, ValueResult } from '../../lib/ltTypes'
import { BASIS_TEXT, G_FROM_TEXT, SCENARIO_LABEL, SCENARIO_TEXT as X, scenarios, type RevenueHistory } from '../../lib/ltScenarios'

/** Bear / base / bull next to the course calculator (lib/ltScenarios, research's spec). Information only. */
export default function Scenarios({ value, price, hist, bearDelta, sust }: { value: ValueResult; price: number; hist: RevenueHistory | null | undefined; bearDelta: number; sust?: LtSustain | null }) {
  const t = useT()
  const s = scenarios(value, price, hist, { bearDelta, sust })
  const pc = (x: number) => signedPct(x / 100, 1)
  const gp = (x: number) => signedPct(x, 1)
  const basis = s.hist?.basis ? t(BASIS_TEXT[s.hist.basis]) : ''
  const gap = s.hist ? num2((value.g - s.hist.g) * 100, 1) : ''
  return (
    <section className="lt-scenarios" aria-label={t(X.title)}>
      <h4>{t(X.title)}</h4>
      {s.hist ? <p className="subtle">{t(X.histLine, { g: gp(s.hist.g), basis })}</p> : <p className="subtle">{t(X.noHist)}</p>}
      {s.gAbove && s.hist && (
        <p className="warning">{t(X.above, { x: gap, basis })}{s.hist.basis === '1y' && <> {t(X.oneYear)}</>}</p>
      )}
      <div className="table-scroll">
        <table className="lt-tri lt-sens">
          <thead><tr><th scope="col">{t(X.g)} · {t(X.exitPe)}</th><th scope="col" className="num">{t(X.fair)}</th><th scope="col" className="num">{t(X.margin)}</th><th scope="col" className="num">{t(X.annual)}</th></tr></thead>
          <tbody>
            {s.rows.map(r => (
              <tr key={r.key} className={`scn-${r.key}`}>
                <th scope="row">
                  {t(SCENARIO_LABEL[r.key])}
                  <span className="scn-in">{gp(r.g)} {t(G_FROM_TEXT[r.gFrom])} · {times(r.multiple)}</span>
                  {r.aboveSust && s.sust && <span className="scn-sust">⚠️ {t(s.sust.kind === 'max' ? X.aboveSustMax : X.aboveSust, { b: gp(s.sust.v) })}</span>}
                </th>
                <td className="num">{money(r.fair)}</td>
                <td className="num">{pc(r.marginPct)}</td>
                <td className="num">{pc(r.annualPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">{t(s.bearPeKept ? X.noteBearKept : X.noteBear, { d: num2(bearDelta, 0) })} {t(X.note)}</p>
    </section>
  )
}
