import { useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import { tradingTrades } from '../lib/calc'
import { useT } from '../lib/i18n'
import { pct, rMult, tone } from '../lib/format'
import Explain from './Explain'
import { filterTrades, NO_FILTER, setupsInUse, targetSweep, type SweepFilter } from '../lib/sweep'
import WinRange from './WinRange'

const MIN_SAMPLE = 20

/** Target sweep from the strategy lessons: win rate and R per trade at fixed targets of 1R–5R, per strategy. */
export default function TargetSweepCard() {
  const t = useT()
  const all = useStore().trades
  const trades = useMemo(() => tradingTrades(all), [all])
  const [f, setF] = useState<SweepFilter>(NO_FILTER)
  const setups = useMemo(() => setupsInUse(trades), [trades])
  const s = useMemo(() => targetSweep(filterTrades(trades, f)), [trades, f])
  const set = <K extends keyof SweepFilter>(k: K, v: SweepFilter[K]) => setF(x => ({ ...x, [k]: v }))

  return (
    <section className="card table-card sweep-card">
      <div className="card-head">
        <div>
          <div className="card-title">{t('Target sweep')}</div>
          <Explain><p className="subtle">{t('What your closed trades would have made with one fixed target for all of them, as in the strategy lessons. A trade counts at the target if its best price got there, otherwise at its end-of-day result.')}</p></Explain>
        </div>
      </div>
      <div className="sweep-filters">
        <label className="target-select">{t('Strategy')}
          <select value={f.setup} onChange={e => set('setup', e.target.value)}>
            <option value="ALL">{t('All strategies')}</option>
            {setups.map(k => <option key={k} value={k}>{t(k)}</option>)}
            <option value="UNTAGGED">{t('Untagged')}</option>
          </select>
        </label>
        <label className="target-select">{t('Direction')}
          <select value={f.direction} onChange={e => set('direction', e.target.value as SweepFilter['direction'])}>
            <option value="ALL">{t('All')}</option><option value="LONG">{t('LONG')}</option><option value="SHORT">{t('SHORT')}</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={f.maxStopPct != null} onChange={e => set('maxStopPct', e.target.checked ? 0.05 : null)} /> {t('Stop under 5% of entry')}</label>
        <label className="check"><input type="checkbox" checked={f.minPrice != null} onChange={e => set('minPrice', e.target.checked ? 15 : null)} /> {t('Entry price $15 or more')}</label>
      </div>

      {s.n === 0 ? (
        <div className="empty" style={{ marginTop: 18 }}>
          {s.closed === 0 ? t('No closed trades match these filters.') : t('None of the {n} matching closed trades has a best price. Record the highest price reached when closing a trade.', { n: s.closed })}
        </div>
      ) : (
        <>
          <div className="table-scroll" style={{ marginTop: 14 }}>
            <table>
              <thead><tr>
                <th>{t('Target')}</th><th className="num">{t('Reached')}</th><th className="num">{t('Win rate')}</th>
                <th className="num">{t('Avg R per trade')}</th><th className="num">{t('Per $100 risked')}</th><th className="num">{t('Total R')}</th>
              </tr></thead>
              <tbody>
                {s.rows.map(r => (
                  <tr key={r.target} className={r.target === s.best ? 'best-row' : ''}>
                    <td>{r.target}R{r.target === s.best && <span className="sweep-best">{t('best')}</span>}</td>
                    <td className="num">{r.reached}/{r.n}</td>
                    <td className="num">{pct(r.winRate, 0)}<WinRange p={r.winRate} n={r.n} /></td>
                    <td className={`num ${tone(r.avgR ?? 0)}`}>{rMult(r.avgR)}</td>
                    <td className={`num ${tone(r.per100 ?? 0)}`}>{r.per100 == null ? '—' : <span dir="ltr">{r.per100 >= 0 ? '+' : '−'}${Math.abs(r.per100).toFixed(0)}</span>}</td>
                    <td className={`num ${tone(r.totalR)}`}>{rMult(r.totalR)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="reach">
            <p className="hint">{t('Actual average R of the same {n} trades, after recorded fees: {r}.', { n: s.n, r: rMult(s.actualAvgR) })}{s.n < s.closed && <> {t('{m} closed trades without a best price are left out.', { m: s.closed - s.n })}</>}</p>
            {s.n < MIN_SAMPLE && <p className="hint warning">{t('Only {n} trades: too few to choose a target. The lessons used dozens to hundreds of trades per strategy.', { n: s.n })}</p>}
            <p className="hint">{t('Before fees and slippage. Past journal results; they do not predict the next trades.')}</p>
          </div>
        </>
      )}
    </section>
  )
}
