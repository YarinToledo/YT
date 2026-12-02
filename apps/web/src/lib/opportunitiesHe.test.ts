import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { OPPORTUNITIES_HE } from './opportunities-he'
import { ANALYZE_HE } from './analyze-he'
import { FRESH_KEYS, QUALITY_KEYS, QUALITY_MANUAL_KEY } from './resultView'
import { WATCH_REASON_KEYS } from './watchView'

/** i18n falls back to English silently. Every key the Opportunities & watch and Stock analysis screens emit must have
 * Hebrew (UX review §7 steps 3 and 4). Symbols, tickers and English finance abbreviations stay as they are. */
const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const noComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
const KEEP_ENGLISH = new Set(['GAAP', 'P/S', 'P/B', 'EV/EBITDA', 'P/E', 'EPS', 'FMP', 'SEC', 'TWS', 'IBKR', 'AI', 'Hot Stocks', 'Shortlist', 'Top 10'])
const hasHe = (k: string) => translate('he', k) !== k || KEEP_ENGLISH.has(k) || /^[A-Z0-9/.\-+ ]{1,10}$/.test(k) || !/[a-z]/i.test(k)

function keys(rel: string): string[] {
  const text = noComments(src(rel))
  const out = new Set<string>()
  const lit = `(?:'((?:[^'\\\\\\n]|\\\\.)*)'|"((?:[^"\\\\\\n]|\\\\.)*)")`
  for (const m of text.matchAll(new RegExp(`\\bt\\(\\s*${lit}`, 'g'))) out.add(m[1] ?? m[2])
  // Keys handed to a component or a view model that calls t() on them.
  // (field names such as key: 'stopPct' are not text, so only values that read as words count)
  const words = (k: string) => !/^[A-Za-z]+\/[A-Za-z_]+$/.test(k) && (/[a-z] [a-z]/i.test(k) || /^[A-Z][a-z]/.test(k)) // not a time zone
  for (const m of text.matchAll(new RegExp(`\\b(?:key|titleKey|noteKey|labelKey):\\s*${lit}`, 'g'))) { const k = m[1] ?? m[2]; if (words(k)) out.add(k) }
  // Keys picked by a ternary before t(): cond ? 'A' : 'B'
  for (const m of text.matchAll(new RegExp(`[?:]\\s*${lit}`, 'g'))) { const k = m[1] ?? m[2]; if (words(k)) out.add(k) }
  return [...out].map(k => k.replace(/\\'/g, "'"))
}

const FILES = [
  '../pages/Opportunities.tsx', '../pages/MarketWatch.tsx', '../pages/Scanner.tsx', '../pages/HotStocks.tsx', '../pages/Agents.tsx',
  '../components/StrategyScanCard.tsx', '../components/PlanRow.tsx',
  '../components/opportunities/ResultCard.tsx', '../components/opportunities/EmptyStateScan.tsx',
  '../components/opportunities/WatchRow.tsx', '../components/opportunities/WatchRemoveDialog.tsx',
  '../pages/Analyze.tsx', '../components/AnalysisMap.tsx',
  '../components/analyze/CompanySearch.tsx', '../components/analyze/CompanyFacts.tsx', '../components/analyze/Section.tsx',
  '../components/analyze/SummarySection.tsx', '../components/analyze/PriceSection.tsx', '../components/analyze/ReportedData.tsx',
  '../components/analyze/Projections.tsx', '../components/analyze/LongTermSections.tsx', '../components/analyze/TechnicalSection.tsx',
  './resultView.ts', './watchView.ts', './analyzeView.ts',
]

describe('Opportunities & watch and Stock analysis Hebrew coverage', () => {
  it('every view-model key has Hebrew', () => {
    const all = [...Object.values(FRESH_KEYS), ...Object.values(QUALITY_KEYS), ...Object.values(WATCH_REASON_KEYS)]
    expect(all.filter(k => !hasHe(k))).toEqual([])
  })
  it.each(FILES)('every literal key in %s has Hebrew', rel => {
    expect(keys(rel).filter(k => !hasHe(k))).toEqual([])
  })
  it('names the plan quality by what the code checks, not as a grade', () => {
    expect(translate('he', QUALITY_KEYS.A)).toBe('כל הבדיקות המחושבות עברו')
    expect(translate('he', QUALITY_KEYS.B)).toBe('אף בדיקת חובה לא נכשלה')
    expect(translate('he', QUALITY_MANUAL_KEY)).toBe('נשארה בדיקה ידנית')
    expect(src('../components/PlanRow.tsx')).not.toContain("'Grade {q}'")
  })
  it('the Hot Stocks sort-value wording names the RSI deduction the score applies (review S3-6)', () => {
    expect(src('./hotstocks.ts')).toMatch(/- Math\.max\(0, \(r \?\? 50\) - 80\)/)
    const hot = src('../pages/HotStocks.tsx')
    expect(hot).toContain('minus the RSI points above 80')
    expect(hot).toContain('subtracts the RSI points above 80')
  })
  it('adds no empty translations and no "live" wording', () => {
    const all = { ...OPPORTUNITIES_HE, ...ANALYZE_HE }
    expect(Object.entries(all).filter(([, v]) => !v.trim())).toEqual([])
    expect(Object.values(all).filter(v => /(^|\s)חי(\s|$)/.test(v))).toEqual([])
  })
})
