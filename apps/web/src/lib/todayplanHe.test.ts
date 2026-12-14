import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { etInstant, NYSE_CLOSED, NYSE_EARLY } from './marketClock'
import { buildDemoDay, DEMO_LABEL, DEMO_NAME, demoRows } from './planDemo'
import { evaluateSession } from './planEngine'
import { applyDailyLimit, DEFAULT_PLAN_SETTINGS, parsePlanSettings, positionWarnings, rewardRiskCheck } from './planRisk'
import { sizePlan } from './planSizing'
import { makePlan, PLAN_STRATEGIES, type Plan, type PlanSettings } from './planTypes'
import { PLAN_DISCLAIMER, planState, SECTION_TITLES, UNTRACKED_NO_BARS, UNTRACKED_NOTE, type Heartbeat, type PlanSource } from './sessionData'
import { STRATEGYSCAN_HE } from './strategyscan-he'
import { SWEEP_HE } from './sweep-he'
import { TODAYPLAN_HE } from './todayplan-he'

/** Every English key the day-plan lib modules and the /plan page can show must have Hebrew in TODAYPLAN_HE (i18n
 * falls back to English silently, so nothing else would catch a missing entry). Keys are collected three ways:
 * by running the engine over the fictional demo day at many moments and settings, by calling the remaining
 * key-emitting functions (banners, sizing errors, limits), and by reading the sources for literal keys. */

const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')

/** Single-quoted literals on the lines of a lib source that build keys (`key:`, `ck(`, `error:`), keeping those that
 * read as text (a space, no citation '@'). Comments are dropped first. */
const noComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

function libSourceKeys(text: string): string[] {
  const code = noComments(text)
  const out: string[] = []
  for (const line of code.split('\n')) {
    if (!/\bkey:|\bck\(|\berror:/.test(line)) continue
    for (const m of line.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) if (/\s/.test(m[1]) && !m[1].includes('@')) out.push(m[1])
  }
  return out
}

/** Literal keys in the page's sources: t('…'), t(x ? '…' : '…'), tk('…'), <Tx k="…">, { key: '…' }. */
function uiSourceKeys(source: string): string[] {
  const text = noComments(source)
  const out: string[] = []
  const lit = `'((?:[^'\\\\\\n]|\\\\.)*)'`
  for (const re of [new RegExp(`\\bt\\(\\s*${lit}`, 'g'), new RegExp(`\\btk\\(\\s*${lit}`, 'g'), new RegExp(`\\bkey:\\s*${lit}`, 'g'), /\bk="([^"]*)"/g]) {
    for (const m of text.matchAll(re)) out.push(m[1])
  }
  for (const m of text.matchAll(new RegExp(`\\bt\\(\\s*[\\w.!=' ]+?\\?\\s*${lit}\\s*:\\s*${lit}`, 'g'))) out.push(m[1], m[2])
  return out
}

const LIB_FILES = ['./planDaily.ts', './planIntraday.ts', './planTrack.ts', './planRisk.ts', './planSizing.ts', './planEngine.ts', './sessionData.ts', './planDemo.ts']
const UI_FILES = ['../pages/TodayPlan.tsx', '../components/PlanRow.tsx', '../components/SessionBar.tsx', '../components/PlanRiskStrip.tsx', '../components/PlanSettings.tsx', '../components/NewsCheck.tsx']

function planKeys(plans: readonly Plan[], into: Set<string>) {
  for (const p of plans) {
    for (const c of p.checks) into.add(c.key)
    for (const n of p.notes) into.add(n.key)
    for (const n of p.track?.notes ?? []) into.add(n.key)
  }
}

