/** The trade review: mistakes, emotions and a rules checklist per trade (Edgewonk / TradeZella style), and what they
 * cost. Stored on trades as `mistakes text[]`, `emotions text[]` and `checklist jsonb` (backend migration trade_review).
 * Ids are stable and stored in English; labels are i18n keys. Unknown ids from the database are kept but not shown as
 * choices, so a newer list never loses data. */
import { realizedTrades, rMultiple, tradePnl } from './calc'
import type { Trade } from './types'

export interface ReviewOption { id: string; label: string }

export const MISTAKES: readonly ReviewOption[] = Object.freeze([
  { id: 'early_entry', label: 'Entered too early' },
  { id: 'late_entry', label: 'Entered late' },
  { id: 'chased', label: 'Chased the price' },
  { id: 'no_stop', label: 'No stop at entry' },
  { id: 'moved_stop', label: 'Moved the stop away' },
  { id: 'oversized', label: 'Position too large' },
  { id: 'early_exit', label: 'Exited too early' },
  { id: 'late_exit', label: 'Held past the exit' },
  { id: 'off_plan', label: 'Not in the plan' },
  { id: 'revenge', label: 'Revenge trade' },
])

export const EMOTIONS: readonly ReviewOption[] = Object.freeze([
  { id: 'calm', label: 'Calm' },
  { id: 'confident', label: 'Confident' },
  { id: 'hesitant', label: 'Hesitant' },
  { id: 'fearful', label: 'Fearful' },
  { id: 'greedy', label: 'Greedy' },
  { id: 'fomo', label: 'FOMO' },
  { id: 'frustrated', label: 'Frustrated' },
  { id: 'bored', label: 'Bored' },
])

/** The general rules from the lessons, checked before entry. */
export const CHECKLIST_RULES: readonly ReviewOption[] = Object.freeze([
  { id: 'in_plan', label: 'The trade was in my plan for the day' },
  { id: 'setup_rules', label: 'The setup met its entry rules' },
  { id: 'stop_set', label: 'Stop set before entry' },
  { id: 'risk_ok', label: 'Risk within my limit per trade' },
  { id: 'rr_ok', label: 'Reward to risk at or above my minimum' },
  { id: 'size_ok', label: 'Size from the planner, not by feel' },
  { id: 'no_chase', label: 'Entered at my level, did not chase' },
])

export const CHECKLIST_VERSION = 1
export interface Checklist { v: number; items: Record<string, boolean> }

const isStrArr = (x: unknown): x is string[] => Array.isArray(x) && x.every(v => typeof v === 'string')

/** Database value → tag list (unique, in stored order). Anything else reads as empty. */
export function parseTags(x: unknown): string[] {
  return isStrArr(x) ? [...new Set(x)] : []
}

/** Database value → checklist, or null when it is missing or malformed. Non-boolean items are dropped. */
export function parseChecklist(x: unknown): Checklist | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const o = x as { v?: unknown; items?: unknown }
  if (!o.items || typeof o.items !== 'object' || Array.isArray(o.items)) return null
  const items: Record<string, boolean> = {}
  for (const [k, v] of Object.entries(o.items as Record<string, unknown>)) if (typeof v === 'boolean') items[k] = v
  return { v: typeof o.v === 'number' ? o.v : CHECKLIST_VERSION, items }
}

/** Toggle one id in a list, keeping the order of `options` for known ids and unknown ids at the end. */
export function toggleTag(tags: readonly string[], id: string, options: readonly ReviewOption[]): string[] {
  const set = new Set(tags)
  if (set.has(id)) set.delete(id); else set.add(id)
  const known = options.map(o => o.id).filter(k => set.has(k))
  return [...known, ...[...set].filter(k => !options.some(o => o.id === k))]
}

/** Rules answered and rules met, over the current rule list only. */
export function checklistScore(c: Checklist | null | undefined): { met: number; answered: number; total: number } {
  const total = CHECKLIST_RULES.length
  if (!c) return { met: 0, answered: 0, total }
  let met = 0, answered = 0
  for (const r of CHECKLIST_RULES) if (r.id in c.items) { answered++; if (c.items[r.id]) met++ }
  return { met, answered, total }
}

/** True when the review has anything to save. */
export const hasReview = (t: Pick<Trade, 'mistakes' | 'emotions' | 'checklist'>) =>
  Boolean(t.mistakes?.length || t.emotions?.length || (t.checklist && Object.keys(t.checklist.items).length))

export interface TagRow { id: string; label: string; trades: number; net: number; avgR: number | null; winRate: number | null }

function row(id: string, label: string, ts: Trade[]): TagRow {
  const pnls = ts.map(t => tradePnl(t) ?? 0)
  const rs = ts.map(rMultiple).filter((r): r is number => r != null)
  const wins = pnls.filter(p => p > 0).length, losses = pnls.filter(p => p < 0).length
  return {
    id, label, trades: ts.length, net: pnls.reduce((a, b) => a + b, 0),
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
    winRate: wins + losses ? wins / (wins + losses) : null,
  }
}

/** Per tag: closed trades with a known result that carry it, worst net first. Tags no trade carries are left out. */
export function tagRows(trades: Trade[], key: 'mistakes' | 'emotions', options: readonly ReviewOption[]): TagRow[] {
  const closed = realizedTrades(trades)
  return options
    .map(o => row(o.id, o.label, closed.filter(t => t[key]?.includes(o.id))))
    .filter(r => r.trades > 0)
    .sort((a, b) => a.net - b.net)
}

/** Closed trades with a full checklist (every rule answered) split into all rules met vs some missed. */
export function checklistRows(trades: Trade[]): { all: TagRow; some: TagRow; reviewed: number; closed: number } {
  const closed = realizedTrades(trades)
  const full = closed.filter(t => { const s = checklistScore(t.checklist); return s.answered === s.total })
  return {
    all: row('all', 'All rules met', full.filter(t => checklistScore(t.checklist).met === CHECKLIST_RULES.length)),
    some: row('some', 'Some rules missed', full.filter(t => checklistScore(t.checklist).met < CHECKLIST_RULES.length)),
    reviewed: full.length, closed: closed.length,
  }
}

/** Closed trades with a known result and no mistake tagged, among those reviewed (any review field set). */
export function cleanRow(trades: Trade[]): TagRow {
  return row('clean', 'No mistake tagged', realizedTrades(trades).filter(t => hasReview(t) && !t.mistakes?.length))
}
