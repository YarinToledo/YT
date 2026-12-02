// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** The long-term rule screen (final spec v1 §3.5–3.7, invest3-merged §2.6): sector statistics and emulated grades,
 * one company's rule checks against a rule set (V1 lifted by upgradeV1, or V2), and the screen status and order.
 * Pure (synced to Deno): imports only ./ltTypes, ./ltCriteria, ./ltValue, ./marketClock and ./shareClass.
 * Missing data gives 'na' or 'unknown', never a pass. A rule in mode 'off' is left out of the row.
 * Every status here is a check of the course lessons' rules, not a recommendation. */
import type { GrowthKey, LtCriteria, LtCriteriaV1, ProfKey, ValKey } from './ltCriteria.ts'
import { upgradeV1 } from './ltCriteria.ts'
import type { Est, Grade, LtInputs, LtMetrics, LtSectorMed, RuleItem, RuleMode, RuleResult, RuleStatus, ScreenRow, ScreenStatus } from './ltTypes.ts'
import { GRADES, gradeRank, inputEstimates } from './ltTypes.ts'
import { courseValue, valueByMethod, valueOpts } from './ltValue.ts'
import { sessionsBetween } from './marketClock.ts'
import { companyKey } from './shareClass.ts'

export type StatKey = ProfKey | GrowthKey | ValKey | 'cashDebt'
export const STAT_KEYS: readonly StatKey[] = ['gm', 'om', 'nm', 'ocfm', 'roe', 'roa', 'revY', 'revQ', 'epsY', 'fcfY', 'pe', 'ps', 'cashDebt']
/** Lower is better for these: their percentile is 1 − pct (spec §3.5). */
const LOWER_BETTER: ReadonlySet<StatKey> = new Set<StatKey>(['pe', 'ps'])
/** Keys that need a fresh price (spec §3.5: stale prices are left out of P/E and P/S stats). */
const PRICE_KEYS: ReadonlySet<StatKey> = new Set<StatKey>(['pe', 'ps'])
/** Keys that mean nothing for banks and insurers (spec §3.5: fin rows skip gm, cashDebt). */
const FIN_SKIP: ReadonlySet<StatKey> = new Set<StatKey>(['gm', 'cashDebt'])

/** 21 quantiles (0, 5 … 100%) of one metric over n companies, ascending. */
export interface KeyStat { n: number; q: number[] }
export type KeyStats = Partial<Record<StatKey, KeyStat>>
export interface SectorStats { minN: number; universe: KeyStats; sectors: Record<string, KeyStats> }

/** The caller's clock: today's ET day, and sessions since a price day (null when unknown). Built from marketClock by
 * default; a null age counts as stale. */
export interface LtRulesCtx {
  today: string
  sessionAge?: (day: string | null) => number | null
  /** Per-sector SA medians (lt_sector_medians) used when the stock's own inputs carry none. */
  sectorMed?: LtSectorMed | null
  /** The value result the gate reads when value.method is not eps5y_pe_wacc (ltValue.valueByMethod). Omitted: the
   * course calculator runs here for eps5y_pe_wacc and the rule is unknown for other methods. */
  value?: { pass: boolean; marginPct: number } | null
  /** Lesson 5's second way (ltValue.secondWayValue), shown as INFO when value.secondWay.mode is on. */
  secondWay?: { pass: boolean; marginPct: number; buyBelow: number; label: string } | null
}

/** A rule set of either stored format, in the V2 shape (V1 keeps its meaning through upgradeV1). */
export const asV2 = (c: LtCriteria | LtCriteriaV1): LtCriteria => (c.v === 1 ? upgradeV1(c) : c)

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const num = (x: unknown): number | null => (finite(x) ? x : null)
const on = (mode: RuleMode) => mode !== 'off'
const yes = (b: boolean) => (b ? 1 : 0)

/** Sessions from `day` to `today` by the NYSE calendar; null when the day is missing or not a valid day. */
export function sessionAgeFrom(today: string): (day: string | null) => number | null {
  return day => {
    if (!day) return null
    try { return sessionsBetween(day, today) } catch { return null }
  }
}

// ---- Sector statistics and grades (spec §3.5) ----

/** Quantile at p (0…1) of an ascending list, linear between ranks. */
export function quantile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN
  const i = (sorted.length - 1) * Math.min(1, Math.max(0, p)), lo = Math.floor(i), hi = Math.ceil(i)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo)
}
export const quantiles21 = (values: number[]): number[] => {
  const s = [...values].sort((a, b) => a - b)
  return Array.from({ length: 21 }, (_, k) => quantile(s, k / 20))
}

