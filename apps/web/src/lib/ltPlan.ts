/** Long-term plan: the diversification lesson's allocation filled from the screen, the Top-10 list and the holdings.
 * App-only (not synced), but pure: no React, i18n, storage or clock.
 * risk-diversification frame 00-00: QQQ 15, SPY 15, IWM 10, SMH 10 (@01:03–02:29) + 10 single stocks at 5%;
 * 6–7% for a high-conviction name (@02:41–02:52); 2.5–3% under $1B market cap (@02:54–03:11); when one stock leaves
 * the standard size the others adjust so the total stays 100% (@03:53–04:00); spread across sectors (@04:11–04:32);
 * an optional options sleeve of 15–20% comes out of the single stocks (@04:34–05:21).
 * Slots are rule checks from the lessons, not recommendations; reasons are English codes for the UI dictionary. */
import type { AllocModel, CoreSlot, Held, Plan, Profile } from './allocation'
import { buildPlan } from './allocation'
import type { LtCriteria } from './ltCriteria'
import { LT_CRITERIA_V2 } from './ltCriteria'
import type { LtInputs, LtMetrics, LtPins, Num, ScreenRow, ScreenStatus } from './ltTypes'
import { emptyPins } from './ltTypes'
import { calendarKnown, firstSessionOfYear, israelTime, REGULAR_OPEN_ET } from './marketClock'
import { companyKey } from './shareClass'

export interface PlanCandidate {
  s: string
  sector: string | null
  cap: Num
  /** Screen status; null when the name was not screened (no metrics). */
  status: ScreenStatus | null
  valFactor?: Num
  score?: number | null
  /** Held as an open LONG_TERM position. */
  held?: boolean
  top10?: boolean
  /** TTM net income > 0; null when unknown. */
  profitable?: boolean | null
  /** TTM P/E for the Top-10 "roughly under 30" check: non-GAAP when ttmEpsAdj is typed, else GAAP (A; top10Pe). */
  pe?: Num
}

/** pin = included pin; A held and (Top 10 or passes); B Top 10 and passes; C Top 10 only; D passes. */
export type SlotGroup = 'pin' | 'A' | 'B' | 'C' | 'D'
export type SlotTag = 'pinned' | 'held' | 'top10' | 'pass' | 'conviction' | 'small' | 'valuation_warning' | 'not_screened' | 'needs_data'
  | 'below_preferred_cap' | 'cap_unknown' | 'sector_unknown' | 'unprofitable'
  | 'pe_above_top10_max'  // a Top 10 name with P/E above review.topTen.maxPe (invest-workshop-2@0:50:41–0:52:15)
export type SkipReason = 'excluded' | 'core_etf' | 'below_floor' | 'sector_cap' | 'slots_full'
export type PlanWarning =
  | 'core_over_100'              // core ETFs + options sleeve exceed 100%
  | 'fixed_over_sleeve'          // conviction and small-cap slots alone exceed the stock sleeve: all scaled down
  | 'cash_from_caps'             // the 7% stock cap or the sector cap left part of a full sleeve as cash
  | 'conviction_outside_lesson'  // model conviction % outside 6–7
  | 'small_cap_outside_lesson'   // model small-cap % outside 2.5–3
  | 'options_outside_lesson'     // options sleeve set, but outside 15–20
  | 'unprofitable_over'          // unprofitable names above 10% of the plan
  | 'all_tech'                   // every single-stock slot is in TECH_SECTORS (invest-workshop-2@1:46:32–1:47:07, @1:48:39–1:48:43)

export interface Slot {
  s: string
  group: SlotGroup
  /** Final weight, % of the plan base. */
  pct: number
  /** Weight before the rescale (base, conviction or small-cap size). */
  plannedPct: number
  conviction: boolean
  small: boolean
  sector: string | null
  cap: Num
  status: ScreenStatus | null
  tags: SlotTag[]
}
export interface Skipped { s: string; reason: SkipReason; group: SlotGroup; sector: string | null }

