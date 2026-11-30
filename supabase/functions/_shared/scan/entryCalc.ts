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
