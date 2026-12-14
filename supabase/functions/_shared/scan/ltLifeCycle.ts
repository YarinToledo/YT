// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Corporate life-cycle stage and value-trap signs (life-cycle-stage-spec §2–§4, phase 1a). Information only: nothing
 * here changes a rule, a threshold or any pass/fail/score of the course rules (S2–S13, G2). Pure (synced to Deno).
 * Inputs: ltFacts' series (FY0…FY−5, TTM with D&A, dividends, SBC and interest, the balance sheet now and a year
 * earlier). Series stored before phase 1b lack those and give null there. Margins and growth are fractions.
 * A value that needs a missing or non-positive input is null, never guessed.
 * Every threshold below is a calibration assumption (A) derived from Damodaran's qualitative stage table (Corporate
 * Life Cycle, Ch3 slide 7) and the age-decile data in life-cycle.md; Damodaran gives no numeric cut-offs.
 * Spec version 2 (after the SEC test cases): margins clamped to ±100%, no trend on a near-zero revenue base, start-up up
 * to 250M revenue, a loss counts as high growth only from −25%, decline includes a loss after profitable years (v2.1:
 * the oldest kept year and at least half of the years before FY0 profitable), VT5
 * compares the newest margin with the oldest. */
import type { LtLifeCycle, LtStage, Num, Series } from './ltTypes.ts'

/** Revenue below this (USD of the filing currency) with a deep operating loss is a start-up (A). */
export const LC_STARTUP_REV = 250_000_000
/** Operating margin below this is a deep loss (A). */
export const LC_STARTUP_OM = -0.5
/** A loss-maker counts as high growth (scaling) only with an operating margin at or above this (A; Damodaran Ch3
 * slides 9–11: the loss narrows close to break-even). */
export const LC_SCALING_OM = -0.25
/** Operating margins are clamped to ±this before a trend is taken (A): below −100% the points mean nothing. */
export const LC_OM_CLAMP = 1
/** No margin trend when the base year's revenue is below this share of the newest year's (A). */
export const LC_TREND_BASE = 0.05
/** Revenue growth at or above this is high growth for a loss-maker (A). */
export const LC_YOUNG_G = 0.15
/** Revenue growth at or above this is high growth for a profitable company (A). */
export const LC_HIGH_G = 0.2
/** Revenue growth at or above this (below LC_HIGH_G) is mature growth (A). */
export const LC_MATURE_G = 0.08
/** An operating-margin change over two fiscal years above this is "improving" (A). */
export const LC_OM_UP = 0.02
/** An operating-margin change at or below minus this is "falling" (A). */
export const LC_OM_DOWN = -0.02
/** gUse within this of a growth threshold also shows the neighbouring stage (A). */
export const LC_NEAR = 0.02
/** Tax rate for the approximate ROIC: the US federal rate (A), not the company's own. */
export const LC_TAX = 0.21
/** VT4: revenue growing slower than this (an inflation assumption, A; a CPI source is better later). */
export const LC_INFL = 0.03
/** VT5: the newest fiscal-year margin at least this below the oldest one kept (A). */
export const LC_VT5_DROP = 0.03
/** VT5 with six fiscal years: a margin trend falling by at least this a year (least squares; A, spec v2 §4). */
export const LC_VT5_SLOPE = 0.01

/** Least-squares slope per year of values given newest first (index k = k years ago), so a falling margin is negative. */
export function marginSlope(newestFirst: readonly number[]): number {
  const n = newestFirst.length
  const xs = newestFirst.map((_, k) => -k)
  const mx = xs.reduce((a, x) => a + x, 0) / n, my = newestFirst.reduce((a, y) => a + y, 0) / n
  let num = 0, den = 0
  for (let k = 0; k < n; k++) { num += (xs[k] - mx) * (newestFirst[k] - my); den += (xs[k] - mx) ** 2 }
  return den === 0 ? 0 : num / den
}

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)
const divPos = (a: Num | undefined, b: Num | undefined): Num => (ok(a) && ok(b) && b > 0 ? a / b : null)

export interface LifeCycleInput {
  series: Series | null
  /** LtMetrics.fin (GICS Financials, or SIC 6000–6799 without REITs). */
  fin: boolean
  /** LtMetrics.revY: TTM revenue against the TTM a year earlier. */
  revY: Num
  /** LtMetrics.om: TTM operating margin. */
  om: Num
  /** LtMetrics.fcf and .ni (TTM). */
  fcf: Num
  ni: Num
  buyback: Num
}

