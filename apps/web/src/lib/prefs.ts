import type { Prefs } from './data'
import { useStore } from './store'

/** Browser cache of the account preferences, so they show instantly and work before the migration. */
const KEY = 'tradepilot-prefs'
export function cachedPrefs(): Prefs {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); if (v && typeof v === 'object' && !Array.isArray(v)) return v } catch { /* ignore */ }
  return legacyPrefs()
}
export function cachePrefs(p: Prefs) { try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* private mode */ } }

/** Values saved per browser before preferences were synced. */
export function legacyPrefs(): Prefs {
  const out: Prefs = {}
  try {
    const top10 = localStorage.getItem('tradepilot-top10'); if (top10) out.top10 = JSON.parse(top10)
    const target = Number(localStorage.getItem('tradepilot-target-r')); if (target > 0) out.targetR = target
    const unit = localStorage.getItem('tradepilot-risk-unit'); if (unit === 'usd' || unit === 'pct') out.riskUnit = unit
    const usd = localStorage.getItem('tradepilot-risk-usd'); if (usd) out.riskUsd = usd
  } catch { /* ignore */ }
  return out
}

/** Read and write one preference. `check` rejects malformed stored values. */
export function usePref<T>(key: string, fallback: T, check: (v: unknown) => v is T): [T, (v: T | null) => void] {
  const { prefs, setPref } = useStore()
  const v = prefs[key]
  return [check(v) ? v : fallback, x => setPref(key, x)]
}
