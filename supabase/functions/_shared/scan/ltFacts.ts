// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** SEC companyfacts → Series for the long-term planner (final spec v1 §3.3).
 * Pure (synced to Deno): no fetch, clock or storage; callers pass `today` ('YYYY-MM-DD', ET day).
 * Fact selection follows parseSecYears (market-data/sec.ts): forms 10-K, 10-Q, 20-F, 40-F and their amendments; finite
 * values; no future `end` or `filed`; per period the latest filing wins and tag order breaks ties; one currency.
 * `fy`/`fp` are ignored: the probe found they describe the filing, not the period.
 * Missing data stays null (banks have no gross profit, IFRS filers have no quarters, ADR share ratios are not guessed). */
import type { Num, Series, Vals } from './ltTypes.ts'

/** Bodies over this many characters are `too_large` and rebuilt from companyconcept files (A: Edge 256 MB limit). */
export const FACTS_MAX_CHARS = 12_000_000

/** Tag chains, merged by period; earlier tags win ties within one filing. 'taxonomy:Tag'. */
export const TAGS = Object.freeze({
  rev: ['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax',
    'us-gaap:Revenues', 'us-gaap:SalesRevenueNet', 'us-gaap:RevenuesNetOfInterestExpense', 'ifrs-full:Revenue', 'ifrs-full:RevenueFromContractsWithCustomers'],
  gp: ['us-gaap:GrossProfit', 'ifrs-full:GrossProfit'],
  cogs: ['us-gaap:CostOfRevenue', 'us-gaap:CostOfGoodsAndServicesSold', 'ifrs-full:CostOfSales'],
  op: ['us-gaap:OperatingIncomeLoss', 'ifrs-full:ProfitLossFromOperatingActivities'],
  ni: ['us-gaap:NetIncomeLoss', 'us-gaap:ProfitLoss', 'ifrs-full:ProfitLossAttributableToOwnersOfParent', 'ifrs-full:ProfitLoss'],
  eps: ['us-gaap:EarningsPerShareDiluted', 'ifrs-full:DilutedEarningsLossPerShare'],
  ocf: ['us-gaap:NetCashProvidedByUsedInOperatingActivities', 'ifrs-full:CashFlowsFromUsedInOperatingActivities'],
  // PaymentsToAcquireProductiveAssets: filers that moved off the PP&E line (NVDA from FY2026) report CapEx only there;
  // the PP&E tag still wins a tie. fcf / fcfY (rule inputs) and the life-cycle measures all read this one chain.
  capex: ['us-gaap:PaymentsToAcquirePropertyPlantAndEquipment', 'us-gaap:PaymentsToAcquireProductiveAssets', 'ifrs-full:PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities'],
  buyback: ['us-gaap:PaymentsForRepurchaseOfCommonStock', 'ifrs-full:PaymentsToAcquireOrRedeemEntitysShares'],
  // Life-cycle data (life-cycle-stage-spec §1.1): D&A, dividends paid, stock-based compensation, interest expense.
  // Later tags are fallbacks seen in the test filers: WMT reports DepreciationAmortizationAndAccretionNet, GOOGL only
  // Depreciation (without amortization, so a little lower; tag order wins over filing date for da, see TAG_ORDER_FIRST), WMT stock pay as AllocatedShareBasedCompensationExpense,
  // GOOGL and WMT interest as InterestExpenseNonoperating / InterestExpenseDebt.
  da: ['us-gaap:DepreciationDepletionAndAmortization', 'us-gaap:DepreciationAndAmortization', 'us-gaap:DepreciationAmortizationAndAccretionNet', 'us-gaap:Depreciation', 'ifrs-full:DepreciationAndAmortisationExpense'],
  // PaymentsOfOrdinaryDividends: GOOGL's 10-Qs from Q2 2026 (same cash line; checked against SEC 14.12.2026).
  // DividendsCommonStockCash is left out: it is declared, not paid, and a later filing would win over the paid line.
  div: ['us-gaap:PaymentsOfDividends', 'us-gaap:PaymentsOfDividendsCommonStock', 'us-gaap:PaymentsOfOrdinaryDividends', 'ifrs-full:DividendsPaidClassifiedAsFinancingActivities'],
  sbc: ['us-gaap:ShareBasedCompensation', 'us-gaap:AllocatedShareBasedCompensationExpense', 'ifrs-full:AdjustmentsForSharebasedPayments'],
  intExp: ['us-gaap:InterestExpense', 'us-gaap:InterestExpenseNonoperating', 'us-gaap:InterestExpenseDebt', 'ifrs-full:FinanceCosts'],
  cash: ['us-gaap:CashAndCashEquivalentsAtCarryingValue', 'ifrs-full:CashAndCashEquivalents'],
  bankCash: ['us-gaap:CashAndDueFromBanks'],
  bankDeposits: ['us-gaap:InterestBearingDepositsInBanks'],
  sti: ['us-gaap:ShortTermInvestments', 'us-gaap:MarketableSecuritiesCurrent', 'ifrs-full:CurrentInvestments'],
  debtLt: ['us-gaap:LongTermDebt', 'us-gaap:LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities', 'ifrs-full:Borrowings'],
  debtNonCur: ['us-gaap:LongTermDebtNoncurrent', 'ifrs-full:LongtermBorrowings'],
  debtCur: ['us-gaap:LongTermDebtCurrent', 'ifrs-full:CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings'],
  debtShort: ['us-gaap:ShortTermBorrowings'],
  cp: ['us-gaap:CommercialPaper'],
  assets: ['us-gaap:Assets', 'ifrs-full:Assets'],
  liab: ['us-gaap:Liabilities', 'ifrs-full:Liabilities'],
  assetsCur: ['us-gaap:AssetsCurrent', 'ifrs-full:CurrentAssets'],
  liabCur: ['us-gaap:LiabilitiesCurrent', 'ifrs-full:CurrentLiabilities'],
  inventory: ['us-gaap:InventoryNet', 'ifrs-full:Inventories'],
  equity: ['us-gaap:StockholdersEquity', 'ifrs-full:EquityAttributableToOwnersOfParent', 'ifrs-full:Equity'],
  sharesDei: ['dei:EntityCommonStockSharesOutstanding'],
  sharesBal: ['us-gaap:CommonStockSharesOutstanding'],
  sharesDil: ['us-gaap:WeightedAverageNumberOfDilutedSharesOutstanding', 'ifrs-full:AdjustedWeightedAverageShares'],
} as const satisfies Record<string, readonly string[]>)
export type TagField = keyof typeof TAGS