/** Stage decision on the measured values; the first rule that holds wins (§3). */
export function stageOf(v: { fin: boolean; revM: Num; om: Num; gUse: Num; omTrend: Num; g1: Num; omLast?: Num; profPrior?: number; nPrior?: number }): { stage: LtStage; why: string | null } {
  if (v.fin) return { stage: 'n/a', why: 'financial' }
  if (!ok(v.revM) || !ok(v.om) || !ok(v.gUse)) return { stage: 'unknown', why: 'missing_data' }
  const { revM, om, gUse, omTrend, g1, omLast, profPrior = 0, nPrior = 0 } = v
  // v2.1: a loss counts as decline only after mostly profitable years: profPrior ≥ ceil(nPrior / 2) of the fiscal years
  // FY−1 … FY−last (v2.3) with a margin had one ≥ 0, and the one at `last` too (omLast).
  const lossAfterProfits = om < 0 && ok(omLast) && omLast >= 0 && nPrior > 0 && profPrior >= Math.ceil(nPrior / 2)
  if (revM < LC_STARTUP_REV && om < LC_STARTUP_OM) return { stage: 'start-up', why: null }
  if (om < 0 && gUse >= LC_YOUNG_G && (om < LC_SCALING_OM || !ok(omTrend) || omTrend <= LC_OM_UP)) return { stage: 'young growth', why: null }
  if ((om >= LC_SCALING_OM && om < 0 && gUse >= LC_YOUNG_G && ok(omTrend) && omTrend > LC_OM_UP) || (om >= 0 && gUse >= LC_HIGH_G)) return { stage: 'high growth', why: null }
  // decline: no growth and a falling margin, or (v2, v2.1) a loss after profitable years
  if (gUse <= 0 && ((om >= 0 && ((ok(omTrend) && omTrend <= LC_OM_DOWN) || (ok(g1) && g1 < 0))) || lossAfterProfits)) return { stage: 'decline', why: null }
  if (om >= 0 && gUse >= LC_MATURE_G && gUse < LC_HIGH_G) return { stage: 'mature growth', why: null }
  if (om >= 0) return { stage: 'mature stable', why: null }
  return { stage: 'unknown', why: 'loss_no_growth' }
}

/** The stage at gUse ± LC_NEAR when it differs (§3 "near a threshold"); null when both sides give the same stage. */
function nearStage(v: Parameters<typeof stageOf>[0], stage: LtStage): LtStage | null {
  if (!ok(v.gUse) || stage === 'n/a' || stage === 'unknown') return null
  for (const d of [-LC_NEAR, LC_NEAR]) {
    const other = stageOf({ ...v, gUse: v.gUse + d }).stage
    if (other !== stage && other !== 'unknown') return other
  }
  return null
}

