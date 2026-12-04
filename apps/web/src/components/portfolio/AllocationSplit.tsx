import { useT } from '../../lib/i18n'
import { money, pct } from '../../lib/format'
import { REASON_KEYS, type PortfolioView, type Sleeve, type TargetSleeve } from '../../lib/portfolioView'

const pts = (n: number) => `⁦${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}⁩`

/** Actual vs target in words (and a sign), so the comparison never relies on colour. */
function VsTarget({ s }: { s: TargetSleeve }) {
  const t = useT()
  if (s.vsTargetPts == null) return null
  const d = s.vsTargetPts
  const key = Math.abs(d) < 0.05 ? 'On target' : d > 0 ? '{n} pts above target' : '{n} pts below target'
  return <span className="pf-vs">{t(key, { n: pts(d) })}</span>
}

function Row({ name, s, target, note, seg, hasHoldings }: { name: string; s: Sleeve; target?: TargetSleeve; note?: string; seg: number; hasHoldings: boolean }) {
  const t = useT()
  const hasVs = target?.vsTargetPts != null
  return (
    <li className="pf-split-row">
      <span className={`pf-swatch segment-${seg}`} aria-hidden="true" />
      <div className="pf-split-name">
        <b>{t(name)}</b>
        {note && <small className="subtle">{t(note)}</small>}
      </div>
      <div className="pf-split-nums">
        <span className="pf-num"><bdi>{money(s.value)}</bdi></span>
        {/* With no holdings there is no share to show: the card's "no open holdings" line gives the reason. */}
        {hasHoldings && s.pctOfHoldings != null && <span className="pf-num subtle">{t('{p} of holdings', { p: pct(s.pctOfHoldings, 1) })}</span>}
        {target && <span className="subtle">{t('Target {p}%', { p: `⁦${target.targetPct}⁩` })}{hasHoldings && hasVs && <> · <VsTarget s={target} /></>}</span>}
      </div>
    </li>
  )
}

/** Long-term / short-term split of the open long holdings: amount, actual share of holdings vs the target, with cash and
 * unclassified holdings as their own rows. The target is the long-term plan's base share (display only). */
export default function AllocationSplit({ view }: { view: PortfolioView }) {
  const t = useT()
  const s = view.sleeves
  const tg = s.target
  const longEnd = (s.long.pctOfHoldings ?? 0) * 100
  const shortEnd = longEnd + (s.short.pctOfHoldings ?? 0) * 100
  const split = `conic-gradient(var(--allocation-long) 0 ${longEnd}%, var(--allocation-short) ${longEnd}% ${shortEnd}%, var(--allocation-other) ${shortEnd}% 100%)`
  return (
    <section className="card pf-split" aria-labelledby="pf-split-title">
      <div className="card-head">
        <div>
          <h2 className="card-title" id="pf-split-title">{t('Long term / short term')}</h2>
          <p className="subtle">{tg.source === 'model'
            ? t('Target {l}% / {s}%: the base share of the long-term plan, for comparison only', { l: `⁦${tg.longPct}⁩`, s: `⁦${tg.shortPct}⁩` })
            : t('Target {l}% / {s}% (default: no long-term plan saved)', { l: `⁦${tg.longPct}⁩`, s: `⁦${tg.shortPct}⁩` })}</p>
        </div>
      </div>
      {s.hasHoldings
        ? <div className="portfolio-donut" style={{ background: split }} role="img" aria-label={t('Share of holdings: long term {a}, short term {b}, unclassified {c}', { a: pct(s.long.pctOfHoldings, 1), b: pct(s.short.pctOfHoldings, 1), c: pct(s.unclassified.pctOfHoldings, 1) })}>
          <span aria-hidden="true"><small>{t('Long term')}</small><bdi>{s.long.pctOfHoldings != null ? pct(s.long.pctOfHoldings, 0) : '—'}</bdi></span>
        </div>
        : <p className="subtle">{t('No open holdings, so there is no split yet.')}</p>}
      <ul className="pf-split-rows">
        <Row name="Long term" s={s.long} target={s.long} seg={0} hasHoldings={s.hasHoldings} />
        <Row name="Short term" s={s.short} target={s.short} seg={1} hasHoldings={s.hasHoldings} />
        {s.hasHoldings && <Row name="Unclassified" s={s.unclassified} seg={2} hasHoldings note="Not counted toward either target. Set the horizon in the holding details." />}
        <li className="pf-split-row pf-cash">
          <span className="pf-swatch pf-swatch-cash" aria-hidden="true" />
          <div className="pf-split-name"><b>{t('Estimated cash')}</b><small className="subtle">{view.capitalBasis.flows === 'unavailable'
            ? t('Outside the holdings split. Deposits and withdrawals could not be loaded, so they are not included.')
            : t('Outside the holdings split. Includes recorded deposits and withdrawals.')}</small></div>
          <div className="pf-split-nums">
            {s.cash.value != null
              ? <span className="pf-num"><bdi>{money(s.cash.value)}</bdi></span>
              : <span className="pf-missing"><span>{t('Not available')}</span><small>{s.cash.reason ? t(REASON_KEYS[s.cash.reason.code], { symbols: '' }) : ''}</small></span>}
          </div>
        </li>
      </ul>
      <p className="subtle pf-split-note">
        {t('Percentages are of the holdings (open long positions), not of total equity.')}{' '}
        {s.hasHoldings && s.basis === 'cost' && t('Some prices are missing, so every holding is counted at entry cost.')}
      </p>
    </section>
  )
}