/** Every tag the series reads, for the companyconcept path (spec §2.5: tags only from TAGS). */
export const conceptTags = (): { taxonomy: string; tag: string }[] =>
  [...new Set(Object.values(TAGS).flat())].map(t => { const [taxonomy, tag] = t.split(':'); return { taxonomy, tag } })

export interface RawFact { start?: string; end?: string; val?: number; accn?: string; form?: string; filed?: string }
interface RawConcept { units?: Record<string, RawFact[]> }
export interface CompanyFacts { cik?: number | string; entityName?: string; facts?: Record<string, Record<string, RawConcept>> }

/** companyconcept bodies ({taxonomy, tag, units}) → one companyfacts-shaped object for toSeries. */
export function factsFromConcepts(cik: string | number, concepts: unknown[]): CompanyFacts {
  const facts: Record<string, Record<string, RawConcept>> = {}
  let entityName: string | undefined
  for (const c of concepts) {
    if (!c || typeof c !== 'object') continue
    const o = c as { taxonomy?: unknown; tag?: unknown; units?: unknown; entityName?: unknown }
    if (typeof o.taxonomy !== 'string' || typeof o.tag !== 'string' || !o.units || typeof o.units !== 'object') continue
    if (!conceptTags().some(t => t.taxonomy === o.taxonomy && t.tag === o.tag)) continue
    ;(facts[o.taxonomy] ??= {})[o.tag] = { units: o.units as Record<string, RawFact[]> }
    if (typeof o.entityName === 'string') entityName = o.entityName
  }
  return { cik, entityName, facts }
}