/** Stage, the measures behind it, and the value-trap signs VT1–VT6 (null where the series lacks the data). */
export function lifeCycle(i: LifeCycleInput): LtLifeCycle {
  const s = i.series
  const fy = s?.fy ?? []
  const t = s?.ttm ?? null
  const b = s?.bal ?? null
  const revM = ok(t?.rev) ? t!.rev : null
  const cagr = (n: number): Num => fy.length > n && ok(fy[0].rev) && ok(fy[n].rev) && fy[0].rev > 0 && fy[n].rev > 0
    ? (fy[0].rev / fy[n].rev) ** (1 / n) - 1 : null
  const g5 = cagr(5)
  const g3 = cagr(3)
  const g1 = ok(i.revY) ? i.revY : null
  const gUse = g5 ?? g3 ?? g1
  const gBasis: LtLifeCycle['gBasis'] = g5 !== null ? '5y' : g3 !== null ? '3y' : g1 !== null ? '1y' : null
  // Fiscal-year operating margins clamped to ±LC_OM_CLAMP (omC). v2.2: `last`, the start of the window for decline and
  // VT5, is the growth window: FY−5 on a 5-year basis, FY−3 on 3 years, else the oldest kept year (FY−2 at least).
  const omC = (k: number): Num => {
    const m = fy.length > k ? divPos(fy[k].op, fy[k].rev) : null
    return ok(m) ? Math.max(-LC_OM_CLAMP, Math.min(LC_OM_CLAMP, m)) : null
  }
  const last: number | null = gBasis === '5y' ? 5 : gBasis === '3y' ? 3 : fy.length >= 3 ? fy.length - 1 : null
  const om0 = omC(0), om2 = omC(2), omLast = last !== null ? omC(last) : null
  const baseOk = fy.length > 2 && ok(fy[0].rev) && ok(fy[2].rev) && fy[0].rev > 0 && fy[2].rev >= LC_TREND_BASE * fy[0].rev
  const omTrend = ok(om0) && ok(om2) && baseOk ? om0 - om2 : null
  const om = i.fin ? null : ok(i.om) ? i.om : null
  // CapEx: capex (which reads PaymentsToAcquireProductiveAssets since PR #47); capexAll, if a stored series still has it
  // from the phase-1b build, holds the same chain and is preferred so those rows read as before.
  const cx = (v: { capex: Num; capexAll?: Num } | null | undefined): Num => v ? (ok(v.capexAll) ? v.capexAll : v.capex) : null
  const tCapex = cx(t)
  const capexInt = divPos(tCapex, t?.rev)
  const reinvest = ok(tCapex) && ok(t?.da) ? divPos(tCapex - t!.da!, t?.rev) : null
  const ocfNiExSbc = ok(t?.ocf) && ok(t?.sbc) && ok(i.ni) && i.ni > 0 ? (t!.ocf - t!.sbc!) / i.ni : null
  const intCov = ok(t?.op) && ok(t?.intExp) && t!.intExp! > 0 ? t!.op / t!.intExp! : null
  // Invested capital: equity + debt − cash − short-term investments (sti counts as 0 when not tagged, as in cashDebt).
  const invested = b && ok(b.equity) && ok(b.debt) && ok(b.cash) ? b.equity + b.debt - b.cash - (b.sti ?? 0) : null
  const roic = ok(t?.op) && ok(invested) && invested > 0 ? (t!.op * (1 - LC_TAX)) / invested : null
  const fcfNi = ok(i.fcf) && ok(i.ni) && i.ni > 0 ? i.fcf / i.ni : null

  // v2.1: fiscal years before FY0 with an operating margin, and how many of them were profitable.
  // v2.3: counted over the same window as `last` (FY−1 … FY−last), so every decline condition reads one window.
  const prior = last === null ? [] : fy.slice(1, last + 1).map(y => divPos(y.op, y.rev)).filter(ok)
  const nPrior = prior.length, profPrior = prior.filter(m => m >= 0).length
  const v = { fin: i.fin, revM, om, gUse, omTrend, g1, omLast, profPrior, nPrior }
  const { stage, why } = stageOf(v)

  // VT1: buybacks above earnings or free cash flow; TTM marks 'check', the three-year sum as well marks 'warn'.
  const over = (bb: Num, ni: Num, fcf: Num) => ok(bb) && bb > 0 && ((ok(ni) && bb > Math.max(ni, 0)) || (ok(fcf) && bb > Math.max(fcf, 0)))
  const ttmOver = over(i.buyback, i.ni, i.fcf)
  const y3 = fy.slice(0, 3)
  const sum = (f: (y: (typeof fy)[number]) => Num): Num =>
    y3.length === 3 && y3.every(y => ok(f(y))) ? y3.reduce((a, y) => a + (f(y) as number), 0) : null
  const fcfOf = (y: (typeof fy)[number]): Num => { const c = cx(y); return ok(y.ocf) && ok(c) ? y.ocf - c : null }
  const sumOver = over(sum(y => y.buyback), sum(y => y.ni), sum(fcfOf))
  const vt1: LtLifeCycle['vt']['vt1'] = !ok(i.buyback) ? null : ttmOver ? (sumOver ? 'warn' : 'check') : false
  // VT2: buybacks while debt did not fall (and there is debt).
  const pd = s?.balPrev?.debt
  const vt2 = !ok(i.buyback) || !ok(b?.debt) || !ok(pd) ? null : i.buyback > 0 && b!.debt! > 0 && b!.debt! >= pd
  // VT3: dividends above earnings, or dividends + buybacks above free cash flow; TTM 'check', the 3-year sum too 'warn'.
  const payOver = (div: Num, bb: Num, ni: Num, fcf: Num) =>
    ok(div) && div > 0 && ((ok(ni) && div > Math.max(ni, 0)) || (ok(fcf) && div + (ok(bb) ? bb : 0) > Math.max(fcf, 0)))
  const tDiv = t?.div ?? null
  const vt3: LtLifeCycle['vt']['vt3'] = !ok(tDiv) ? null
    : payOver(tDiv, i.buyback, i.ni, i.fcf) ? (payOver(sum(y => y.div ?? null), sum(y => y.buyback), sum(y => y.ni), sum(fcfOf)) ? 'warn' : 'check') : false
  // VT6: buybacks while the diluted share count did not fall over the last fiscal year.
  const sh0 = fy[0]?.sharesDil, sh1 = fy[1]?.sharesDil
  const vt6 = !ok(i.buyback) || !ok(sh0) || !ok(sh1) ? null : i.buyback > 0 && sh0 >= sh1
  const vt4 = ok(gUse) ? gUse < LC_INFL : null
  // VT5: with six fiscal years (phase 1b), the least-squares slope of the clamped margins ≤ −LC_VT5_SLOPE a year;
  // otherwise the newest margin at least LC_VT5_DROP below the margin at `last` (v2.2: the growth window).
  const ys = fy.length >= 6 ? [0, 1, 2, 3, 4, 5].map(omC) : []
  const slope = ys.length === 6 && ys.every(ok) ? marginSlope(ys as number[]) : null
  const vt5 = slope !== null ? slope <= -LC_VT5_SLOPE : ok(om0) && ok(omLast) ? om0 <= omLast - LC_VT5_DROP : null
  const vt5Basis: LtLifeCycle['vt5Basis'] = slope !== null ? 'slope' : vt5 !== null ? 'drop' : null
  const vt5Years = vt5Basis === 'slope' ? 5 : vt5Basis === 'drop' ? last : null
  const vt5FromEnd = vt5Years !== null ? fy[vt5Years]?.end ?? null : null

  return {
    v: 1, stage, why,
    near: nearStage(v, stage),
    provisional: gBasis === '1y',
    gBasis, vt5Basis, vt5Years, vt5FromEnd, g5, g3, g1, gUse, om, omTrend, capexInt, reinvest, roic, fcfNi, ocfNiExSbc, intCov, revM,
    end: t?.end ?? null, fyEnd: fy[0]?.end ?? null,
    vt: { vt1, vt2, vt3, vt4, vt5, vt6 },
  }
}

