// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Option math and the long-dated call rule checks of lesson 5 (invest3-merged §5). Pure: imports only ./ltTypes and
 * ./ltCriteria (types). Writing is not supported by the rules (buyOnly); the payoff math covers both sides because the
 * lesson teaches it. Every output is a rule check from the lessons, not a recommendation: no targets of our own.
 * Formulas (L5 §8; options-example@01:40–02:04):
 *   callBE = K + prem; putBE = K − prem; payoff/share at expiry: call max(0, S−K) − prem, put max(0, K−S) − prem;
 *   writer = −buyer; $ = payoff/share × 100 × contracts; potentialPct = FV ÷ (K + prem) − 1 (FV undiscounted). */
import type { LtCriteria } from './ltCriteria.ts'
import type { Num, OptionCheck, OptionExitCode, RuleMode, RuleStatus } from './ltTypes.ts'

export type OptionKind = 'call' | 'put'
export type OptionSide = 'long' | 'short'
/** Shares per US equity option contract. */
export const CONTRACT_SIZE = 100

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const pos = (x: unknown): x is number => finite(x) && x > 0

/** Break-even price at expiry: call K + prem, put K − prem. */
export function breakEven(kind: OptionKind, strike: number, premium: number): number | null {
  if (!pos(strike) || !finite(premium) || premium < 0) return null
  return kind === 'call' ? strike + premium : strike - premium
}

export const intrinsicValue = (kind: OptionKind, strike: number, spot: number): number =>
  kind === 'call' ? Math.max(0, spot - strike) : Math.max(0, strike - spot)

/** Premium minus intrinsic value. */
export const timeValue = (kind: OptionKind, premium: number, strike: number, spot: number): number =>
  premium - intrinsicValue(kind, strike, spot)

/** BE ÷ spot − 1, percent units: the move the stock needs by expiry to break even. */
export function requiredMovePct(breakEvenPrice: number, spot: number): number | null {
  return finite(breakEvenPrice) && pos(spot) ? (breakEvenPrice / spot - 1) * 100 : null
}

export interface OptionLeg { kind: OptionKind; side: OptionSide; strike: number; premium: number; contracts?: number }

/** Payoff at expiry per share and in dollars (× 100 × contracts); the writer's is the buyer's negated. */
export function optionPayoff(leg: OptionLeg, spotAtExpiry: number): { perShare: number; total: number } | null {
  const n = leg.contracts ?? 1
  if (!pos(leg.strike) || !finite(leg.premium) || leg.premium < 0 || !finite(spotAtExpiry) || spotAtExpiry < 0 || !pos(n)) return null
  const buyer = intrinsicValue(leg.kind, leg.strike, spotAtExpiry) - leg.premium
  const perShare = leg.side === 'long' ? buyer : -buyer
  return { perShare, total: perShare * CONTRACT_SIZE * n }
}

/** The buyer's maximum loss: the premium paid, prem × 100 × contracts. */
export const maxLossLong = (premium: number, contracts = 1): number => premium * CONTRACT_SIZE * contracts

/** Long straddle at one strike (L5 §8): BE = K ± (call + put); maximum loss call + put, at S = K. */
export function straddle(strike: number, call: number, put: number): { low: number; high: number; maxLoss: number } | null {
  if (!pos(strike) || !finite(call) || !finite(put) || call < 0 || put < 0) return null
  const cost = call + put
  return { low: strike - cost, high: strike + cost, maxLoss: cost }
}

/** FV ÷ (K + prem) − 1, percent units (fr 1-22-15, 1-25-45); FV = epsFY × exitPe, not discounted (A: L5 discounts the
 * stock margin but not the option potential). */
export function optionPotential(futureValue: number, strike: number, premium: number): number | null {
  return pos(futureValue) && pos(strike) && finite(premium) && premium >= 0 ? (futureValue / (strike + premium) - 1) * 100 : null
}