/** Keys the lib modules emit at run time. */
function runtimeLibKeys(): Set<string> {
  const keys = new Set<string>([PLAN_DISCLAIMER, UNTRACKED_NOTE, UNTRACKED_NO_BARS, DEMO_LABEL, DEMO_NAME, ...Object.values(SECTION_TITLES),
    ...Object.values(PLAN_STRATEGIES).map(s => s.tag), ...Object.values(NYSE_CLOSED), ...Object.values(NYSE_EARLY)])

  // The engine over the demo day: normal and half days, several moments, both Day After stops, the daily limit,
  // the 70% gap variant and the end-of-day sweep.
  const variants: PlanSettings[] = [DEFAULT_PLAN_SETTINGS, parsePlanSettings({ dayAfterStop: 'twoThirds', minRR: 2 })]
  for (const day of ['2026-12-01', '2026-11-27', '2026-12-24', '2027-03-15']) {
    for (const settings of variants) {
      for (const tradesToday of [0, 2]) planKeys(buildDemoDay(day, { settings, tradesToday }).result.plans, keys)
      const rows = demoRows(day)
      for (const time of ['09:20', '09:41', '10:06', '10:31', '11:02', '12:01', '12:11', '13:31', '15:01', '15:58']) {
        for (const gapStop70 of [false, true]) planKeys(evaluateSession({ day, now: etInstant(day, time), rows, settings, gapStop70 }).plans, keys)
      }
      planKeys(evaluateSession({ day, now: etInstant(day, '16:20'), rows, settings, final: true }).plans, keys)
    }
  }

  // Banners: every source, heartbeat state and calendar case
  const hb = (over: Partial<Heartbeat>, at: number): Heartbeat => ({ v: 2, at: new Date(at).toISOString(), workerAt: null, connected: true, phase: 'open', lagS: 900,
    delayed: true, asOf: null, stale: null, blocked: null, focus: {}, budget: null, jobs: {}, errors: [], ...over })
  const cases: { day: string; now: number }[] = [
    { day: '2026-12-01', now: etInstant('2026-12-01', '11:00') },     // open
    { day: '2026-12-28', now: etInstant('2026-12-25', '11:00') },     // Christmas
    { day: '2026-11-27', now: etInstant('2026-11-27', '10:00') },     // half day
    { day: '2028-01-04', now: etInstant('2028-01-04', '10:00') },     // year not built in
  ]
  for (const { day, now } of cases) {
    for (const source of ['demo', 'live', 'scan', 'none'] as PlanSource[]) {
      for (const heartbeat of [null, hb({}, now - 60_000), hb({}, now - 3_600_000), hb({ connected: false }, now - 60_000), hb({ lagS: null }, now - 60_000)]) {
        for (const plans of [0, 3]) {
          const banners = planState({ source, day, now, heartbeat, asOf: '09:40', delayed: true, plans, scanDay: '2026-11-20', staleScan: true, showingToday: true })
          for (const b of banners) keys.add(b.key)
        }
      }
    }
  }

  // Sizing errors, warnings, the daily limit and the reward:risk check
  const base = makePlan({ symbol: 'X', strategy: 'gap', side: 'long', entryDay: '2026-12-01', order: { type: 'STP', entry: 10, limit: null, tif: 'DAY' }, stop: 9, target: 12, risk: 1 })
  for (const [plan, usd] of [[{ ...base, status: 'forming' as const }, 10], [base, null], [base, 0.5]] as [Plan, number | null][]) {
    const s = sizePlan(plan, usd, { equity: 1000 })
    if (!s.ok) keys.add(s.error)
  }
  for (const h of ['day', 'multi'] as const) for (const n of positionWarnings(100_000, 1000, h)) keys.add(n.key)
  planKeys(applyDailyLimit([base], 2), keys)
  keys.add(rewardRiskCheck(2, 1.5).key)
  return keys
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()

describe('TODAYPLAN_HE', () => {
  const runtime = runtimeLibKeys()
  const fromLibSource = LIB_FILES.flatMap(f => libSourceKeys(src(f)))
  const libKeys = [...new Set([...runtime, ...fromLibSource])].sort()
  const uiKeys = [...new Set(UI_FILES.flatMap(f => uiSourceKeys(src(f))))].sort()

  it('the collectors find the keys (a broken pattern must not pass silently)', () => {
    expect(libKeys.length).toBeGreaterThan(120)
    expect(uiKeys.length).toBeGreaterThan(120)
    for (const k of ['Gap of at least {pct} at the open', 'Not an ETF', 'Act now', 'Christmas', 'Day after Thanksgiving',
      'Daily limit: {n} trades opened today (the lesson allows {max})', 'Trigger moved to the {t} candle: it did not break the previous one']) {
      expect(libKeys, k).toContain(k)
    }
    for (const k of ['Waiting for trigger', 'Buy STP LMT {entry}, limit {limit}, {tif}', 'Plan trade', 'Levels at {israel} Israel · {et} NY, from the trigger candle', 'Long', 'Short entry ({type})']) {
      expect(uiKeys, k).toContain(k)
    }
  })

  it('has Hebrew for every key the lib modules can emit', () => {
    const missing = libKeys.filter(k => !TODAYPLAN_HE[k]?.trim())
    expect(missing).toEqual([])
  })

  it('has Hebrew for every key the page shows (here or in the scanner dictionary it reuses)', () => {
    const missing = uiKeys.filter(k => !TODAYPLAN_HE[k]?.trim() && !STRATEGYSCAN_HE[k]?.trim())
    expect(missing).toEqual([])
  })

  it('keeps every {placeholder} of the English key', () => {
    const bad = Object.entries(TODAYPLAN_HE).filter(([en, he]) => placeholders(en).join() !== placeholders(he).join()).map(([en]) => en)
    expect(bad).toEqual([])
  })

  it('agrees with the scanner and strategy-tag dictionaries on shared keys', () => {
    for (const other of [STRATEGYSCAN_HE, SWEEP_HE]) {
      const differ = Object.keys(TODAYPLAN_HE).filter(k => k in other && other[k] !== TODAYPLAN_HE[k])
      expect(differ).toEqual([])
    }
  })
})

describe('notes written by the day-plan function', () => {
  // Keys from supabase/functions/day-plan (LOSS_NOTE_KEY, NO_CAPITAL_NOTE_KEY, earnings NOTE_KEY): the server writes the
  // English key and the page translates it, so each needs Hebrew with the same placeholders.
  it.each([
    'Daily loss limit reached: {loss} of {limit} lost today',
    'No trading capital: equity is zero or negative',
    'Earnings report on {date}: the hold may include it',
  ])('%s has Hebrew with the same placeholders', key => {
    const he = TODAYPLAN_HE[key]
    expect(he).toBeTruthy()
    const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    expect(vars(he)).toEqual(vars(key))
  })
})