export interface SlotOptions {
  core: CoreSlot[]
  slots: number
  convictionPct: number
  optionsPct: number
  maxStockPct: number
  smallCapPct: number
  smallCapUnder: number
  maxSectorPct: number | null
  /** MUST floor (~$300M): smaller names are skipped. */
  hardMinCap: number
  /** SHOULD line ($2B): smaller names get a tag. */
  preferredMinCap: number
  maxUnprofitablePct: number
  /** portfolio.requireNonTech: warn when every slot is a tech name. */
  requireNonTech: boolean
  /** review.topTen.maxPe: Top 10 names above it get a tag; null = off. */
  top10MaxPe: number | null
  lesson: { convictionPctMin: number; convictionPctMax: number; smallCapPctMin: number; smallCapPctMax: number; optionsPctMin: number; optionsPctMax: number }
}

export interface SlotProposal {
  corePct: number
  optionsPct: number
  /** 100 − core − options: the single-stock part. */
  sleevePct: number
  /** sleevePct ÷ slots (10 × 5% by default). */
  basePct: number
  slots: Slot[]
  skipped: Skipped[]
  /** Unfilled part of the sleeve. */
  cashPct: number
  full: boolean
  sectors: { sector: string; pct: number; over: boolean }[]
  unprofitablePct: number
  warnings: PlanWarning[]
  /** Slot weights for allocation.buildPlan (PlanInput.stockTargets), in slot order. */
  stockTargets: Record<string, number>
}

const EPS = 1e-9

/** Weights from the saved allocation model (prefs.allocModel), floors and lesson ranges from the rule set. */
export function slotOptions(model: AllocModel, c: LtCriteria = LT_CRITERIA_V2): SlotOptions {
  const p = c.portfolio
  return {
    core: model.core,
    slots: model.slots ?? p.slots,
    // A: 6.5 = the middle of the lesson's 6–7%.
    convictionPct: model.convictionPct ?? (p.convictionPctMin + p.convictionPctMax) / 2,
    optionsPct: model.optionsPct ?? 0,
    maxStockPct: model.maxStockPct,
    smallCapPct: model.smallCapPct,
    smallCapUnder: model.smallCapUnder,
    // A: the lesson gives no number for the sector spread; the model's 30% is the planner default.
    maxSectorPct: Number.isFinite(model.maxSectorPct) && model.maxSectorPct > 0 ? model.maxSectorPct : null,
    hardMinCap: c.cap.mode === 'off' ? 0 : c.cap.min,
    preferredMinCap: c.cap.preferredMode === 'off' ? 0 : c.cap.preferredMin,
    maxUnprofitablePct: c.profit.maxUnprofitableWeightPct,
    requireNonTech: c.portfolio.requireNonTech,
    top10MaxPe: c.review.topTen.maxPe,
    lesson: { convictionPctMin: p.convictionPctMin, convictionPctMax: p.convictionPctMax, smallCapPctMin: p.smallCapPctMin, smallCapPctMax: p.smallCapPctMax, optionsPctMin: p.optionsPctMin, optionsPctMax: p.optionsPctMax },
  }
}

const STATUS_RANK: Record<string, number> = { pass: 0, near: 1, data: 2, fail: 3 }
const statusRank = (s: ScreenStatus | null) => (s == null ? 4 : STATUS_RANK[s])
const GROUP_RANK: Record<SlotGroup, number> = { pin: 0, A: 1, B: 2, C: 3, D: 4 }

function mergeCandidate(a: PlanCandidate, b: PlanCandidate): PlanCandidate {
  const better = statusRank(b.status) < statusRank(a.status) ? b : a
  return {
    ...a,
    status: better.status, valFactor: better.valFactor ?? a.valFactor ?? b.valFactor, score: better.score ?? a.score ?? b.score,
    sector: a.sector ?? b.sector, cap: a.cap ?? b.cap,
    held: !!(a.held || b.held), top10: !!(a.top10 || b.top10),
    profitable: a.profitable ?? b.profitable,
    pe: a.pe ?? b.pe,
  }
}

/** A: GICS names (Wikipedia, ltDemo) plus FMP's 'Technology'; META and GOOGL sit in Communication Services
 * (invest-workshop-2@1:46:32–1:47:07 names no sector list). */
export const TECH_SECTORS: ReadonlySet<string> = new Set(['Information Technology', 'Technology', 'Communication Services'])