const FORM_RE = /^(10-K|10-Q|20-F|40-F)(\/A)?$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const ACCN_RE = /^\d{10}-\d{2}-\d{6}$/
const DAY = 86_400_000
const PER_SHARE = new Set<TagField>(['eps'])
const SHARE_COUNT = new Set<TagField>(['sharesDei', 'sharesBal', 'sharesDil'])
const VAL_KEYS = ['rev', 'gp', 'op', 'ni', 'eps', 'ocf', 'capex', 'buyback', 'da', 'div', 'sbc', 'intExp'] as const
/** Sums of per-share values keep 4 decimals, so FY − 9M EPS reads 2.1, not 2.1000000000000005. */
const tidy = (k: keyof Vals, x: number) => (k === 'eps' ? Math.round(x * 1e4) / 1e4 : x)

/** Fiscal years kept in Series.fy. */
export const FY_YEARS = 6

/** Balance-sheet debt from one instant's values: long-term (total, else non-current + current part) + short-term
 * borrowings + commercial paper; null when none of them is tagged. */
function debtAt(val: (f: TagField) => Num): Num {
  const lt = val('debtLt')
  const nonCur = val('debtNonCur'), curPart = val('debtCur'), short = val('debtShort'), cp = val('cp')
  const longPart = lt ?? (nonCur === null && curPart === null ? null : (nonCur ?? 0) + (curPart ?? 0))
  if (longPart === null && short === null && cp === null) return null
  return (longPart ?? 0) + (short ?? 0) + (cp ?? 0)
}

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`)
const near = (a: string, b: number, tolDays = 10) => Math.abs(ms(a) - b) <= tolDays * DAY
const monthsOf = (start: string, end: string) => Math.round((ms(end) - ms(start) + DAY) / DAY / 30.44)

export interface Pick { val: number; start: string | null; end: string; filed: string; form: string; accn: string; prio: number; cur: string }
type Meta = Series['src'][string]
const metaOf = (p: Pick): Meta => ({ end: p.end, filed: p.filed, form: p.form, accn: p.accn })

/** Fields where an earlier tag wins over a later filing of a later tag: D&A prefers a tag that includes amortization
 * over plain Depreciation, whatever was filed last. */
const TAG_ORDER_FIRST: ReadonlySet<TagField> = new Set<TagField>(['da'])

/** Valid facts of one field, per currency and period key ('start/end' or 'end'): latest filing wins, then tag order
 * (tag order first for TAG_ORDER_FIRST). */
function collect(facts: CompanyFacts, field: TagField, taxonomy: string, today: string): Map<string, Map<string, Pick>> {
  const out = new Map<string, Map<string, Pick>>()
  TAGS[field].forEach((ref, prio) => {
    const [tax, tag] = ref.split(':')
    if (tax !== 'dei' && tax !== taxonomy) return
    const units = facts.facts?.[tax]?.[tag]?.units
    if (!units || typeof units !== 'object') return
    for (const [unit, rows] of Object.entries(units)) {
      let cur: string
      if (SHARE_COUNT.has(field)) { if (unit !== 'shares') continue; cur = 'shares' }
      else if (PER_SHARE.has(field)) { const m = /^([A-Z]{3})\/shares$/.exec(unit); if (!m) continue; cur = m[1] }
      else { if (!/^[A-Z]{3}$/.test(unit)) continue; cur = unit }
      if (!Array.isArray(rows)) continue
      for (const f of rows) {
        if (!f || typeof f.val !== 'number' || !Number.isFinite(f.val)) continue
        if (!DAY_RE.test(f.end ?? '') || !DAY_RE.test(f.filed ?? '') || f.end! > today || f.filed! > today) continue
        if (!FORM_RE.test(f.form ?? '') || !ACCN_RE.test(f.accn ?? '')) continue
        const start = f.start && DAY_RE.test(f.start) ? f.start : null
        if (start && start > f.end!) continue
        const key = start ? `${start}/${f.end}` : f.end!
        const bucket = out.get(cur) ?? new Map<string, Pick>()
        const prior = bucket.get(key)
        const better = !prior ? true : TAG_ORDER_FIRST.has(field)
          ? prio < prior.prio || (prio === prior.prio && f.filed! > prior.filed)
          : f.filed! > prior.filed || (f.filed === prior.filed && prio < prior.prio)
        if (better) {
          bucket.set(key, { val: f.val, start, end: f.end!, filed: f.filed!, form: f.form!, accn: f.accn!, prio, cur })
        }
        out.set(cur, bucket)
      }
    }
  })
  return out
}

interface Period { start: string; end: string; months: number }

/** The taxonomy whose revenue or net income runs latest (us-gaap on a tie). */
function pickTaxonomy(facts: CompanyFacts, today: string): 'us-gaap' | 'ifrs-full' | null {
  let best: { tax: 'us-gaap' | 'ifrs-full'; end: string } | null = null
  for (const tax of ['us-gaap', 'ifrs-full'] as const) {
    for (const field of ['rev', 'ni'] as const) {
      for (const bucket of collect(facts, field, tax, today).values()) {
        for (const p of bucket.values()) if (!best || p.end > best.end) best = { tax, end: p.end }
      }
    }
  }
  return best?.tax ?? null
}

/** SEC companyfacts JSON → Series, or null when neither us-gaap nor ifrs-full has revenue or net income. */
export function toSeries(raw: unknown, today: string): Series | null {
  if (!raw || typeof raw !== 'object' || !DAY_RE.test(today)) return null
  const facts = raw as CompanyFacts
  const taxonomy = pickTaxonomy(facts, today)
  if (!taxonomy) return null
  const flags = new Set<string>()
  const all = {} as Record<TagField, Map<string, Map<string, Pick>>>
  for (const f of Object.keys(TAGS) as TagField[]) all[f] = collect(facts, f, taxonomy, today)

  // One currency: the one of the newest revenue / net income fact; facts in other currencies are dropped.
  let currency = 'USD'
  let newest = ''
  for (const f of ['rev', 'ni'] as const) {
    for (const [cur, bucket] of all[f]) for (const p of bucket.values()) if (p.end > newest) { newest = p.end; currency = cur }
  }
  const pick = {} as Record<TagField, Map<string, Pick>>
  for (const f of Object.keys(TAGS) as TagField[]) {
    const byCur = all[f]
    const key = SHARE_COUNT.has(f) ? 'shares' : currency
    for (const cur of byCur.keys()) if (cur !== key) flags.add('mixed_currency')
    pick[f] = byCur.get(key) ?? new Map()
  }
  if (currency !== 'USD') flags.add('non_usd')
  for (const f of ['rev', 'ni'] as const) for (const p of pick[f].values()) if (/^(20-F|40-F)/.test(p.form)) flags.add('foreign_filer')

  // Duration periods of the anchor fields (revenue or net income reported).
  const periods: Period[] = []
  const seen = new Set<string>()
  for (const f of ['rev', 'ni'] as const) {
    for (const [key, p] of pick[f]) {
      if (!p.start || seen.has(key)) continue
      seen.add(key)
      const months = monthsOf(p.start, p.end)
      if ([3, 6, 9, 12].includes(months)) periods.push({ start: p.start, end: p.end, months })
    }
  }
  periods.sort((a, b) => b.end.localeCompare(a.end) || b.months - a.months)
  const keyOf = (p: Period) => `${p.start}/${p.end}`

  const srcFor = new Map<string, Pick>()
  const valsAt = (p: Period): { vals: Vals; picks: Partial<Record<keyof Vals, Pick>> } => {
    const k = keyOf(p)
    const picks: Partial<Record<keyof Vals, Pick>> = {}
    const get = (f: TagField): Num => pick[f].get(k)?.val ?? null
    for (const f of ['rev', 'op', 'ni', 'eps', 'ocf', 'capex', 'buyback', 'da', 'div', 'sbc', 'intExp'] as const) { const x = pick[f].get(k); if (x) picks[f] = x }
    const gpPick = pick.gp.get(k)
    let gp: Num = gpPick?.val ?? null
    if (gpPick) picks.gp = gpPick
    else {
      const rev = get('rev'), cogs = get('cogs')
      if (rev !== null && cogs !== null) { gp = rev - cogs; picks.gp = pick.cogs.get(k) }
    }
    return {
      vals: { rev: get('rev'), gp, op: get('op'), ni: get('ni'), eps: get('eps'), ocf: get('ocf'), capex: get('capex'), buyback: get('buyback'),
        da: get('da'), div: get('div'), sbc: get('sbc'), intExp: get('intExp') },
      picks,
    }
  }
  const combine = (a: Vals, b: Vals, c: Vals): Vals => {
    const out = {} as Vals
    for (const k of VAL_KEYS) {
      const x = a[k] ?? null, y = b[k] ?? null, z = c[k] ?? null
      out[k] = x === null || y === null || z === null ? null : tidy(k, x + y - z)
    }
    return out
  }
  const minus = (a: Vals, b: Vals): Vals => {
    const out = {} as Vals
    for (const k of VAL_KEYS) { const x = a[k] ?? null, y = b[k] ?? null; out[k] = x === null || y === null ? null : tidy(k, x - y) }
    return out
  }
  const remember = (picks: Partial<Record<keyof Vals, Pick>>) => {
    for (const [k, p] of Object.entries(picks)) if (p && !srcFor.has(k)) srcFor.set(k, p)
  }

  // Fiscal years: FY0 is the newest 12-month period, each earlier one ends the day before the next starts (±10 d).
  // FY_YEARS of them (6 since the life-cycle phase 1b; the rules read FY0…FY−3 only).
  const annual = periods.filter(p => p.months === 12)
  const fyPeriods: Period[] = []
  for (const a of annual) {
    if (fyPeriods.length >= FY_YEARS) break
    const prev = fyPeriods[fyPeriods.length - 1]
    if (!prev || (a.end < prev.start && near(a.end, ms(prev.start) - DAY))) fyPeriods.push(a)
  }
  // Diluted weighted-average shares of each fiscal year (not part of Vals: a share count does not add across periods),
  // and the equity instant nearest the year end within ±10 days (damodaran-additions-spec §א v4: ROE on FY0's basis).
  const equityInstants = [...pick.equity.values()].filter(p => !p.start)
  const equityAt = (end: string): Num => {
    const p = equityInstants.filter(x => near(x.end, ms(end))).sort((a, b) => Math.abs(ms(a.end) - ms(end)) - Math.abs(ms(b.end) - ms(end)))[0]
    return p?.val ?? null
  }
  const fy = fyPeriods.map(p => ({ ...valsAt(p).vals, start: p.start, end: p.end, sharesDil: pick.sharesDil.get(keyOf(p))?.val ?? null, equity: equityAt(p.end) }))
  if (!fy.length) flags.add('no_fy')

  const quarterly = periods.filter(p => p.months < 12)
  if (!quarterly.length) flags.add('annual_only')
  const sameLen = (months: number, start: string) => quarterly.find(p => p.months === months && near(p.start, ms(start)))

  let ttm: Series['ttm'] = null
  let ttmPrev: Vals | null = null
  if (fyPeriods.length) {
    const fy0 = fyPeriods[0]
    const fy1 = fyPeriods[1]
    const ytd = quarterly
      .filter(p => p.end > fy0.end && near(p.start, ms(fy0.end) + DAY))
      .sort((a, b) => b.months - a.months || b.end.localeCompare(a.end))[0]
    const ytdP = ytd ? sameLen(ytd.months, fy0.start) : undefined
    if (ytd && ytdP) {
      const cur = valsAt(ytd), prior = valsAt(ytdP)
      remember(cur.picks)
      ttm = { ...combine(valsAt(fy0).vals, cur.vals, prior.vals), end: ytd.end, basis: 'ttm' }
      const ytdPP = fy1 ? sameLen(ytd.months, fy1.start) : undefined
      ttmPrev = fy1 && ytdPP ? combine(valsAt(fy1).vals, prior.vals, valsAt(ytdPP).vals) : null
    } else {
      if (ytd) flags.add('ttm_partial')
      const f0 = valsAt(fy0)
      remember(f0.picks)
      ttm = { ...f0.vals, end: fy0.end, basis: 'fy' }
      ttmPrev = fy1 ? valsAt(fy1).vals : null
    }
    remember(valsAt(fy0).picks)
  }

  // Newest quarter: reported 3 months, else a longer period minus the one 3 months shorter with the same start.
  const quarterAt = (target: number): { vals: Vals; end: string; derived: boolean } | null => {
    const q3 = quarterly.find(p => p.months === 3 && near(p.end, target))
    if (q3) return { vals: valsAt(q3).vals, end: q3.end, derived: false }
    for (const m of [6, 9, 12]) {
      const long = periods.find(p => p.months === m && near(p.end, target))
      if (!long) continue
      const short = quarterly.find(p => p.months === m - 3 && near(p.start, ms(long.start)))
      if (short) return { vals: minus(valsAt(long).vals, valsAt(short).vals), end: long.end, derived: true }
    }
    return null
  }
  let q: Series['q'] = null
  if (periods.length && quarterly.length) {
    const cur = quarterAt(ms(periods[0].end))
    if (cur) q = { cur: { ...cur.vals, end: cur.end, derived: cur.derived }, yearAgo: quarterAt(ms(cur.end) - 365 * DAY)?.vals ?? null }
  }

  // Balance sheet: every instant dated exactly the newest Assets end, so stale tags (JPM LongTermDebt) drop out.
  const at = (f: TagField, end: string): Pick | null => {
    const p = pick[f].get(end)
    return p && !p.start ? p : null
  }
  const instants = (f: TagField) => [...pick[f].values()].filter(p => !p.start)
  const assetEnds = instants('assets').map(p => p.end).sort()
  let bal: Series['bal'] = null
  let balPrev: Series['balPrev'] = null
  if (assetEnds.length) {
    const end = assetEnds[assetEnds.length - 1]
    const val = (f: TagField): Num => { const p = at(f, end); if (p) srcFor.set(f, p); return p?.val ?? null }
    let cash = val('cash')
    if (cash === null) {
      const a = val('bankCash'), b = val('bankDeposits')
      cash = a === null && b === null ? null : (a ?? 0) + (b ?? 0)
    }
    const debt = debtAt(val)
    if (debt === null) flags.add('debt_unknown')
    bal = { end, cash, sti: val('sti'), debt, assets: val('assets'), liab: val('liab'), assetsCur: val('assetsCur'), liabCur: val('liabCur'),
      inventory: val('inventory'), equity: val('equity') }
    const prevTarget = ms(end) - 365 * DAY
    const prevEnd = assetEnds.filter(e => e < end && near(e, prevTarget, 20)).sort((a, b) => Math.abs(ms(a) - prevTarget) - Math.abs(ms(b) - prevTarget))[0]
    if (prevEnd) {
      const pv = (f: TagField): Num => at(f, prevEnd)?.val ?? null
      balPrev = { end: prevEnd, assets: pv('assets'), liab: pv('liab'), debt: debtAt(pv), equity: pv('equity') }
    }
  } else flags.add('no_balance')

  // Shares: dei cover-page counts summed over the newest filing (one fact per class), else balance, else diluted.
  let shares: Series['shares'] = null
  const dei = instants('sharesDei')
  const allDei = facts.facts?.dei?.EntityCommonStockSharesOutstanding?.units?.shares
  if (dei.length && Array.isArray(allDei)) {
    const top = dei.sort((a, b) => b.filed.localeCompare(a.filed) || b.end.localeCompare(a.end))[0]
    const same = allDei.filter(f => f.accn === top.accn && f.end === top.end && typeof f.val === 'number' && Number.isFinite(f.val))
    const sum = same.reduce((s, f) => s + (f.val as number), 0)
    if (sum > 0 && (!bal || ms(top.end) >= ms(bal.end) - 400 * DAY)) {
      shares = { val: sum, end: top.end, src: 'dei' }
      srcFor.set('shares', top)
    }
  }
  if (!shares && bal) {
    const p = at('sharesBal', bal.end)
    if (p && p.val > 0) { shares = { val: p.val, end: p.end, src: 'balance' }; srcFor.set('shares', p) }
  }
  if (!shares) {
    const p = [...pick.sharesDil.values()].filter(x => x.start && x.val > 0).sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed))[0]
    if (p) { shares = { val: p.val, end: p.end, src: 'diluted' }; srcFor.set('shares', p) }
  }
  if (!shares) flags.add('shares_unknown')

  const src: Series['src'] = {}
  for (const [k, p] of srcFor) src[k] = metaOf(p)
  const cik = String(facts.cik ?? '').replace(/\D/g, '')
  return {
    v: 1, cik: cik ? cik.padStart(10, '0') : '', taxonomy, currency, ttm, ttmPrev, fy, q, bal, balPrev, shares, src,
    flags: [...flags].sort(),
  }
}
