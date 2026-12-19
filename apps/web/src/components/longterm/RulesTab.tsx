import { useMemo } from 'react'
import { useT } from '../../lib/i18n'
import { compact } from '../../lib/format'
import {
  activeCriteria, criteriaDiff, CRITERIA_SOURCES_V2, getPath, isAssumptionSource, leafPaths, LT_CRITERIA_BASED_ON, LT_CRITERIA_V1, LT_CRITERIA_V2,
  LT_CRITERIA_V2_BASED_ON,
} from '../../lib/ltCriteria'
import type { LtCtx } from '../../pages/LongTerm'

const GROUP_TEXT: Record<string, string> = {
  v: 'Format version',
  cap: 'Company size',
  profit: 'Profit',
  prof: 'Profitability grade',
  growth: 'Growth grade',
  val: 'Valuation grade',
  quant: 'Quant rating',
  signals: 'Signals the lessons ignore',
  sector: 'Against the sector',
  fwd: 'Forward earnings',
  peVsSector: 'P/E against the sector',
  debt: 'Debt',
  ocfNi: 'Cash flow against profit',
  current: 'Current ratio',
  quick: 'Quick ratio',
  trend: 'Multi-year trend',
  value: 'Course calculator',
  netMargin: 'Net margin against the sector',
  ltg: 'Long-term EPS growth against the sector',
  peg: 'PEG against the sector',
  fwdPath: 'Forward P/E path',
  gaapGap: 'GAAP and adjusted EPS gap',
  riskFlags: 'Risk flags',
  analysts: 'Analyst coverage',
  articles: 'Analyses to read',
  thesis: 'Economic thesis',
  guidance: 'Company guidance',
  ratingSites: 'Rating sites',
  dividend: 'Dividend',
  stats: 'Sector statistics',
  portfolio: 'Portfolio',
  review: 'Review',
}
/** Leaf labels by their last path segment. */
const LEAF_TEXT: Record<string, string> = {
  v: 'Format version',
  mode: 'Level',
  min: 'Minimum',
  minGrade: 'Minimum grade',
  keys: 'Measures',
  weights: 'Weights',
  preferredMin: 'Preferred minimum',
  preferredMode: 'Level of the preferred minimum',
  smallUnder: 'Small company under',
  maxUnprofitableWeightPct: 'Most plan weight in unprofitable names (%)',
  momentum: 'Momentum',
  epsRevisions: 'EPS revisions',
  benchmark: 'Benchmark',
  minShareAboveMedian: 'Share of measures above the median',
  maxPeerSizeRatio: 'Largest peer size ratio',
  consensusOnly: 'Consensus estimates only',
  preferNonGaap: 'Prefer non-GAAP EPS',
  allowPremiumIfGrowthAbove: 'Allow a premium for higher growth',
  maxDebtToCap: 'Debt ÷ market cap at most',
  flagNetDebtAboveCap: 'Flag net debt above the market cap',
  flagAbove: 'Flag above',
  period: 'Period',
  minYears: 'Years of history',
  maxRevenueDownYears: 'Years of falling revenue, at most',
  flagMarginDropPts: 'Flag a margin drop of (points)',
  flagYoYJumpPct: 'Flag a yearly jump of (%)',
  positiveNetCashChange: 'Net cash change above 0',
  buybacksArePlus: 'Buybacks count as a plus',
  years: 'Years ahead',
  minMarginPct: 'Minimum margin (%)',
  preferredMarginPct: 'Preferred margin (%)',
  checkAt: 'Checked at',
  exitPe: 'Exit P/E',
  conservativeDeltas: 'Conservative multiples (lower by)',
  epsBasis: 'EPS basis',
  growthBasis: 'Growth basis',
  discountBasis: 'Discount rate',
  marginDefinition: 'Margin',
  fallbackWaccPct: 'WACC when none is entered (%)',
  warnUnder: 'Fewer analysts than this fails',
  cautionUnder: 'Fewer analysts than this is a caution',
  cautionMode: 'Level of the caution',
  ignoreSingle: 'Ignore a year with one analyst',
  minTotal: 'Analyses, at least',
  minBullish: 'For, at least',
  minBearish: 'Against, at least',
  minSectorN: 'Companies needed for a sector median',
  peMax: 'Highest P/E counted',
  maxPriceAgeSessions: 'Oldest price counted (sessions)',
  scale: 'Grade scale',
  saMedianMaxDays: 'Oldest Seeking Alpha median (days)',
  etfs: 'Index ETFs (%)',
  slots: 'Stock slots',
  stockPct: 'Weight per stock (%)',
  convictionPctMin: 'Conviction weight from (%)',
  convictionPctMax: 'Conviction weight to (%)',
  smallCapPctMin: 'Small-company weight from (%)',
  smallCapPctMax: 'Small-company weight to (%)',
  maxSectorPct: 'Cap on one sector (%)',
  requireSectorSpread: 'Spread across sectors',
  stockSleevePctOfTotal: 'Stocks as a share of all savings (%)',
  cashPct: 'Cash (%)',
  type: 'Option type',
  moneyness: 'Strike',
  preferFartherExpiry: 'Prefer a farther expiry',
  minConvictionMovePct: 'Only for an expected move of at least (%)',
  enabled: 'Top 10 review on',
  monthDay: 'Review date (month-day)',
  sourceEtf: 'Source ETF',
  count: 'Names',
  weighting: 'Weighting',
  mergeShareClasses: 'Merge share classes',
  minHoldingYears: 'Minimum holding (years)',
  recheckEstimates: 'Re-check the estimates',
  cadenceDays: 'Review every (days)',
  stopLossPct: 'Stop loss (%)',
  sellAtFairValue: 'Sell at fair value',
  chart: 'Price chart, for context',
  basis: 'Basis',
  focusYears: 'Years in focus',
  ignoreYearUnder: 'Leave out a year with fewer analysts than',
  goodAbsolutePe: 'P/E counted as low under',
  flagPct: 'Flag a gap above (%)',
  flagDebtAboveCash: 'Flag debt above cash',
  method: 'Calculator the rule checks',
  'secondWay.mode': 'Second way (lesson 5): level',
  epsYear: 'Estimate year',
  roundYears: 'Years rounded to',
  requireRisks: 'Risks written too',
  country: 'Country risk',
  cyclical: 'Cyclical business',
  requireNonTech: 'Some names outside tech',
  riskBands: 'Stock share: conservative up to, medium up to (%)',
  maxDrawdownPct: 'Largest drop you accept (%)',
  'longDated.mode': 'Long-dated calls: level',
  buyOnly: 'Long (held) options only',
  requireLongTermPass: 'The stock passes the long-term rules',
  minDaysToExpiry: 'Days to expiry, at least',
  expiry: 'Expiry',
  minStrikeAbovePct: 'Strike above the price, at least (%)',
  maxStrikeAbovePct: 'Strike above the price, at most (%)',
  minPotentialPct: 'Potential to fair value, at least (%)',
  lossAlertPct: 'Loss that asks the question (%)',
  sellOnlyOnFundamentalChange: 'Exit only on a fundamental change',
  expiryReminderDays: 'Expiry reminder (days)',
  profitTargetPct: 'Profit target (%)',
  contractsDefault: 'Contracts per position',
  maxPremiumPctOfPortfolio: 'Premium per name, at most (% of the portfolio)',
  maxPe: 'Top 10 P/E around',
  reequalize: 'Re-equalise the weights',
  'trim.mode': 'Trim condition: level',
  peAbove: 'P/E above',
  minGainPct: 'Gain of at least (%)',
  'addOnDrop.mode': 'Market drop steps: level',
  index: 'Index',
  stepPctMin: 'Step from (%)',
  stepPctMax: 'Step to (%)',
  evaluationPeriod: 'Measure returns by',
}
const VALUE_TEXT: Record<string, string> = {
  gate: 'Must',
  score: 'Should',
  info: 'Info',
  off: 'Off',
  true: 'Yes',
  false: 'No',
  low: 'low',
  mid: 'middle',
  high: 'high',
  midpoint_trailing_forward: 'middle of today’s and the forward P/E',
  gaap_ttm: 'GAAP, last 12 months',
  adjusted_if_given: 'adjusted when entered',
  sa_eps_fwd_long_term_3_5y_cagr: 'Seeking Alpha long-term EPS growth (3–5 years)',
  wacc: 'WACC',
  fair_over_price_minus_one: 'fair value ÷ price − 1',
  sector_median: 'sector median',
  annual_plus_ttm: 'annual years plus the last 12 months',
  even13: '13 even steps',
  call: 'call',
  put: 'put',
  slightly_otm: 'slightly out of the money',
  atm: 'at the money',
  itm: 'in the money',
  equal: 'equal weights',
  cap: 'by market cap',
  net: 'net (debt minus cash)',
  gross: 'gross',
  eps5y_pe_wacc: 'course calculator (5 years of EPS growth, P/E, WACC)',
  fy_eps_pe_disc: 'second way (one estimate year, P/E, discount)',
  latest_covered: 'the latest year with enough analysts',
  fy1: 'FY1',
  fy2: 'FY2',
  fy3: 'FY3',
  farthest_available: 'the farthest available',
  any: 'any',
  non_gaap_fwd: 'non-GAAP, forward',
  optional: 'optional',
  yearly: 'every year',
  never: 'never',
  year: 'calendar year',
  month: 'month',
  day: 'day',
}