/** P/E for the Top-10 check: price ÷ the typed non-GAAP TTM EPS when there is one, else the GAAP TTM P/E (A: the
 * workshop mixed bases, invest-workshop-2@0:48:25–0:51:07). Null when neither is usable. */
export function top10Pe(m: Partial<Pick<LtMetrics, 'pe' | 'price'>> | undefined, ttmEpsAdj?: number): Num {
  if (ttmEpsAdj != null && ttmEpsAdj > 0 && m?.price != null && m.price > 0) return m.price / ttmEpsAdj
  return m?.pe != null && Number.isFinite(m.pe) ? m.pe : null
}

function groupOf(c: PlanCandidate, pinned: boolean): SlotGroup | null {
  const pass = c.status === 'pass'
  if (pinned) return 'pin'
  if (c.held && (c.top10 || pass)) return 'A'
  if (c.top10 && pass) return 'B'
  if (c.top10) return 'C'                      // Top 10 without a pass: kept (top10@05:30–05:57); warned when screened near/fail
  if (pass) return 'D'
  return null                                  // near, data or fail are never added automatically
}

/** Spread `target` over equal plain slots, each ≤ maxStock, keeping every sector ≤ maxSector (fixed slots count).
 * Slots in a binding sector get what the sector has left; the rest share the remainder. */
function waterFill(sectors: (string | null)[], target: number, maxStock: number, maxSector: number | null, used: Map<string, number>): number[] {
  const out = sectors.map(() => 0)
  let active = sectors.map((_, i) => i), remaining = target
  const left = new Map(used)
  while (active.length && remaining > EPS) {
    const x = remaining / active.length
    let worst: { sector: string; limit: number; n: number } | null = null
    if (maxSector != null) {
      const count = new Map<string, number>()
      for (const i of active) { const s = sectors[i]; if (s) count.set(s, (count.get(s) ?? 0) + 1) }
      for (const [s, n] of count) {
        const limit = Math.max(0, (maxSector - (left.get(s) ?? 0)) / n)
        if (limit < x - EPS && limit < maxStock - EPS && (!worst || limit < worst.limit)) worst = { sector: s, limit, n }
      }
    }
    if (worst) {
      const w = worst
      for (const i of active) if (sectors[i] === w.sector) out[i] = w.limit
      remaining -= w.limit * w.n
      left.set(w.sector, (left.get(w.sector) ?? 0) + w.limit * w.n)
      active = active.filter(i => sectors[i] !== w.sector)
      continue
    }
    const y = Math.min(x, maxStock)
    for (const i of active) out[i] = y
    remaining -= y * active.length
    active = []
  }
  return out
}

/** Fill the single-stock slots in priority order: included pins, then A > B > C > D; within a group passes first,
 * then the better valuation factor ("valuation first", growth@05:56–06:01), then the score.
 * Excluded pins never enter; near/data/fail names enter only as included pins. */
