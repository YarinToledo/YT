// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Order levels from a trigger candle the trader reads on the day (the first 5- or 30-minute candle, an inside bar):
 * buy-stop a tick above its high, stop a tick below its low, target at a multiple of the risk. */
export interface TriggerLevels { entry: number; stop: number; target: number; risk: number; rr: number }

const r2 = (n: number) => Math.round(n * 100) / 100

export function triggerLevels(high: number, low: number, rr: number, tick = 0.01, minStop = 0): TriggerLevels | null {
  if (!(high > 0) || !(low > 0) || !(high > low) || !(rr > 0)) return null
  const entry = r2(high + tick)
  let stop = r2(low - tick)
  if (minStop > 0 && entry - stop < minStop) stop = r2(entry - minStop)
  if (!(stop > 0)) return null
  const risk = r2(entry - stop)
  return { entry, stop, target: r2(entry + rr * risk), risk, rr }
}

/** The short mirror of `triggerLevels`: sell-stop a tick below the candle's low, stop a tick above its high, target
 * `rr` risks below the entry (gap down, gaps@07:47-07:53; Bollinger above the upper band, lesson3@0:06:51-0:07:25).
 * Null when the target would not stay above $0. */
export function triggerLevelsShort(high: number, low: number, rr: number, tick = 0.01, minStop = 0): TriggerLevels | null {
  if (!(high > 0) || !(low > 0) || !(high > low) || !(rr > 0)) return null
  const entry = r2(low - tick)
  let stop = r2(high + tick)
  if (minStop > 0 && stop - entry < minStop) stop = r2(entry + minStop)
  if (!(entry > 0)) return null
  const risk = r2(stop - entry)
  const target = r2(entry - rr * risk)
  if (!(target > 0)) return null
  return { entry, stop, target, risk, rr }
}

/** `triggerLevels` or `triggerLevelsShort` by side. */
export function triggerLevelsFor(side: 'long' | 'short', high: number, low: number, rr: number, tick = 0.01, minStop = 0): TriggerLevels | null {
  return side === 'long' ? triggerLevels(high, low, rr, tick, minStop) : triggerLevelsShort(high, low, rr, tick, minStop)
}

/** Limit price of a stop-limit entry, `pct` beyond the trigger: 3.37 → about 3.45 in the SC Swing lesson
 * (sc-swing@09:46-09:53; 2% is our default, A). Rounded to the cent like the entry guide (entryGuide.ts:33). */
export function stopLimitPrice(entry: number, pct: number, side: 'long' | 'short' = 'long'): number {
  return r2(entry * (side === 'long' ? 1 + pct : 1 - pct))
}