/** Percentile of x (0…1) by interpolation between the 21 quantiles; ties take the middle of the equal run. */
export function pctOf(x: number, q: number[]): number {
  const last = q.length - 1
  if (x < q[0]) return 0
  if (x > q[last]) return 1
  const lo = q.findIndex(v => v >= x)
  if (q[lo] === x) return (lo + q.lastIndexOf(x)) / 2 / 20
  return (lo - 1 + (x - q[lo - 1]) / (q[lo] - q[lo - 1])) / 20
}

/** Grade of a percentile on the even 13-step scale: F … A+ (spec §3.5, A). */
export const gradeOf = (p: number): Grade => GRADES[Math.min(12, Math.max(0, Math.floor(13 * p)))]

/** The metric's value for the stats, or null when it is left out (stale price, P/E above peMax, financials). */
function statValue(m: LtMetrics, k: StatKey, c: LtCriteria, stale: boolean): number | null {
  const v = num(m[k])
  if (v == null) return null
  if (PRICE_KEYS.has(k) && stale) return null
  if (k === 'pe' && (v <= 0 || v > c.stats.peMax)) return null
  if (m.fin && FIN_SKIP.has(k)) return null
  return v
}

const isStale = (m: LtMetrics, c: LtCriteria, ctx: LtRulesCtx): boolean => {
  if (m.price == null) return false
  const age = (ctx.sessionAge ?? sessionAgeFrom(ctx.today))(m.day)
  return age == null || age > c.stats.maxPriceAgeSessions
}

/** Per-sector and universe quantiles of every stat key. One row per company (share classes merged by companyKey). */
export function sectorStats(metrics: LtMetrics[], crit: LtCriteria | LtCriteriaV1, ctx: LtRulesCtx): SectorStats {
  const c = asV2(crit)
  const seen = new Set<string>()
  const uni: Partial<Record<StatKey, number[]>> = {}
  const bySector: Record<string, Partial<Record<StatKey, number[]>>> = {}
  for (const m of metrics) {
    const key = companyKey(m.s)
    if (seen.has(key)) continue
    seen.add(key)
    const stale = isStale(m, c, ctx)
    for (const k of STAT_KEYS) {
      const v = statValue(m, k, c, stale)
      if (v == null) continue
      ;(uni[k] ??= []).push(v)
      if (m.sector) ((bySector[m.sector] ??= {})[k] ??= []).push(v)
    }
  }
  const toStats = (o: Partial<Record<StatKey, number[]>>): KeyStats => {
    const out: KeyStats = {}
    for (const k of STAT_KEYS) { const vs = o[k]; if (vs?.length) out[k] = { n: vs.length, q: quantiles21(vs) } }
    return out
  }
  const sectors: Record<string, KeyStats> = {}
  for (const [s, o] of Object.entries(bySector)) sectors[s] = toStats(o)
  return { minN: c.stats.minSectorN, universe: toStats(uni), sectors }
}

/** The stat a company is compared with: its sector when it has ≥ minN values, else the universe (A). */
export function statFor(stats: SectorStats, sector: string | null, k: StatKey): { st: KeyStat; src: 'sector' | 'universe' } | null {
  const s = sector ? stats.sectors[sector]?.[k] : undefined
  if (s && s.n >= stats.minN) return { st: s, src: 'sector' }
  const u = stats.universe[k]
  return u ? { st: u, src: 'universe' } : null
}

/** An SA sector median no older than stats.saMedianMaxDays on today; null otherwise. */
export function freshSectorMed(med: LtSectorMed | null | undefined, c: LtCriteria, today: string): LtSectorMed | null {
  if (!med) return null
  const age = (Date.parse(today + 'T00:00:00Z') - Date.parse(med.asOf + 'T00:00:00Z')) / 86_400_000
  return Number.isFinite(age) && age >= 0 && age <= c.stats.saMedianMaxDays ? med : null
}