/** A criteria source string as chips: a citation (lesson@time) or an "Assumption" badge with its note. */
export function SourceChips({ src }: { src: string | undefined }) {
  const t = useT()
  const parts = (src ?? '').split(/;\s*/).filter(Boolean)
  return (
    <span className="lt-sources">{parts.map((x, i) => /^A(:|$)/.test(x)
      ? <span key={i} className="lt-badge-a" title={x.replace(/^A:?\s*/, '')}>{t('Assumption')}{x.length > 2 && <span className="lt-src" dir="ltr"> {x.replace(/^A:?\s*/, '')}</span>}</span>
      : <span key={i} className="lt-src" dir="ltr">{x}</span>)}</span>
  )
}

/** Rules tab (spec §5, invest3-merged §7 item 11): the active rule set, every value with its lesson citation or an
 * "Assumption" badge, what version 2 changed from version 1, and your changes from the built-in set. A stored
 * version-1 row keeps its meaning (upgradeV1: the version-2 rules are off for it). Read-only for now. */
const isVisibleRule = (path: string) => !path.startsWith('options.') && !path.startsWith('portfolio.optionsPct')

export default function RulesTab({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const paths = useMemo(() => leafPaths(ctx.criteria).filter(isVisibleRule), [ctx.criteria])
  const groups = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const p of paths) { const g = p.split('.')[0]; m.set(g, [...(m.get(g) ?? []), p]) }
    return [...m.entries()]
  }, [paths])
  const sourceFormat = useMemo(() => activeCriteria(ctx.data.criteriaRows).sourceFormat, [ctx.data.criteriaRows])
  const v2Diff = useMemo(() => criteriaDiff(LT_CRITERIA_V1, LT_CRITERIA_V2).filter(row => isVisibleRule(row.path)), [])
  const ownDiff = useMemo(() => (ctx.criteriaVersion == null ? [] : criteriaDiff(LT_CRITERIA_V2, ctx.criteria).filter(row => isVisibleRule(row.path))), [ctx.criteria, ctx.criteriaVersion])
  const assumptions = paths.filter(p => isAssumptionSource(CRITERIA_SOURCES_V2[p])).length

  const show = (path: string, v: unknown): string => {
    if (v === undefined) return t('new')
    if (v === null) return t('not set')
    if (typeof v === 'boolean') return t(VALUE_TEXT[String(v)])
    if (typeof v === 'number') return /^cap\./.test(path) && v >= 1e6 ? `$${compact(v)}` : String(v)
    if (typeof v === 'string') return VALUE_TEXT[v] ? t(VALUE_TEXT[v]) : v
    if (Array.isArray(v)) return v.map(x => (x && typeof x === 'object' ? `${(x as { symbol: string }).symbol} ${(x as { pct: number }).pct}` : String(x))).join(', ')
    return JSON.stringify(v)
  }
  const label = (p: string) => {
    const seg = p.split('.')
    return t(LEAF_TEXT[seg.slice(-2).join('.')] ?? LEAF_TEXT[seg[seg.length - 1]] ?? seg[seg.length - 1])
  }
  const diffList = (d: { path: string; from: unknown; to: unknown }[]) => (
    <ul className="lt-list">{d.map(x => <li key={x.path}><span dir="ltr" className="lt-src">{x.path}</span> {label(x.path)}: {show(x.path, x.from)} → {show(x.path, x.to)}</li>)}</ul>
  )

  return (
    <div className="stack lt-tab">
      <article className="card">
        <h2 className="card-title">{t('Rules')}</h2>
        <p className="subtle">{ctx.criteriaVersion == null ? t('Built-in version 2 (version 1 kept).') : t('Active: your version {n}.', { n: ctx.criteriaVersion })} {t('{n} values; {a} are assumptions marked as such.', { n: paths.length, a: assumptions })}</p>
        <p className="hint" dir="ltr">{LT_CRITERIA_V2_BASED_ON}</p>
        {ctx.criteriaVersion != null && sourceFormat === 1 && (
          <p className="warning">{t('Your saved version {n} uses the version-1 format. It keeps its meaning: the rules added in version 2 stay off for it, and debt is checked gross as before.', { n: ctx.criteriaVersion })}</p>
        )}
        {ctx.criteriaSkipped.length > 0 && <p className="warning">{t('Saved versions that fail the range checks were skipped: {list}', { list: ctx.criteriaSkipped.join(', ') })}</p>}
        {ownDiff.length > 0 && (
          <div className="lt-diff">
            <div className="ai-sub">{t('Your changes from built-in version 2 ({n})', { n: ownDiff.length })}</div>
            {diffList(ownDiff)}
          </div>
        )}
        <details className="lt-diff lt-details">
          <summary>{t('What version 2 changed from version 1 ({n})', { n: v2Diff.length })}</summary>
          <p className="hint">{t('Version 1 was built on: {x}', { x: LT_CRITERIA_BASED_ON })}</p>
          {diffList(v2Diff)}
        </details>
        <p className="hint">{t('Editing the rules (saved as a new version and re-checked in this browser) and Seeking Alpha sector medians shared across stocks come later. Medians copied from one stock’s own pages go in its calculator inputs.')}</p>
      </article>

      {groups.map(([g, ps]) => {
        const mode = getPath(ctx.criteria, `${g}.mode`)
        return (
          <details key={g} className="card lt-details-card lt-rule-group" open={g === 'value' || undefined}>
            <summary className="card-title">{t(GROUP_TEXT[g] ?? g)}{typeof mode === 'string' && <span className="subtle"> · {t(VALUE_TEXT[mode] ?? mode)}</span>}</summary>
            <dl className="lt-leaves">{ps.map(p => (
              <div key={p} className="lt-leaf">
                <dt>{label(p)} <span className="lt-path" dir="ltr">{p}</span></dt>
                <dd>
                  <b>{show(p, getPath(ctx.criteria, p))}</b>
                  <SourceChips src={CRITERIA_SOURCES_V2[p]} />
                </dd>
              </div>
            ))}</dl>
          </details>
        )
      })}
    </div>
  )
}