export function proposeSlots(cands: PlanCandidate[], o: SlotOptions, pins: LtPins = emptyPins()): SlotProposal {
  const warnings: PlanWarning[] = []
  const coreKeys = new Set(o.core.map(c => companyKey(c.symbol)))
  const include = pins.include.map(companyKey), exclude = new Set(pins.exclude.map(companyKey)), conviction = new Set(pins.conviction.map(companyKey))

  const byKey = new Map<string, PlanCandidate>()
  for (const c of cands) { const k = companyKey(c.s), prev = byKey.get(k); byKey.set(k, prev ? mergeCandidate(prev, c) : { ...c }) }
  for (const s of pins.include) { const k = companyKey(s); if (!byKey.has(k)) byKey.set(k, { s, sector: null, cap: null, status: null }) }

  const skipped: Skipped[] = []
  const queue: { k: string; c: PlanCandidate; group: SlotGroup }[] = []
  for (const [k, c] of byKey) {
    const group = groupOf(c, include.includes(k))
    if (!group) continue
    if (exclude.has(k)) { skipped.push({ s: c.s, reason: 'excluded', group, sector: c.sector }); continue }
    if (coreKeys.has(k)) { skipped.push({ s: c.s, reason: 'core_etf', group, sector: c.sector }); continue }
    queue.push({ k, c, group })
  }
  const vf = (x: Num | undefined) => (x == null || !Number.isFinite(x) ? -Infinity : x)
  queue.sort((a, b) =>
    GROUP_RANK[a.group] - GROUP_RANK[b.group] ||
    (a.group === 'pin' ? include.indexOf(a.k) - include.indexOf(b.k) : 0) ||
    statusRank(a.c.status) - statusRank(b.c.status) ||
    vf(b.c.valFactor) - vf(a.c.valFactor) ||
    vf(b.c.score) - vf(a.c.score) ||
    a.c.s.localeCompare(b.c.s))

  const corePct = o.core.reduce((s, c) => s + c.pct, 0)
  const optionsPct = Math.max(0, o.optionsPct)
  const rawSleeve = 100 - corePct - optionsPct
  if (rawSleeve < -EPS) warnings.push('core_over_100')
  const sleevePct = Math.max(0, rawSleeve)
  const nSlots = Math.max(0, Math.floor(o.slots))
  const basePct = nSlots > 0 ? sleevePct / nSlots : 0

  const slots: Slot[] = []
  const sectorSum = new Map<string, number>()
  for (const { k, c, group } of queue) {
    if (slots.length >= nSlots) { skipped.push({ s: c.s, reason: 'slots_full', group, sector: c.sector }); continue }
    if (c.cap != null && c.cap < o.hardMinCap) { skipped.push({ s: c.s, reason: 'below_floor', group, sector: c.sector }); continue }
    const conv = conviction.has(k)
    const small = c.cap != null && c.cap < o.smallCapUnder
    let w = conv ? o.convictionPct : basePct
    if (small) w = Math.min(w, o.smallCapPct)
    w = Math.min(w, o.maxStockPct)
    // A: the lesson only says to spread across sectors; the cap is checked with the pre-rescale weight.
    if (c.sector && o.maxSectorPct != null && (sectorSum.get(c.sector) ?? 0) + w > o.maxSectorPct + EPS) {
      skipped.push({ s: c.s, reason: 'sector_cap', group, sector: c.sector }); continue
    }
    if (c.sector) sectorSum.set(c.sector, (sectorSum.get(c.sector) ?? 0) + w)
    const pass = c.status === 'pass'
    const tags: SlotTag[] = []
    if (group === 'pin') tags.push('pinned')
    if (c.held) tags.push('held')
    if (c.top10) tags.push('top10')
    if (pass) tags.push('pass')
    if (conv) tags.push('conviction')
    if (small) tags.push('small')
    // top10@05:30–05:57: a Top 10 name the screen did not pass is kept with a valuation warning. Only a screen result warns
    // (near, fail); a name not screened yet or one missing data gets a neutral tag (§3.6: missing data is never a fail).
    if (c.status == null) tags.push('not_screened')
    else if (c.status === 'data') tags.push('needs_data')
    else if (c.top10 && !pass) tags.push('valuation_warning')
    if (c.cap == null) tags.push('cap_unknown')
    else if (c.cap < o.preferredMinCap) tags.push('below_preferred_cap')
    if (!c.sector) tags.push('sector_unknown')
    if (c.profitable === false) tags.push('unprofitable')
    if (c.top10 && o.top10MaxPe != null && c.pe != null && Number.isFinite(c.pe) && c.pe > o.top10MaxPe) tags.push('pe_above_top10_max')
    slots.push({ s: c.s, group, pct: w, plannedPct: w, conviction: conv, small, sector: c.sector, cap: c.cap, status: c.status, tags })
  }

  // Rescale (@03:53–04:00): with every slot filled, or when the sizes overflow the sleeve, plain slots absorb the
  // difference so the total is the sleeve; conviction and small-cap sizes stay fixed. Otherwise the rest is cash.
  const full = nSlots > 0 && slots.length === nSlots
  const total = slots.reduce((s, x) => s + x.plannedPct, 0)
  if (slots.length && (full || total > sleevePct + EPS)) {
    const fixed = slots.filter(x => x.conviction || x.small), plain = slots.filter(x => !x.conviction && !x.small)
    const fixedSum = fixed.reduce((s, x) => s + x.plannedPct, 0)
    const target = sleevePct - fixedSum
    if (target < -EPS || (!plain.length && total > sleevePct + EPS)) {
      const f = total > 0 ? sleevePct / total : 0
      for (const x of slots) x.pct = x.plannedPct * f
      warnings.push('fixed_over_sleeve')
    } else if (plain.length) {
      const used = new Map<string, number>()
      for (const x of fixed) if (x.sector) used.set(x.sector, (used.get(x.sector) ?? 0) + x.pct)
      const w = waterFill(plain.map(x => x.sector), Math.max(0, target), o.maxStockPct, o.maxSectorPct, used)
      plain.forEach((x, i) => { x.pct = w[i] })
      if (w.reduce((s, x) => s + x, 0) < target - 1e-6) warnings.push('cash_from_caps')
    }
  }

  const sum = slots.reduce((s, x) => s + x.pct, 0)
  const bySector = new Map<string, number>()
  for (const x of slots) if (x.sector) bySector.set(x.sector, (bySector.get(x.sector) ?? 0) + x.pct)
  const unprofitablePct = slots.filter(x => x.tags.includes('unprofitable')).reduce((s, x) => s + x.pct, 0)
  if (unprofitablePct > o.maxUnprofitablePct + EPS) warnings.push('unprofitable_over')
  const L = o.lesson
  if (slots.some(x => x.conviction) && (o.convictionPct < L.convictionPctMin - EPS || o.convictionPct > L.convictionPctMax + EPS)) warnings.push('conviction_outside_lesson')
  if (slots.some(x => x.small) && (o.smallCapPct < L.smallCapPctMin - EPS || o.smallCapPct > L.smallCapPctMax + EPS)) warnings.push('small_cap_outside_lesson')
  // Missing sectors give no warning (unknown, not tech).
  if (o.requireNonTech && slots.length && slots.every(x => x.sector != null && TECH_SECTORS.has(x.sector))) warnings.push('all_tech')
  if (optionsPct > 0 && (optionsPct < L.optionsPctMin - EPS || optionsPct > L.optionsPctMax + EPS)) warnings.push('options_outside_lesson')

  const stockTargets: Record<string, number> = {}
  for (const x of slots) stockTargets[x.s] = x.pct
  return {
    corePct, optionsPct, sleevePct, basePct, slots, skipped,
    cashPct: Math.max(0, sleevePct - sum),
    full,
    sectors: [...bySector.entries()].sort((a, b) => b[1] - a[1]).map(([sector, pct]) => ({ sector, pct, over: o.maxSectorPct != null && pct > o.maxSectorPct + EPS })),
    unprofitablePct, warnings, stockTargets,
  }
}

