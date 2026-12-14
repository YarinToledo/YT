import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { loadErrorReason } from './loadState'
import { STATUS_KEYS } from './systemStatus'
import { SHELL_HE } from './shell-he'

/** i18n falls back to English silently, so a missing Hebrew entry would show English in the Hebrew UI. These checks
 * cover the shell: navigation, the More and Opportunities pages, the system status and the account-data load states. */

const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const noComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
const hasHe = (k: string) => translate('he', k) !== k || /^[A-Z]{2,5}$/.test(k) || k === 'Top 10' // TWS and Top 10 stay in English

/** Literal keys: t('…') and the label/short/title/desc/title fields of the page tables. */
function keys(rel: string): string[] {
  const text = noComments(src(rel))
  const out = new Set<string>()
  const lit = `(?:'((?:[^'\\\\\\n]|\\\\.)*)'|"((?:[^"\\\\\\n]|\\\\.)*)")`
  for (const m of text.matchAll(new RegExp(`\\bt\\(\\s*${lit}`, 'g'))) out.add(m[1] ?? m[2])
  for (const m of text.matchAll(new RegExp(`\\b(?:label|short|title|desc):\\s*${lit}`, 'g'))) out.add(m[1] ?? m[2])
  return [...out].map(k => k.replace(/\\'/g, "'"))
}

describe('shell Hebrew coverage', () => {
  it('every system status key has Hebrew', () => {
    expect([...STATUS_KEYS, 'Demo', 'Market data', 'System status'].filter(k => !hasHe(k))).toEqual([])
  })

  it('every load-failure reason has Hebrew', () => {
    const samples = ['Failed to fetch', 'timeout', 'JWT expired', 'permission denied for table', 'relation "x" does not exist', 'boom', null]
    expect(samples.map(loadErrorReason).filter(k => !hasHe(k))).toEqual([])
  })

  it.each([
    '../components/Layout.tsx', '../pages/More.tsx', '../pages/Opportunities.tsx', '../components/SystemStatus.tsx',
    '../components/PortfolioSummary.tsx', '../pages/Settings.tsx', '../components/EntryGuide.tsx', '../components/TimeReports.tsx',
    '../pages/Alerts.tsx', '../pages/Mini.tsx', '../components/longterm/LifeCycle.tsx',
    '../components/TradeReviewFields.tsx', '../components/JournalReview.tsx', './tradeReview.ts',
  ])('every literal key in %s has Hebrew', rel => {
    const found = keys(rel)
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter(k => !hasHe(k))).toEqual([])
  })

  it('the shell map adds no empty translations', () => {
    expect(Object.entries(SHELL_HE).filter(([, v]) => !v.trim())).toEqual([])
  })
})
