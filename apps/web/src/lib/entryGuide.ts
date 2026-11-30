/** How the course lessons enter each setup, as steps for one scan result. Rules come from the lesson transcripts;
 * where a lesson leaves something open, the guide says so instead of filling it in. Display only. */
import type { StrategyHit } from './strategyScan'

export interface Step { key: string; vars?: Record<string, string | number> }
export interface CalcSpec {
  /** Which candle the trader reads on the day. */
  candle: string
  rrOptions: number[]
  rr: number
  minStop: number
}
export interface Guide {
  /** 'plan': orders can be placed in advance. 'trigger': levels come from a candle next session.
   * 'review': same-day setup (the signal session is over). 'expired': the entry window has passed. */
  mode: 'plan' | 'trigger' | 'expired' | 'review'
  steps: Step[]
  open: Step[]
  calc: CalcSpec | null
}

const usd = (n: number | undefined) => (n == null ? '—' : `$${n.toFixed(2)}`)
const r2 = (n: number) => Math.round(n * 100) / 100

export function entryGuide(h: StrategyHit): Guide {
  switch (h.strategy) {
    case 'scSwing': {
      const l = h.levels
      if (!l) return { mode: 'review', steps: [], open: [], calc: null }
      return {
        mode: 'plan',
        steps: [
          { key: 'Next session (from 16:30 Israel): a buy STP LMT order, good till cancelled: trigger {e}, limit about {lim}.', vars: { e: usd(l.entry), lim: usd(r2(l.entry * 1.02)) } },
          { key: 'Attach a stop (STP, GTC) at {s}, the inside bar’s low.', vars: { s: usd(l.stop) } },
          { key: 'Attach a sell limit (GTC) at {t}, {rr}R. The lesson: at least 2R, preferably 2–5R.', vars: { t: usd(l.target), rr: l.rr } },
          { key: 'After each close, move the stop up to the low of the last session.' },
          { key: 'Usual holding period: up to 5–6 days.' },
        ],
        open: [{ key: 'The lesson does not say how long to leave the order if it is not triggered.' }],
        calc: null,
      }
    }
    case 'dayAfter': {
      const day = (h.daysSince ?? 0) + 2
      if (day > 4) return { mode: 'expired', steps: [{ key: 'The entry window (days 2–4 after the big day) has passed.' }], open: [], calc: null }
      return {
        mode: 'trigger',
        steps: [
          { key: 'The next session is day {d} after the big day (entries on days 2–4 only).', vars: { d: day } },
          { key: 'Wait for the first 30-minute candle to close (16:30–17:00 Israel).' },
          { key: 'Buy a cent above that candle’s high; stop at its low.' },
          { key: 'Target 1.7R (the lesson: 61% win rate; 1.5R–2R was also positive).' },
          { key: 'No trigger? Try again the next session, up to day 4.' },
          { key: 'Before entering, check that real news was behind the move.' },
        ],
        open: [{ key: 'The lesson does not set a cut-off time or an order type.' }],
        calc: { candle: 'First 30-minute candle', rrOptions: [1.5, 1.7, 2], rr: 1.7, minStop: 0 },
      }
    }
    case 'bollinger':
      return {
        mode: 'trigger',
        steps: [
          { key: 'Next session: check whether it opens below the lower band ({l}).', vars: { l: usd(h.refs.lower) } },
          { key: 'If it does, switch to the 30-minute chart and wait for a candle that breaks the previous 30-minute candle’s high.' },
          { key: 'Buy above that high; stop at the low of that 30-minute candle.' },
          { key: 'No fixed target: the lesson’s statistics run from 1R to 8R, best around 5–6R; hold up to 10 days.' },
          { key: 'Option 2 from the lesson: a limit order placed in advance a few percent below the band; set the stop at the end of the day under the daily low; target near the middle band ({m}).', vars: { m: usd(h.refs.mid) } },
        ],
        open: [{ key: 'The lesson works both ways (a short after an open above the upper band); the scanner checks the long side only.' }],
        calc: { candle: '30-minute breakout candle', rrOptions: [2, 3, 5, 6], rr: 3, minStop: 0 },
      }
    case 'gap':
      return {
        mode: 'review',
        steps: [
          { key: 'Same day only: right after the first 5-minute candle closes (16:35 Israel), buy above its high.' },
          { key: 'Stop at the low of that first candle, unchanged.' },
          { key: 'Target 2R; if neither stop nor target is hit, close shortly before the close.' },
          { key: 'The lesson prefers a stop under 5% of the entry, a 5–10% gap and a price above $15, and requires significant news.' },
        ],
        open: [],
        calc: { candle: 'First 5-minute candle', rrOptions: [2], rr: 2, minStop: 0 },
      }
    case 'scm':
      return {
        mode: 'review',
        steps: [
          { key: 'Same day, from 16:45 Israel, on the 1-minute chart: a breakout after a pullback to the 20 average.' },
          { key: 'Stop at the higher of the technical support and the 20 average, at least 15¢ below the entry.' },
          { key: 'Sell 70–80% at 1.5R–2R; trail the rest and close it before the end of the day.' },
        ],
        open: [{ key: 'The lesson does not define the exact trigger candle or order type.' }],
        calc: { candle: 'Breakout candle', rrOptions: [1.5, 2], rr: 2, minStop: 0.15 },
      }
    case 'scr':
      return {
        mode: 'review',
        steps: [
          { key: 'Same day, on the 5-minute chart, entries until 19:00 Israel.' },
          { key: 'Wait for 2–5 candles that do not make a new high, then buy a cent above the high; the entry must be above the 9 average.' },
          { key: 'Stop at least 6¢ below the entry (the lesson prefers 10–20¢ or more).' },
          { key: 'Target at least 2R, recommended about 4R.' },
        ],
        open: [{ key: 'The lesson does not state the exact stop level.' }],
        calc: { candle: 'Breakout candle', rrOptions: [2, 3, 4], rr: 4, minStop: 0.06 },
      }
  }
}