/** One metric against its sector: value, median (SA when given), n, percentile (1 − pct for P/E, P/S), better. */
function item(m: LtMetrics, k: StatKey, stats: SectorStats, saMed: number | null, stale: boolean): RuleItem {
  const val = m.fin && FIN_SKIP.has(k) ? null : PRICE_KEYS.has(k) && stale ? null : num(m[k])
  const ref = statFor(stats, m.sector, k)
  const raw = val != null && ref ? pctOf(val, ref.st.q) : null
  const pct = raw == null ? null : LOWER_BETTER.has(k) ? 1 - raw : raw
  const med = saMed ?? (ref ? ref.st.q[10] : null)
  const medSrc: RuleItem['medSrc'] = saMed != null ? 'sa' : ref?.src ?? 'sector'
  const better = val == null || med == null ? null : LOWER_BETTER.has(k) ? val < med : val > med
  return { k, val, med, medSrc, pct, n: ref?.st.n ?? 0, better }
}

/** Σw·pct ÷ Σw over the items with a percentile; null when none has one. */
function factorOf(items: RuleItem[], weights?: number[]): number | null {
  let sw = 0, s = 0
  items.forEach((it, i) => { const w = weights?.[i] ?? 1; if (it.pct != null && w > 0) { sw += w; s += w * it.pct } })
  return sw > 0 ? s / sw : null
}

// ---- Helpers on the typed inputs (invest3-merged §3.3; kept local so the rules do not wait for ltValue v2) ----

/** PEG on the SA basis: forward P/E ÷ LTG %; null when either is ≤ 0. */
export const pegOf = (fwdPe: number, ltgPct: number): number | null => (fwdPe > 0 && ltgPct > 0 ? fwdPe / ltgPct : null)
/** |adjusted ÷ GAAP EPS − 1| × 100; null when GAAP EPS ≤ 0. */
export const gaapGapOf = (gaapEps: number, adjEps: number): number | null => (gaapEps > 0 ? Math.abs(adjEps / gaapEps - 1) * 100 : null)

/** The first estimate year the rules read: the single-analyst year is ignored when the rule set says so. */
export function firstYear(ests: Est[], ignoreSingle: boolean): Est | null {
  const e = ests[0]
  return e && finite(e.avg) && e.avg > 0 && !(ignoreSingle && e.analysts === 1) ? e : null
}

// ---- One company (spec §3.6, invest3-merged §2.6) ----

const rule = (id: string, mode: RuleMode, st: RuleStatus, v: RuleResult['v'] = {}, items?: RuleItem[]): RuleResult =>
  items ? { id, mode, st, v, items } : { id, mode, st, v }
const cmp = (ok: boolean): RuleStatus => (ok ? 'pass' : 'fail')

/** Check one company against the rule set. stats from sectorStats over the same universe; inputs are the user's typed
 * figures and checklist (lt_inputs.data) or null. */