/** The stock's and the call's upside to the same future value, percent units (lesson5-options@1:26:53–1:27:28). */
export function stockVsCall(futureValue: number, spot: number, strike: number, premium: number): { stockToFvPct: number; callToFvPct: number } | null {
  if (!pos(futureValue) || !pos(spot) || !pos(strike) || !pos(premium)) return null
  return { stockToFvPct: (futureValue / spot - 1) * 100, callToFvPct: (Math.max(0, futureValue - strike) / premium - 1) * 100 }
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const utcDay = (d: string): number | null => {
  const m = DAY.exec(d)
  if (!m) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  return new Date(t).getUTCDate() === +m[3] ? t / 86400000 : null
}
/** Calendar days from `from` to `to` (YYYY-MM-DD); null for a bad date. */
export function daysBetween(from: string, to: string): number | null {
  const a = utcDay(from), b = utcDay(to)
  return a == null || b == null ? null : b - a
}

export interface PremiumShare {
  /** This position's maximum loss (the premium) ÷ the portfolio, percent units. */
  pctOfPortfolio: number
  /** The options sleeve in dollars (optionsPct of the portfolio) and this premium's share of it, percent units. */
  sleeve: number | null
  pctOfSleeve: number | null
  /** All open premiums (this one included) ÷ the portfolio, percent units. */
  openPctOfPortfolio: number
}
/** Premium as a share of the portfolio and of the options sleeve (risk-diversification@04:34–05:21;
 * lesson5-options@1:49:30–1:50:03). openPremiums are the other open positions' premiums in dollars. */
export function premiumShare(premiumTotal: number, portfolioValue: number, optionsPct: Num = null, openPremiums = 0): PremiumShare | null {
  if (!finite(premiumTotal) || premiumTotal < 0 || !pos(portfolioValue)) return null
  const sleeve = pos(optionsPct) ? portfolioValue * optionsPct / 100 : null
  const open = premiumTotal + (finite(openPremiums) && openPremiums > 0 ? openPremiums : 0)
  return {
    pctOfPortfolio: premiumTotal / portfolioValue * 100,
    sleeve,
    pctOfSleeve: sleeve ? premiumTotal / sleeve * 100 : null,
    openPctOfPortfolio: open / portfolioValue * 100,
  }
}

// ---- Long-dated call checks (§5.2) ----

export interface LongCallInput {
  side: OptionSide
  kind?: OptionKind
  spot: Num
  strike: Num
  premium: Num
  /** YYYY-MM-DD */
  expiry: string | null
  /** Farthest listed expiry (typed), or the user's tick that the chosen one is the farthest. */
  farthestExpiry?: string | null
  isFarthest?: boolean | null
  /** epsFY × exitPe of the estimate year used (§3.2), undiscounted. */
  futureValue?: Num
  epsYearAnalysts?: Num
  /** The underlying's long-term screen status; checklistDone marks the manual checklist as done. */
  underlying?: RuleStatus | null
  checklistDone?: boolean
  contracts?: number
  portfolioValue?: Num
  /** The plan's options share of the portfolio (portfolio.optionsPctMin…Max), percent units. */
  optionsPct?: Num
  /** Premiums of the other open option positions, dollars. */
  openPremiums?: number
}

const SRC = {
  buy_only: 'lesson5-options@0:11:42–0:11:49; lesson5-options@0:57:19–0:57:46',
  underlying_pass: 'lesson5-options@1:37:08–1:37:26 (slide fr 1-16-45)',
  days_to_expiry: 'lesson5-options@1:16:42–1:16:47',
  farthest_expiry: 'lesson5-options@1:19:45; lesson5-options@1:35:33–1:35:37',
  strike_not_itm: 'lesson5-options@1:19:57–1:20:04; lesson5-options@1:34:19',
  strike_near: 'A: the observed 0–14% (MU +14.04%, AAPL +9.20%); lesson5-options@1:19:45–1:20:12',
  potential: 'options-example@03:24–03:30; lesson5-options@1:24:11–1:24:16',
  eps_year_analysts: 'invest-workshop-2@1:38:01–1:38:24; lesson5-options@1:25:04–1:25:17',
  risk_reward: 'lesson5-options@1:26:53–1:27:28',
  premium_share: 'risk-diversification@04:34–05:21; lesson5-options@1:49:30–1:50:03',
  loss_alert: 'lesson5-options@1:51:54–1:52:30',
  expiry_soon: 'A: 30 days; lesson5-options@0:21:38–0:21:49; lesson5-options@1:36:39–1:36:46',
  partial: 'lesson5-options@1:36:50–1:37:03',
} as const

const tri = (ok: boolean | null): RuleStatus => (ok == null ? 'unknown' : ok ? 'pass' : 'fail')
const round = (x: number | null, d = 2): number | null => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d)

/** The §5.2 checks for one long-dated call. SHOULD checks take options.longDated.mode, shown ones 'info'; an 'off'
 * mode gives no checks. Missing data gives 'unknown', never a pass. */
