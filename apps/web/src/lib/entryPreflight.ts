/** Candidate safety overlay, separate from course strategy signals. Not a broker order router.
 * Thresholds are provisional policy defaults, not a backtested edge. All inputs must be point-in-time. */
export type Close = { day: string; close: number }
export type PreflightInput = {
  closedSessions: readonly Close[]; expectedLastSession: string
  bid: number; ask: number; quoteAtMs: number; nowMs: number
  session: 'regular' | 'extended' | 'closed'; delayed: boolean
  orderSession: string; currentSession: string; newsReviewed: boolean
}
export type Failure = 'history-unavailable' | 'recent-spike-collapse' | 'no-fresh-quote' | 'below-price-floor' |
 'wide-spread' | 'outside-regular-session' | 'stale-order' | 'news-not-reviewed'
const positive = (x: number) => Number.isFinite(x) && x > 0
export const PREFLIGHT_DEFAULTS = { minimumPrice: 3, maximumSpread: .02, quoteMaxAgeMs: 30_000, spike: .7, drawdown: .35, sessions: 10 } as const

export function entryPreflight(input: PreflightInput): { allowed: boolean; reasons: Failure[] } {
  const p = PREFLIGHT_DEFAULTS, reasons: Failure[] = []
  const bars = input.closedSessions.slice(-p.sessions - 1)
  const validHistory = bars.length >= p.sessions + 1 && bars.at(-1)?.day === input.expectedLastSession &&
    bars.every((b, i) => /^\d{4}-\d{2}-\d{2}$/.test(b.day) && positive(b.close) && (!i || bars[i-1].day < b.day))
  if (!validHistory) reasons.push('history-unavailable')
  else {
    const last = bars.at(-1)!.close
    const collapsed = bars.some((b, i) => i > 0 && b.close / bars[i-1].close - 1 >= p.spike && 1 - last / b.close >= p.drawdown)
    if (collapsed) reasons.push('recent-spike-collapse')
  }
  const quoteValid = positive(input.bid) && positive(input.ask) && input.ask >= input.bid &&
    Number.isFinite(input.nowMs) && Number.isFinite(input.quoteAtMs) &&
    input.quoteAtMs <= input.nowMs && input.nowMs-input.quoteAtMs <= p.quoteMaxAgeMs && !input.delayed
  if (!quoteValid) reasons.push('no-fresh-quote')
  else {
    if (input.bid < p.minimumPrice) reasons.push('below-price-floor')
    if ((input.ask-input.bid)/((input.bid+input.ask)/2) > p.maximumSpread) reasons.push('wide-spread')
  }
  if (input.session !== 'regular') reasons.push('outside-regular-session')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.currentSession) || input.orderSession !== input.currentSession) reasons.push('stale-order')
  if (input.newsReviewed !== true) reasons.push('news-not-reviewed')
  return { allowed: !reasons.length, reasons }
}
