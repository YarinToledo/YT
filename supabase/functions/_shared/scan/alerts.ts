// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Telegram alert texts from the IBKR worker's data. Shared with the scan-alert Edge Function (a synced copy lives in
 * supabase/functions/_shared; run `npm run sync:shared` after editing). Pure functions, no browser or Deno APIs. */
import type { Bar } from './indicators.ts'
import { scanStrategies, STRATEGY_TIMING, type StrategyHit, type StrategyId } from './strategyScan.ts'
import { triggerLevels } from './entryCalc.ts'

export type RawBar = [string, number, number, number, number, number]
export interface SymbolBars { symbol: string; bars: RawBar[] }
export interface Candle { open: number; high: number; low: number; close: number }
export interface OpeningCandles { first5: Candle; first30: Candle | null }

const HE: Record<StrategyId, string> = { scSwing: 'SC Swing', dayAfter: 'היום שאחרי', bollinger: 'בולינגר', gap: 'גאפ', scm: 'SCM', scr: 'SCR' }
const usd = (n: number | undefined) => (n == null || !Number.isFinite(n) ? '—' : `$${n.toFixed(2)}`)
const pct = (n: number | undefined) => (n == null ? '' : ` (+${Math.round(n)}%)`)

export const toBars = (rows: RawBar[]): Bar[] =>
  rows.filter(r => Array.isArray(r) && r.length >= 6 && typeof r[0] === 'string' && r.slice(1, 6).every(x => typeof x === 'number' && Number.isFinite(x)))
    .map(([date, open, high, low, close, volume]) => ({ date, open, high, low, close, volume }))

/** Setups for the next session that meet every daily condition (day-after only while days 2–4 are still ahead). */
export function nextSessionHits(rows: SymbolBars[], targetR = 3): StrategyHit[] {
  return scanStrategies(rows.map(r => ({ symbol: r.symbol, name: null, bars: toBars(r.bars) })).filter(c => c.bars.length > 0), targetR)
    .filter(h => h.pass && STRATEGY_TIMING[h.strategy] === 'next' && !(h.strategy === 'dayAfter' && (h.daysSince ?? 0) + 2 > 4))
}

/** First 5-minute candle and the first 30-minute candle (the first six 5-minute bars), from today's 5-minute bars. */
export function openingCandles(bars5: RawBar[]): OpeningCandles | null {
  const b = toBars(bars5)
  if (b.length === 0) return null
  const c = (xs: Bar[]): Candle => ({ open: xs[0].open, high: Math.max(...xs.map(x => x.high)), low: Math.min(...xs.map(x => x.low)), close: xs[xs.length - 1].close })
  return { first5: c(b.slice(0, 1)), first30: b.length >= 6 ? c(b.slice(0, 6)) : null }
}

const FOOTER = (appUrl: string) => `\n\nפרטים ומדריך כניסה: ${appUrl}/scanner\nבדיקת כללים מהשיעורים, לא המלצה. בדוק חדשות וגרף לפני כניסה.`

/** After the close: what meets all conditions for the next session. */
export function closeAlert(day: string, rows: SymbolBars[], appUrl: string): string {
  const hits = nextSessionHits(rows)
  const head = `📊 <b>סורק TOLEDO TRADING TEAM</b> · מסחר ${day} · ${rows.length} מניות נבדקו`
  if (hits.length === 0) return `${head}\n\nאין היום מניה שעומדת בכל התנאים של אסטרטגיות היום הבא.${FOOTER(appUrl)}`
  const lines = hits.map(h => {
    const base = `• <b>${h.symbol}</b> · ${HE[h.strategy]} · סגירה ${usd(h.price)}${pct(h.movePct)}`
    if (h.strategy === 'scSwing' && h.levels) return `${base}\n   קנייה STP LMT ${usd(h.levels.entry)} · סטופ ${usd(h.levels.stop)} · יעד ${h.levels.rr}R ${usd(h.levels.target)}`
    if (h.strategy === 'dayAfter') return `${base}\n   מחר יום ${(h.daysSince ?? 0) + 2} אחרי העלייה: כניסה מעל נר 30 הדקות הראשון. הרמות יישלחו לכאן אחרי 17:00.`
    if (h.strategy === 'bollinger') return `${base}\n   מחר: לבדוק פתיחה מתחת לרצועה התחתונה ${usd(h.refs.lower)}`
    return base
  })
  return `${head}\n\n${lines.join('\n')}${FOOTER(appUrl)}`
}

/** After the first 30 minutes of the next session: levels for day-after setups and the opening check for Bollinger.
 * Null when there is nothing to say. */
export function openAlert(scanDay: string, rows: SymbolBars[], opening: Map<string, RawBar[]>, openDay: string, appUrl: string): string | null {
  if (!(openDay > scanDay)) return null
  const lines: string[] = []
  for (const h of nextSessionHits(rows)) {
    const o = opening.get(h.symbol)
    const c = o ? openingCandles(o) : null
    if (!c) continue
    if (h.strategy === 'dayAfter' && c.first30) {
      const lv = triggerLevels(c.first30.high, c.first30.low, 1.7)
      if (lv) lines.push(`• <b>${h.symbol}</b> · היום שאחרי (יום ${(h.daysSince ?? 0) + 2})\n   נר 30 דק' ראשון ${usd(c.first30.low)}–${usd(c.first30.high)} → כניסה ${usd(lv.entry)} · סטופ ${usd(lv.stop)} · יעד 1.7R ${usd(lv.target)}`)
    } else if (h.strategy === 'bollinger' && h.refs.lower != null && c.first5.open < h.refs.lower) {
      lines.push(`• <b>${h.symbol}</b> · בולינגר: נפתחה ב-${usd(c.first5.open)}, מתחת לרצועה התחתונה ${usd(h.refs.lower)}\n   לחפש בגרף 30 דקות נר שפורץ את הגבוה של הנר הקודם.`)
    } else if (h.strategy === 'scSwing' && h.levels) {
      const above = c.first30 ? c.first30.high >= h.levels.entry : c.first5.high >= h.levels.entry
      lines.push(`• <b>${h.symbol}</b> · SC Swing: ${above ? `הטריגר ${usd(h.levels.entry)} כבר נגע` : `עוד לא נגע בטריגר ${usd(h.levels.entry)}`} (פתיחה ${usd(c.first5.open)})`)
    }
  }
  if (lines.length === 0) return null
  return `⏱ <b>פתיחת המסחר ${openDay}</b> · 30 הדקות הראשונות\n\n${lines.join('\n')}${FOOTER(appUrl)}`
}