export function screenOne(m: LtMetrics, stats: SectorStats, crit: LtCriteria | LtCriteriaV1, inputs: LtInputs | null | undefined, ctx: LtRulesCtx): ScreenRow {
  const c = asV2(crit)
  const inp = inputs ?? null
  const rules: RuleResult[] = []
  const flags: string[] = []
  const short = new Set<string>()
  const add = (r: RuleResult) => { if (on(r.mode)) rules.push(r) }
  const stale = isStale(m, c, ctx)
  if (stale) flags.push('stale_price')
  const sa = freshSectorMed(inp?.sectorMed ?? ctx.sectorMed, c, ctx.today)
  if (!sa && (inp?.sectorMed ?? ctx.sectorMed)) flags.push('sa_median_stale')
  const price = finite(m.price) && m.price > 0 ? m.price : null
  const ests = inp ? inputEstimates(inp) : []
  const fy1 = firstYear(ests, c.analysts.ignoreSingle)
  const adj = finite(inp?.ttmEpsAdj) ? inp!.ttmEpsAdj! : null

  // Market cap: the ~$300M MUST floor and the $2B SHOULD line.
  const cap = num(m.cap)
  add(rule('cap', c.cap.mode, cap == null ? 'unknown' : cmp(cap >= c.cap.min), { cap, min: c.cap.min }))
  if (cap != null && cap < c.cap.min && cap >= 0.9 * c.cap.min) short.add('cap')
  add(rule('capPreferred', c.cap.preferredMode, cap == null ? 'unknown' : cmp(cap >= c.cap.preferredMin), { cap, min: c.cap.preferredMin }))
  if (cap != null && cap < c.cap.smallUnder) flags.push('small_cap')

  // Profitable: TTM net income and EPS above 0.
  const ni = num(m.ni), eps = num(m.eps)
  const loss = (ni != null && ni <= 0) || (eps != null && eps <= 0)
  add(rule('profit', c.profit.mode, loss ? 'fail' : ni == null || eps == null ? 'unknown' : 'pass', { ni, eps }))

  // Emulated grades: sector-relative percentiles of each key; an SA median replaces the computed one for `better`.
  const saFor = (k: StatKey): number | null => k === 'pe' ? num(sa?.peTtm) : k === 'nm' && finite(sa?.nmPct) ? sa!.nmPct! / 100 : null
  const groups = { prof: c.prof, growth: c.growth, val: c.val } as const
  const factors: Record<keyof typeof groups, number | null> = { prof: null, growth: null, val: null }
  const grades: ScreenRow['grades'] = { prof: null, growth: null, val: null }
  const allItems: RuleItem[] = []
  for (const g of ['prof', 'growth', 'val'] as const) {
    const gc = groups[g]
    const items = (gc.keys as StatKey[]).map(k => item(m, k, stats, saFor(k), stale))
    if (g !== 'val') allItems.push(...items)
    const f = factorOf(items, g === 'val' ? c.val.weights : undefined)
    factors[g] = f
    const grade = f == null ? null : gradeOf(f)
    grades[g] = grade
    const st: RuleStatus = grade == null ? 'unknown' : cmp(gradeRank(grade) >= gradeRank(gc.minGrade))
    if (grade != null && gradeRank(grade) === gradeRank(gc.minGrade) - 1) short.add(g)
    add(rule(g, gc.mode, st, { grade, min: gc.minGrade, factor: f }, items))
  }

  // Share of the profitability and growth keys that beat the sector median.
  const known = allItems.filter(i => i.better != null)
  const share = known.length ? known.filter(i => i.better).length / known.length : null
  add(rule('sector', c.sector.mode, share == null ? 'unknown' : cmp(share >= c.sector.minShareAboveMedian), { share, min: c.sector.minShareAboveMedian, n: known.length }))

  // Net margin against the sector median (SA when fresh, else the computed stat).
  const nmItem = item(m, 'nm', stats, saFor('nm'), stale)
  add(rule('netMargin', c.netMargin.mode, nmItem.better == null ? 'na' : cmp(nmItem.val! >= nmItem.med!), { nm: nmItem.val, med: nmItem.med, medSrc: nmItem.medSrc }))

  // EPS long-term growth (3–5Y CAGR) against the sector's.
  const ltg = num(inp?.ltgPct), ltgMed = num(sa?.ltgPct)
  add(rule('ltg', c.ltg.mode, ltg == null || ltgMed == null ? 'unknown' : cmp(ltg >= ltgMed), { ltgPct: ltg, med: ltgMed }))

  // PEG (forward P/E ÷ LTG) against the sector's PEG Non-GAAP (FWD); equal passes (A).
  const fwdPe = price != null && fy1 ? price / fy1.avg : null
  const pegMed = num(sa?.pegFwd)
  const peg = fwdPe != null && ltg != null ? pegOf(fwdPe, ltg) : null
  const pegSt: RuleStatus = fwdPe == null || ltg == null || pegMed == null ? 'unknown' : ltg <= 0 ? 'na' : cmp(peg! <= pegMed + 1e-9)
  add(rule('peg', c.peg.mode, pegSt, { peg, med: pegMed, fwdPe, ltgPct: ltg }))

  // Forward EPS rises: FY1 above TTM EPS (same basis when an adjusted TTM EPS is typed), FY2 above FY1.
  const base = fy1?.basis === 'adjusted' && adj != null ? adj : eps
  const fy2 = ests[1] && finite(ests[1].avg) ? ests[1] : null
  const fwdSt: RuleStatus = fy1 == null || base == null ? 'unknown' : base <= 0 ? 'na' : cmp(fy1.avg > base && (fy2 == null || fy2.avg > fy1.avg))
  add(rule('fwd', c.fwd.mode, fwdSt, { eps: base, fy1: fy1?.avg ?? null, fy2: fy2?.avg ?? null }))

  // Forward P/E path against the sector forward median (INFO).
  const secFwd = num(sa?.peFwd)
  if (on(c.fwdPath.mode)) {
    const pts = price == null ? [] : ests.filter(e => finite(e.avg) && e.avg > 0).map(e => ({ label: e.label, pe: price / e.avg, analysts: e.analysts }))
    if (!pts.length || secFwd == null) add(rule('fwdPath', c.fwdPath.mode, 'unknown', { sectorFwdPe: secFwd }))
    else {
      const kept = pts.filter(p => p.analysts >= c.fwdPath.ignoreYearUnder)
      const firstIdx = kept.findIndex(p => p.pe <= secFwd)
      const within = kept.slice(0, c.fwdPath.focusYears).some(p => p.pe <= secFwd)
      const falling = kept.length > 1 && kept.every((p, i) => i === 0 || p.pe < kept[i - 1].pe)
      const secTtm = num(sa?.peTtm)
      add(rule('fwdPath', c.fwdPath.mode, kept.length ? cmp(within) : 'unknown', {
        sectorFwdPe: secFwd, kept: kept.length, dropped: pts.length - kept.length, withinFocus: yes(within),
        firstAtOrBelow: firstIdx < 0 ? null : kept[firstIdx].label, yearsToSector: firstIdx < 0 ? null : firstIdx + 1, falling: yes(falling),
        path: kept.map(p => p.pe.toFixed(2)).join(' → '),
        sectorOutlook: secTtm == null ? null : secFwd > secTtm ? 'worse' : 'not_worse',
      }))
    }
  }

  // P/E against the sector (INFO); non-GAAP when typed and preferred. A P/E under goodAbsolutePe gets a badge.
  const peNon = price != null && adj != null && adj > 0 ? price / adj : null
  const pe = c.peVsSector.preferNonGaap && peNon != null ? peNon : num(m.pe)
  const peRef = statFor(stats, m.sector, 'pe')
  const peMed = num(sa?.peTtm) ?? (peRef ? peRef.st.q[10] : null)
  const good = c.peVsSector.goodAbsolutePe
  const under = pe != null && good != null && pe > 0 && pe < good
  if (under) flags.push('pe_under_good_absolute')
  const growthAbove = ltg != null && ltgMed != null ? ltg > ltgMed : null
  const peSt: RuleStatus = pe == null || peMed == null ? 'unknown' : cmp(pe <= peMed || (c.peVsSector.allowPremiumIfGrowthAbove && growthAbove === true))
  add(rule('peVsSector', c.peVsSector.mode, peSt, {
    pe, basis: pe != null && pe === peNon ? 'non_gaap' : 'gaap', med: peMed, medSrc: sa?.peTtm != null ? 'sa' : peRef?.src ?? null,
    growthAbove: growthAbove == null ? null : yes(growthAbove), under: under ? good : null,
  }))

  // GAAP vs non-GAAP EPS gap: a large gap must be investigated.
  if (on(c.gaapGap.mode)) {
    let st: RuleStatus = 'unknown', gap: number | null = null
    if (eps != null && adj != null) {
      if (eps <= 0) { st = adj > 0 ? 'fail' : 'na'; if (adj > 0) flags.push('gaap_loss') }
      else { gap = gaapGapOf(eps, adj); st = cmp(gap! < c.gaapGap.flagPct) }
    }
    if (st === 'fail' && gap != null) flags.push('gaap_gap')
    add(rule('gaapGap', c.gaapGap.mode, st, { gapPct: gap, flagPct: c.gaapGap.flagPct, gaapEps: eps, adjEps: adj }))
  }

  // Debt: cash + short-term investments ≥ debt, or (gross or net) debt ÷ cap ≤ maxDebtToCap. Never a veto.
  {
    const dc = num(m.debtCap), cd = num(m.cashDebt)
    let st: RuleStatus = 'unknown', ratio: number | null = null
    const f: string[] = []
    if (m.fin) st = 'na'
    else {
      // Cash coverage decides on its own and needs no market cap; the ratio branch needs debt ÷ cap.
      const covered = dc === 0 || (cd != null && cd >= 1)
      if (dc != null) {
        const netCap = cd != null ? dc * (1 - cd) : null
        ratio = c.debt.basis === 'net' ? netCap : dc
        if (c.debt.flagDebtAboveCash && dc > 0 && cd != null && cd < 1) f.push('debt_above_cash')
        if (c.debt.flagNetDebtAboveCap && (netCap ?? 0) > 1) f.push('net_debt_above_cap')
      } else if (c.debt.flagDebtAboveCash && cd != null && cd < 1) f.push('debt_above_cash')
      st = covered ? 'pass' : ratio == null ? 'unknown' : cmp(ratio <= c.debt.maxDebtToCap + 1e-12)
    }
    flags.push(...f)
    add(rule('debt', c.debt.mode, st, { debtCap: dc, cashDebt: cd, ratio, basis: c.debt.basis, max: c.debt.maxDebtToCap, ...(f.length ? { flags: f.join(',') } : {}) }))
  }

  // Operating cash flow ÷ net income; not applicable when net income ≤ 0.
  const ocfNi = num(m.ocfNi)
  add(rule('ocfNi', c.ocfNi.mode, ocfNi != null ? cmp(ocfNi >= c.ocfNi.min - 1e-12) : ni != null && ni <= 0 ? 'na' : 'unknown', { ocfNi, min: c.ocfNi.min }))

  // Current and quick ratio.
  const cur = num(m.curRatio)
  add(rule('current', c.current.mode, cur == null ? 'unknown' : cmp(cur >= c.current.min), { curRatio: cur, min: c.current.min }))
  if (cur != null && c.current.flagAbove != null && cur > c.current.flagAbove) flags.push('current_above')
  const quick = num(m.quick)
  add(rule('quick', c.quick.mode, quick == null ? 'unknown' : cmp(quick >= c.quick.min), { quick, min: c.quick.min }))

  // Trend: the full check needs the annual statements (Stock tab); here only a margin drop is known to fail it.
  {
    const gmT = num(m.gmTrend)
    const drop = gmT != null && gmT * 100 < -c.trend.flagMarginDropPts
    if (drop) flags.push('margin_drop')
    add(rule('trend', c.trend.mode, drop ? 'fail' : 'unknown', { gmTrend: gmT, liabChg: num(m.liabChg), buyback: num(m.buyback), profYears: num(m.profYears) }))
  }

  // Value: the gating calculator (value.method).
  if (on(c.value.mode)) {
    let st: RuleStatus = 'unknown'
    const v: RuleResult['v'] = { method: c.value.method, min: c.value.minMarginPct }
    if (ctx.value !== undefined) {
      if (ctx.value) { st = cmp(ctx.value.pass); v.marginPct = ctx.value.marginPct }
    } else if (c.value.method === 'eps5y_pe_wacc' && inp) {
      const r = courseValue({ price, eps, inputs: inp }, valueOpts(c))
      if (r.ok) { st = cmp(r.value.pass); v.marginPct = r.value.marginPct[c.value.checkAt]; if (r.value.warnings.length) v.warnings = r.value.warnings.join(',') }
      else v.missing = r.missing.join(',')
    }
    add(rule('value', c.value.mode, st, v))
  }
  if (on(c.value.secondWay.mode)) {
    const w = ctx.secondWay
    add(rule('secondWay', c.value.secondWay.mode, w ? cmp(w.pass) : 'unknown', w ? { marginPct: w.marginPct, buyBelow: w.buyBelow, label: w.label } : {}))
  }

  // Analysts on the first estimate year: under warnUnder fails the MUST, under cautionUnder the SHOULD.
  const n = ests[0] && finite(ests[0].analysts) ? ests[0].analysts : null
  add(rule('analysts', c.analysts.mode, n == null ? 'unknown' : cmp(n >= c.analysts.warnUnder), { analysts: n, min: c.analysts.warnUnder }))
  add(rule('coverage', c.analysts.cautionMode, n == null ? 'unknown' : cmp(n >= c.analysts.cautionUnder), { analysts: n, min: c.analysts.cautionUnder }))

  // The manual checklist.
  const cl = inp?.checklist
  const bull = num(cl?.articlesBull), bear = num(cl?.articlesBear)
  add(rule('articles', c.articles.mode, bull == null || bear == null ? 'unknown'
    : cmp(bull >= c.articles.minBullish && bear >= c.articles.minBearish && bull + bear >= c.articles.minTotal), { bull, bear, minTotal: c.articles.minTotal }))
  const filled = (s: string | undefined) => !!s && s.trim().length > 0
  const thesisDone = filled(cl?.thesis) && (!c.thesis.requireRisks || filled(cl?.risks))
  add(rule('thesis', c.thesis.mode, thesisDone ? 'pass' : 'unknown', { thesis: yes(filled(cl?.thesis)), risks: yes(filled(cl?.risks)), requireRisks: yes(c.thesis.requireRisks) }))
  if (on(c.riskFlags.mode)) {
    const country = c.riskFlags.country && cl?.countryRisk != null ? cl.countryRisk : null
    const cyclical = c.riskFlags.cyclical && cl?.cyclical != null ? cl.cyclical : null
    if (country) flags.push('country_risk')
    if (cyclical) flags.push('cyclical')
    const st: RuleStatus = country == null && cyclical == null ? 'unknown' : country || cyclical ? 'fail' : 'pass'
    add(rule('riskFlags', c.riskFlags.mode, st, { country: country == null ? null : yes(country), cyclical: cyclical == null ? null : yes(cyclical) }))
  }
  if (c.signals.chart) add(rule('chart', 'info', cl?.chartViewed ? 'pass' : 'unknown', { viewed: cl?.chartViewed == null ? null : yes(cl.chartViewed) }))

  // Status (spec §3.7): all gates pass → pass; one gate one step short → near; a gate fails → fail; a gate unknown → data.
  const gates = rules.filter(r => r.mode === 'gate')
  const failing = gates.filter(r => r.st === 'fail')
  let status: ScreenStatus
  if (failing.length === 0) status = gates.some(r => r.st === 'unknown' || r.st === 'na') ? 'data' : 'pass'
  else if (failing.length === 1 && short.has(failing[0].id)) { status = 'near'; flags.push('one_step_short:' + failing[0].id) }
  else status = 'fail'

  const passedScore = rules.filter(r => r.mode === 'score' && r.st === 'pass').length
  const fs = [factors.prof, factors.growth, factors.val].filter(finite)
  const score = passedScore + (fs.length ? fs.reduce((a, b) => a + b, 0) / fs.length : 0)
  return { s: m.s, status, score, valFactor: factors.val, grades, rules, flags: [...new Set(flags)] }
}

