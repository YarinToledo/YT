import { money, signedPct, times } from '../../lib/format'
import { useT } from '../../lib/i18n'
import type { ValueResult } from '../../lib/ltTypes'
import { BASIS_TEXT, G_GAP_PTS, SCENARIO_LABEL, SCENARIO_TEXT as X, scenarios, type RevenueHistory } from '../../lib/ltScenarios'

/** Bear / base / bull next to the course calculator (lib/ltScenarios). Information only. */
export default function Scenarios({ value, price, hist }: { value: ValueResult; price: number; hist: RevenueHistory | null | undefined }) {
  const t = useT()
  const s = scenarios(value, price, hist)
  const pc = (x: number) => signedPct(x / 100, 1)
  const gp = (x: number) => signedPct(x, 1)
  const basis = s.hist?.basis ? t(BASIS_TEXT[s.hist.basis]) : ''
  return (
    <section className="lt-scenarios" aria-label={t(X.title)}>
      <h4>{t(X.title)}</h4>
      {s.hist ? <p className="subtle">{t(X.histLine, { g: gp(s.hist.g), basis })}</p> : <p className="subtle">{t(X.noHist)}</p>}
      {s.gAbove && s.hist && <p className="warning">{t(X.above, { g: gp(value.g), n: G_GAP_PTS, h: gp(s.hist.g), basis })}</p>}
      <div className="table-scroll">
        <table className="lt-tri lt-sens">
          <thead><tr><th scope="col">{t(X.g)} · {t(X.exitPe)}</th><th scope="col" className="num">{t(X.fair)}</th><th scope="col" className="num">{t(X.margin)}</th><th scope="col" className="num">{t(X.annual)}</th></tr></thead>
          <tbody>
            {s.rows.map(r => (
              <tr key={r.key} className={`scn-${r.key}`}>
                <th scope="row">
                  {t(SCENARIO_LABEL[r.key])}
                  <span className="scn-in">{gp(r.g)} {t(X[r.gFrom])} · {times(r.multiple)}</span>
                </th>
                <td className="num">{money(r.fair)}</td>
                <td className="num">{pc(r.marginPct)}</td>
                <td className="num">{pc(r.annualPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">{t(X.note)}</p>
    </section>
  )
}