/** Screen rows, metrics, the Top-10 list and held symbols → one candidate per company. Names that are neither
 * passing, Top 10 nor held are kept so an included pin can still bring them in. */
export function collectCandidates(a: {
  rows: ScreenRow[]
  metrics?: Record<string, (Pick<LtMetrics, 'sector' | 'cap' | 'ni'> & Partial<Pick<LtMetrics, 'pe' | 'price'>>) | undefined>
  /** Typed inputs per symbol: ttmEpsAdj sets the Top-10 P/E basis (top10Pe). */
  inputs?: Record<string, Pick<LtInputs, 'ttmEpsAdj'> | undefined>
  top10: string[]
  held: Iterable<string>
  /** Fallback sector and market cap (e.g. the FMP profile) when there are no metrics. */
  profiles?: Record<string, Profile | undefined>
}): PlanCandidate[] {
  const map = new Map<string, PlanCandidate>()
  const get = (s: string) => {
    const k = companyKey(s)
    let c = map.get(k)
    if (!c) {
      const m = a.metrics?.[s] ?? a.metrics?.[k], p = a.profiles?.[s] ?? a.profiles?.[k]
      const inp = a.inputs?.[s] ?? a.inputs?.[k]
      c = { s, sector: m?.sector ?? p?.sector ?? null, cap: m?.cap ?? p?.marketCap ?? null, status: null, profitable: m?.ni == null ? null : m.ni > 0, pe: top10Pe(m, inp?.ttmEpsAdj) }
      map.set(k, c)
    }
    return c
  }
  for (const r of a.rows) { const c = get(r.s); if (statusRank(r.status) < statusRank(c.status)) { c.status = r.status; c.valFactor = r.valFactor; c.score = r.score } }
  for (const s of a.top10) get(s).top10 = true
  for (const s of a.held) get(s).held = true
  return [...map.values()]
}

