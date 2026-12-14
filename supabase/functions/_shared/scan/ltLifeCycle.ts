// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Corporate life-cycle stage and value-trap signs (life-cycle-stage-spec §2–§4, phase 1a). Information only: nothing
 * here changes a rule, a threshold or any pass/fail/score of the course rules (S2–S13, G2). Pure (synced to Deno).
 * Inputs are what ltFacts already keeps (FY0…FY−3, TTM, the current balance sheet). Margins and growth are fractions.
 * A value that needs a missing or non-positive input is null, never guessed.
 * Every threshold below is a calibration assumption (A) derived from Damodaran's qualitative stage table (Corporate
 * Life Cycle, Ch3 slide 7) and the age-decile data in life-cycle.md; Damodaran gives no numeric cut-offs. */
import type { LtLifeCycle, LtStage, Num, Series } from './ltTypes.ts'

/** Revenue below this (USD of the filing currency) with a deep operating loss is a start-up (A). */
export const LC_STARTUP_REV = 50_000_000
/** Operating margin below this is a deep loss (A). */
export const LC_STARTUP_OM = -0.5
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
/** VT5: total fall of the operating margin over three falling fiscal years (A). */
export const LC_VT5_DROP = 0.02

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
export function stageOf(v: { fin: boolean; revM: Num; om: Num; gUse: Num; omTrend: Num; g1: Num }): { stage: LtStage; why: string | null } {
  if (v.fin) return { stage: 'n/a', why: 'financial' }
  if (!ok(v.revM) || !ok(v.om) || !ok(v.gUse)) return { stage: 'unknown', why: 'missing_data' }
  const { revM, om, gUse, omTrend, g1 } = v
  if (revM < LC_STARTUP_REV && om < LC_STARTUP_OM) return { stage: 'start-up', why: null }
  if (om < 0 && gUse >= LC_YOUNG_G && (!ok(omTrend) || omTrend <= LC_OM_UP)) return { stage: 'young growth', why: null }
  if ((om < 0 && gUse >= LC_YOUNG_G && ok(omTrend) && omTrend > LC_OM_UP) || (om >= 0 && gUse >= LC_HIGH_G)) return { stage: 'high growth', why: null }
  if (om >= 0 && gUse <= 0 && ((ok(omTrend) && omTrend <= LC_OM_DOWN) || (ok(g1) && g1 < 0))) return { stage: 'decline', why: null }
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

/** Stage, the measures behind it, and the value-trap signs that the kept data allows (VT1, VT4, VT5; VT2, VT3 and VT6
 * need phase 1b and are null). */
export function lifeCycle(i: LifeCycleInput): LtLifeCycle {
  const s = i.series
  const fy = s?.fy ?? []
  const t = s?.ttm ?? null
  const b = s?.bal ?? null
  const revM = ok(t?.rev) ? t!.rev : null
  const g3 = fy.length >= 4 && ok(fy[0].rev) && ok(fy[3].rev) && fy[0].rev > 0 && fy[3].rev > 0
    ? (fy[0].rev / fy[3].rev) ** (1 / 3) - 1 : null
  const g1 = ok(i.revY) ? i.revY : null
  const gUse = g3 ?? g1
  const gBasis: LtLifeCycle['gBasis'] = g3 !== null ? '3y' : g1 !== null ? '1y' : null
  const omFy = (k: number): Num => (fy.length > k ? divPos(fy[k].op, fy[k].rev) : null)
  const [om0, om1, om2] = [omFy(0), omFy(1), omFy(2)]
  const omTrend = ok(om0) && ok(om2) ? om0 - om2 : null
  const om = i.fin ? null : ok(i.om) ? i.om : null
  const capexInt = divPos(t?.capex, t?.rev)
  // Invested capital: equity + debt − cash − short-term investments (sti counts as 0 when not tagged, as in cashDebt).
  const invested = b && ok(b.equity) && ok(b.debt) && ok(b.cash) ? b.equity + b.debt - b.cash - (b.sti ?? 0) : null
  const roic = ok(t?.op) && ok(invested) && invested > 0 ? (t!.op * (1 - LC_TAX)) / invested : null
  const fcfNi = ok(i.fcf) && ok(i.ni) && i.ni > 0 ? i.fcf / i.ni : null

  const v = { fin: i.fin, revM, om, gUse, omTrend, g1 }
  const { stage, why } = stageOf(v)

  // VT1: buybacks above earnings or free cash flow; TTM marks 'check', the three-year sum as well marks 'warn'.
  const over = (bb: Num, ni: Num, fcf: Num) => ok(bb) && bb > 0 && ((ok(ni) && bb > Math.max(ni, 0)) || (ok(fcf) && bb > Math.max(fcf, 0)))
  const ttmOver = over(i.buyback, i.ni, i.fcf)
  const y3 = fy.slice(0, 3)
  const sum = (f: (y: (typeof fy)[number]) => Num): Num =>
    y3.length === 3 && y3.every(y => ok(f(y))) ? y3.reduce((a, y) => a + (f(y) as number), 0) : null
  const fcfOf = (y: (typeof fy)[number]): Num => (ok(y.ocf) && ok(y.capex) ? y.ocf - y.capex : null)
  const sumOver = over(sum(y => y.buyback), sum(y => y.ni), sum(fcfOf))
  const vt1: LtLifeCycle['vt']['vt1'] = !ok(i.buyback) ? null : ttmOver ? (sumOver ? 'warn' : 'check') : false
  const vt4 = ok(gUse) ? gUse < LC_INFL : null
  const vt5 = ok(om0) && ok(om1) && ok(om2) ? om0 < om1 && om1 < om2 && om2 - om0 >= LC_VT5_DROP : null

  return {
    v: 1, stage, why,
    near: nearStage(v, stage),
    provisional: gBasis === '1y',
    gBasis, g3, g1, gUse, om, omTrend, capexInt, roic, fcfNi, revM,
    end: t?.end ?? null, fyEnd: fy[0]?.end ?? null,
    vt: { vt1, vt2: null, vt3: null, vt4, vt5, vt6: null },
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
  const str = (k: string): string | null => (typeof o[k] === 'string' ? (o[k] as string) : null)
  return {
    v: 1, stage: o.stage, why: str('why'), near: isStage(o.near) ? o.near : null, provisional: o.provisional === true,
    gBasis: o.gBasis === '3y' || o.gBasis === '1y' ? o.gBasis : null,
    g3: n('g3'), g1: n('g1'), gUse: n('gUse'), om: n('om'), omTrend: n('omTrend'), capexInt: n('capexInt'), roic: n('roic'),
    fcfNi: n('fcfNi'), revM: n('revM'), end: str('end'), fyEnd: str('fyEnd'),
    vt: { vt1: vtIn.vt1 === 'check' || vtIn.vt1 === 'warn' || vtIn.vt1 === false ? vtIn.vt1 : null, vt2: b('vt2'), vt3: b('vt3'), vt4: b('vt4'), vt5: b('vt5'), vt6: b('vt6') },
  }
}