export function longCallChecks(input: LongCallInput, o: LtCriteria['options'], today: string, minAnalysts = 5): OptionCheck[] {
  const L = o.longDated
  if (L.mode === 'off') return []
  const should: RuleMode = L.mode
  const out: OptionCheck[] = []
  const add = (id: OptionCheck['id'], mode: RuleMode, st: RuleStatus, v: OptionCheck['v']) => out.push({ id, mode, st, v, src: SRC[id] })
  const kind = input.kind ?? 'call'
  const spot = pos(input.spot) ? input.spot : null
  const K = pos(input.strike) ? input.strike : null
  const prem = finite(input.premium) && input.premium >= 0 ? input.premium : null
  const n = pos(input.contracts) ? input.contracts : o.sizing.contractsDefault

  add('buy_only', L.buyOnly ? should : 'info', input.side === 'long' ? 'pass' : 'fail', { side: input.side })

  const u = input.checklistDone ? 'pass' : input.underlying ?? null
  add('underlying_pass', L.requireLongTermPass ? should : 'info', u === 'pass' ? 'pass' : u === 'fail' ? 'fail' : 'unknown', { underlying: u, checklistDone: !!input.checklistDone })

  const days = input.expiry ? daysBetween(today, input.expiry) : null
  add('days_to_expiry', should, tri(days == null ? null : days >= L.minDaysToExpiry), { days, min: L.minDaysToExpiry, expiry: input.expiry })

  const far = input.isFarthest ?? (input.farthestExpiry && input.expiry ? input.expiry === input.farthestExpiry : null)
  add('farthest_expiry', 'info', tri(far), { isFarthest: far, farthestExpiry: input.farthestExpiry ?? null })

  // §5.2's strike, potential and future-value checks are call math (K above spot is out of the money only for a call;
  // potential = FV ÷ (K + premium) − 1). For a put they do not apply: 'na' with note 'call_only', never a pass.
  const callOnly = kind !== 'call'
  const strikePct = K != null && spot != null ? (K / spot - 1) * 100 : null
  if (callOnly) {
    add('strike_not_itm', should, 'na', { strikeAbovePct: round(strikePct), min: L.minStrikeAbovePct, note: 'call_only' })
    add('strike_near', 'info', 'na', { strikeAbovePct: round(strikePct), max: L.maxStrikeAbovePct, note: 'call_only' })
  } else {
    add('strike_not_itm', should, tri(strikePct == null ? null : strikePct >= L.minStrikeAbovePct - 1e-9), { strikeAbovePct: round(strikePct), min: L.minStrikeAbovePct })
    add('strike_near', 'info', L.maxStrikeAbovePct == null ? 'na' : tri(strikePct == null ? null : strikePct <= L.maxStrikeAbovePct + 1e-9), { strikeAbovePct: round(strikePct), max: L.maxStrikeAbovePct })
  }

  const fv = pos(input.futureValue) ? input.futureValue : null
  const potential = !callOnly && fv != null && K != null && prem != null ? optionPotential(fv, K, prem) : null
  const be = K != null && prem != null ? breakEven(kind, K, prem) : null
  const moveTo = be != null && spot != null ? round(requiredMovePct(be, spot)) : null
  if (callOnly) add('potential', should, 'na', { potentialPct: null, min: L.minPotentialPct, futureValue: fv, breakEven: be, requiredMovePct: moveTo, note: 'call_only' })
  else add('potential', should, tri(potential == null ? null : potential >= L.minPotentialPct - 1e-9), {
    potentialPct: round(potential), min: L.minPotentialPct, futureValue: fv, breakEven: be, requiredMovePct: moveTo,
  })

  const an = finite(input.epsYearAnalysts) ? input.epsYearAnalysts : null
  add('eps_year_analysts', should, callOnly ? 'na' : tri(an == null ? null : an >= minAnalysts), callOnly ? { analysts: an, min: minAnalysts, note: 'call_only' } : { analysts: an, min: minAnalysts })

  const svc = !callOnly && fv != null && spot != null && K != null && prem != null ? stockVsCall(fv, spot, K, prem) : null
  add('risk_reward', 'info', callOnly ? 'na' : svc ? 'na' : 'unknown', {
    stockToFvPct: round(svc?.stockToFvPct ?? null), callToFvPct: round(svc?.callToFvPct ?? null), riskPctOfPremium: 100,
    maxLoss: prem != null ? maxLossLong(prem, n) : null,
  })

  const share = prem != null && pos(input.portfolioValue) ? premiumShare(maxLossLong(prem, n), input.portfolioValue, input.optionsPct ?? null, input.openPremiums) : null
  // SHOULD only when all open premiums exceed the sleeve's upper bound (portfolio.optionsPctMax, read from optionsPct here) or
  // the per-name cap (options.sizing.maxPremiumPctOfPortfolio, not taught) when one is set.
  const overSleeve = share != null && pos(input.optionsPct) && share.openPctOfPortfolio > input.optionsPct + 1e-9
  const cap = o.sizing.maxPremiumPctOfPortfolio
  const overCap = share != null && cap != null && share.pctOfPortfolio > cap + 1e-9
  add('premium_share', overSleeve || overCap ? 'score' : 'info', share == null ? 'unknown' : overSleeve || overCap ? 'fail' : 'pass', {
    pctOfPortfolio: round(share?.pctOfPortfolio ?? null), sleeve: share?.sleeve ?? null, pctOfSleeve: round(share?.pctOfSleeve ?? null),
    openPctOfPortfolio: round(share?.openPctOfPortfolio ?? null), maxPremiumPctOfPortfolio: cap,
  })
  return out
}