export interface LtPlanInput {
  model: AllocModel
  equity: number
  holdings: Map<string, Held>
  prices: Record<string, number | null | undefined>
  candidates: PlanCandidate[]
  pins?: LtPins
  criteria?: LtCriteria
  profiles?: Record<string, Profile | undefined>
  fractional?: boolean
  tolerance?: number
}

/** proposeSlots → allocation.buildPlan with the slot weights as stockTargets (spec §3.10). */
export function buildLtPlan(p: LtPlanInput): { proposal: SlotProposal; plan: Plan } {
  const opts = slotOptions(p.model, p.criteria)
  const proposal = proposeSlots(p.candidates, opts, p.pins)
  const profiles: Record<string, Profile | undefined> = { ...p.profiles }
  for (const c of p.candidates) if (!profiles[c.s] && (c.sector != null || c.cap != null)) profiles[c.s] = { sector: c.sector, marketCap: c.cap }
  const plan = buildPlan({
    model: { ...p.model, optionsPct: proposal.optionsPct }, equity: p.equity, top10: [], stockTargets: proposal.stockTargets,
    holdings: p.holdings, prices: p.prices, profiles, fractional: p.fractional, tolerance: p.tolerance,
  })
  return { proposal, plan }
}

// ---- Risk profile, drawdown scenario and the options sleeve (invest3 §4) ----

export type RiskBand = 'conservative' | 'medium' | 'high'
export interface RiskProfile { band: RiskBand | null; stockSharePct: number | null; bands: [number, number] | null; src: string }

/** Stock share of total assets against portfolio.riskBands: ≤ low conservative, ≤ high medium, above high
 * (invest-workshop-2@0:57:52–0:59:09). A label of the lesson's bands, not a target. Null band when either is missing. */
export function riskProfile(stockSharePct: Num, bands: [number, number] | null = LT_CRITERIA_V2.portfolio.riskBands): RiskProfile {
  const src = 'invest-workshop-2@0:57:52–0:59:09'
  const share = stockSharePct != null && Number.isFinite(stockSharePct) && stockSharePct >= 0 && stockSharePct <= 100 ? stockSharePct : null
  if (share == null || !bands) return { band: null, stockSharePct: share, bands, src }
  return { band: share <= bands[0] + EPS ? 'conservative' : share <= bands[1] + EPS ? 'medium' : 'high', stockSharePct: share, bands, src }
}

/** Worst calendar years in the course tables (fr 34-45, 45-30), percent. */
export const WORST_YEARS: readonly { id: 'ndx_2008' | 'top10_2022'; label: string; year: number; pct: number; src: string }[] = [
  { id: 'ndx_2008', label: 'Nasdaq-100', year: 2008, pct: -42.24, src: 'invest-workshop-2 fr 34-45' },
  { id: 'top10_2022', label: 'Top 10', year: 2022, pct: -38.31, src: 'invest-workshop-2 fr 45-30' },
]

export interface DrawdownRow { id: string; label: string; year: number; yearPct: number; portfolioPct: number; src: string }
export interface DrawdownScenario {
  rows: DrawdownRow[]
  /** The row with the largest portfolio loss. */
  worst: DrawdownRow | null
  maxDrawdownPct: number | null
  /** worst loss beyond the user's budget; null without a budget or a stock share. */
  over: boolean | null
  src: string
}

/** INFO scenario (invest-workshop-2@1:53:10–1:53:41): stock share × each worst course-table year, the rest (bonds)
 * flat (A). 50% stocks → −21.12%, over a 20% budget. */
export function drawdownScenario(stockSharePct: Num, maxDrawdownPct: Num = LT_CRITERIA_V2.portfolio.maxDrawdownPct): DrawdownScenario {
  const src = 'invest-workshop-2@1:53:10–1:53:41'
  const share = stockSharePct != null && Number.isFinite(stockSharePct) && stockSharePct >= 0 && stockSharePct <= 100 ? stockSharePct : null
  const budget = maxDrawdownPct != null && Number.isFinite(maxDrawdownPct) && maxDrawdownPct > 0 ? maxDrawdownPct : null
  if (share == null) return { rows: [], worst: null, maxDrawdownPct: budget, over: null, src }
  const rows = WORST_YEARS.map(w => ({ id: w.id, label: w.label, year: w.year, yearPct: w.pct, portfolioPct: share * w.pct / 100, src: w.src }))
  const worst = rows.reduce((a, b) => (b.portfolioPct < a.portfolioPct ? b : a))
  return { rows, worst, maxDrawdownPct: budget, over: budget == null ? null : -worst.portfolioPct > budget + EPS, src }
}