/** The combined value-trap warning (§4): a mature-stable or declining company with falling revenue growth or margins
 * (VT4 or VT5) whose margin of safety (G2) passes. g2Pass comes from the app's calculator (ltValue), not from here. */
export function valueTrapWarning(lc: LtLifeCycle | null | undefined, g2Pass: boolean): boolean {
  if (!lc || !g2Pass) return false
  return (lc.stage === 'mature stable' || lc.stage === 'decline') && (lc.vt.vt4 === true || lc.vt.vt5 === true)
}

const STAGES: readonly LtStage[] = ['n/a', 'unknown', 'start-up', 'young growth', 'high growth', 'decline', 'mature growth', 'mature stable']
const isStage = (x: unknown): x is LtStage => typeof x === 'string' && (STAGES as readonly string[]).includes(x)

/** A stored lt_metrics `m.lc` → LtLifeCycle, or undefined when absent or not a version-1 object (metrics stored before
 * this field existed have none). */
export function toLifeCycle(x: unknown): LtLifeCycle | undefined {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined
  const o = x as Record<string, unknown>
  if (o.v !== 1 || !isStage(o.stage)) return undefined
  const n = (k: string): Num => (ok(o[k] as Num) ? (o[k] as number) : null)
  const vtIn = (o.vt && typeof o.vt === 'object' ? o.vt : {}) as Record<string, unknown>
  const b = (k: string): boolean | null => (typeof vtIn[k] === 'boolean' ? (vtIn[k] as boolean) : null)
  const tri = (x: unknown): 'check' | 'warn' | false | null => (x === 'check' || x === 'warn' || x === false ? x : null)
  const str = (k: string): string | null => (typeof o[k] === 'string' ? (o[k] as string) : null)
  return {
    v: 1, stage: o.stage, why: str('why'), near: isStage(o.near) ? o.near : null, provisional: o.provisional === true,
    gBasis: o.gBasis === '5y' || o.gBasis === '3y' || o.gBasis === '1y' ? o.gBasis : null,
    vt5Basis: o.vt5Basis === 'slope' || o.vt5Basis === 'drop' ? o.vt5Basis : null,
    vt5Years: Number.isInteger(o.vt5Years) && (o.vt5Years as number) >= 2 && (o.vt5Years as number) <= 5 ? (o.vt5Years as number) : null,
    vt5FromEnd: typeof o.vt5FromEnd === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.vt5FromEnd) ? o.vt5FromEnd : null,
    g5: n('g5'), reinvest: n('reinvest'), ocfNiExSbc: n('ocfNiExSbc'), intCov: n('intCov'),
    g3: n('g3'), g1: n('g1'), gUse: n('gUse'), om: n('om'), omTrend: n('omTrend'), capexInt: n('capexInt'), roic: n('roic'),
    fcfNi: n('fcfNi'), revM: n('revM'), end: str('end'), fyEnd: str('fyEnd'),
    vt: { vt1: tri(vtIn.vt1), vt2: b('vt2'), vt3: tri(vtIn.vt3), vt4: b('vt4'), vt5: b('vt5'), vt6: b('vt6') },
  }
}