// ---- Order (spec §3.7) ----

const STATUS_RANK: Record<ScreenStatus, number> = { pass: 0, near: 1, data: 2, fail: 3 }
/** status, then valuation factor descending ("value first", growth@05:56–06:01), then score, then symbol. */
export function compareRows(a: ScreenRow, b: ScreenRow): number {
  return STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
    (b.valFactor ?? -1) - (a.valFactor ?? -1) ||
    b.score - a.score ||
    (a.s < b.s ? -1 : a.s > b.s ? 1 : 0)
}
export const orderRows = (rows: ScreenRow[]): ScreenRow[] => [...rows].sort(compareRows)

/** Screen a universe: stats over all of it, every company checked, rows in screen order. */
/** ctx.value and ctx.secondWay from ltValue.valueByMethod (lesson 5's second way counted from ctx.today), so every
 * caller gates on the same calculator; the course calculator stays inside screenOne for its warnings and missing list. */
export function valueCtx(m: LtMetrics, c: LtCriteria, inputs: LtInputs | null | undefined, today: string): Pick<LtRulesCtx, 'value' | 'secondWay'> {
  if (!inputs) return {}
  const v = valueByMethod(c, { price: m.price, eps: m.eps, inputs, asOf: today })
  const value = c.value.method === 'eps5y_pe_wacc' ? undefined : v.gate.ok ? { pass: v.gate.pass, marginPct: v.gate.marginPct } : null
  const w = v.secondWay
  const secondWay = w?.ok ? { pass: w.value.pass, marginPct: w.value.marginPct, buyBelow: w.value.buyBelow, label: w.value.label } : null
  return { value, secondWay }
}

export function screenAll(metrics: LtMetrics[], crit: LtCriteria | LtCriteriaV1, inputs: Record<string, LtInputs | null | undefined>, ctx: LtRulesCtx): ScreenRow[] {
  const c = asV2(crit)
  const stats = sectorStats(metrics, c, ctx)
  const base = { today: ctx.today, sessionAge: ctx.sessionAge, sectorMed: ctx.sectorMed }
  // One entry per company, as the app's inputsFor: inputs saved under another share class (GOOG for GOOGL) apply too.
  // Callers pass the newest row per company (latestInputs); an exact symbol match wins over another class.
  const byCo = new Map<string, LtInputs>()
  for (const [k, v] of Object.entries(inputs)) if (v && (k === companyKey(k) || !byCo.has(companyKey(k)))) byCo.set(companyKey(k), v)
  return orderRows(metrics.map(m => {
    const inp = byCo.get(companyKey(m.s)) ?? null
    return screenOne(m, stats, c, inp, { ...base, ...valueCtx(m, c, inp, ctx.today) })
  }))
}