export interface OptionsSleeveUse {
  /** Options sleeve in dollars: plan base × optionsPct. */
  sleeveUsd: number
  totalPremium: number
  /** totalPremium ÷ sleeveUsd, percent; null without a sleeve. */
  usedPct: number | null
  overSleeve: boolean | null
  perName: { s: string; premium: number; pctOfPortfolio: number | null; over: boolean | null }[]
  src: string
}

/** Paid premiums against the options sleeve (risk-diversification@04:34–05:21) and, per name, as % of the portfolio
 * against options.sizing.maxPremiumPctOfPortfolio (null: no number taught, lesson5-options@1:49:30–1:50:03). */
export function optionsSleeveUse(premiums: { s: string; premium: number }[], plan: Pick<Plan, 'base' | 'optionsPct'>,
  maxPremiumPctOfPortfolio: number | null = LT_CRITERIA_V2.options.sizing.maxPremiumPctOfPortfolio): OptionsSleeveUse {
  const base = Number.isFinite(plan.base) && plan.base > 0 ? plan.base : 0
  const sleeveUsd = base * Math.max(0, plan.optionsPct) / 100
  const byName = new Map<string, number>()
  for (const p of premiums) if (Number.isFinite(p.premium) && p.premium > 0) byName.set(p.s, (byName.get(p.s) ?? 0) + p.premium)
  const totalPremium = [...byName.values()].reduce((a, b) => a + b, 0)
  const usedPct = sleeveUsd > 0 ? totalPremium / sleeveUsd * 100 : null
  return {
    sleeveUsd, totalPremium, usedPct, overSleeve: sleeveUsd > 0 ? totalPremium > sleeveUsd + EPS : null,
    perName: [...byName.entries()].map(([s, premium]) => {
      const pct = base > 0 ? premium / base * 100 : null
      return { s, premium, pctOfPortfolio: pct, over: pct == null || maxPremiumPctOfPortfolio == null ? null : pct > maxPremiumPctOfPortfolio + EPS }
    }),
    src: 'risk-diversification@04:34–05:21; lesson5-options@1:49:30–1:50:03',
  }
}

// ---- Top 10 (spec §3.9) ----

export interface Top10Review {
  /** First NYSE session of the review year (the "1 January" review, top10@04:06–04:37). */
  reviewDay: string
  openEt: string
  openIsrael: string
  /** today ≥ reviewDay. */
  due: boolean
  /** Within remindDays before the review day. */
  soon: boolean
  /** false when the review year is outside the built-in calendar (weekday fallback). */
  covered: boolean
}

const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

/** When the list saved on `asOf` is next reviewed: the first session of the following year. No list → this year's. */
export function top10Review(asOf: string | null, today: string, remindDays = 14): Top10Review {
  const listYear = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? Number(asOf.slice(0, 4)) : Number(today.slice(0, 4)) - 1
  const year = listYear + 1
  const reviewDay = firstSessionOfYear(year)
  const due = today >= reviewDay
  return {
    reviewDay, openEt: REGULAR_OPEN_ET, openIsrael: israelTime(reviewDay, REGULAR_OPEN_ET),
    due, soon: !due && today >= addDays(reviewDay, -remindDays), covered: calendarKnown(year),
  }
}

/** Annual swap (top10@04:06–04:37, 06:01–06:11): names that stay, drop out and come in, share classes merged. */
export function top10Diff(current: string[], next: string[]): { stay: string[]; out: string[]; in: string[] } {
  const cur = new Set(current.map(companyKey)), nxt = new Set(next.map(companyKey))
  return {
    stay: current.filter(s => nxt.has(companyKey(s))),
    out: current.filter(s => !nxt.has(companyKey(s))),
    in: next.filter(s => !cur.has(companyKey(s))),
  }
}