// ---- Management checks (§5.3) ----

/** loss_alert: P&L ≤ −lossAlertPct raises the question "did something fundamental change?". The lesson's sell condition
 * is met only on a yes ("usually I won't sell it" otherwise); with sellOnlyOnFundamentalChange false the threshold alone
 * meets it (A). st 'fail' means the loss threshold is reached; code carries the lesson's outcome. No profit target. */
export function optionExitCheck(
  a: { entry: Num; current: Num; fundamentalChange?: boolean | null },
  x: LtCriteria['options']['exit'],
): OptionCheck {
  const base = { id: 'loss_alert' as const, mode: x.mode, src: SRC.loss_alert }
  const pnl = pos(a.entry) && finite(a.current) && a.current >= 0 ? (a.current / a.entry - 1) * 100 : null
  if (pnl == null) return { ...base, st: 'unknown', v: { pnlPct: null, alertAt: -x.lossAlertPct } }
  const v = { pnlPct: round(pnl), alertAt: -x.lossAlertPct, fundamentalChange: a.fundamentalChange ?? null }
  if (pnl > -x.lossAlertPct + 1e-9) return { ...base, st: 'pass', v, code: 'no_alert' }
  const code: OptionExitCode = !x.sellOnlyOnFundamentalChange || a.fundamentalChange === true ? 'lesson_sell_condition_met'
    : a.fundamentalChange === false ? 'hold_per_lesson' : 'ask_fundamental_change'
  return { ...base, st: 'fail', v, code }
}

/** expiry_soon: ≤ expiryReminderDays left and in the money. The lesson's two choices are shown: sell before expiry, or
 * let it be exercised (capital = K × 100 × contracts). st 'fail' means the reminder condition is met. */
export function expiryReminder(
  a: { kind?: OptionKind; strike: Num; expiry: string | null; spot: Num; contracts?: number },
  x: LtCriteria['options']['exit'],
  today: string,
): OptionCheck {
  const base = { id: 'expiry_soon' as const, mode: x.mode, src: SRC.expiry_soon }
  const days = a.expiry ? daysBetween(today, a.expiry) : null
  const K = pos(a.strike) ? a.strike : null, S = pos(a.spot) ? a.spot : null
  const n = pos(a.contracts) ? a.contracts : 1
  const itm = K != null && S != null ? intrinsicValue(a.kind ?? 'call', K, S) > 0 : null
  const v = { days, withinDays: x.expiryReminderDays, itm, exerciseCapital: K != null ? K * CONTRACT_SIZE * n : null }
  if (x.expiryReminderDays == null) return { ...base, st: 'na', v }
  if (days == null || itm == null) return { ...base, st: 'unknown', v }
  return { ...base, st: days >= 0 && days <= x.expiryReminderDays && itm ? 'fail' : 'pass', v }
}

/** partial: selling part of a position (one of two contracts) is allowed by the lesson; shown as text. */
export const partialExit = (contracts: number, mode: RuleMode = 'info'): OptionCheck =>
  ({ id: 'partial', mode, st: 'na', v: { contracts, partialPossible: pos(contracts) && contracts > 1 }, src: SRC.partial })
