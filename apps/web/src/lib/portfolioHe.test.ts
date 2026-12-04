import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { translate } from './i18n'
import { PORTFOLIO_HE } from './portfolio-he'
import { PORTFOLIO_VIEW_KEYS } from './portfolioView'
import { IBKR_LABEL_KEYS } from './ibkrPrices'

/** i18n falls back to English silently. Every key the portfolio screen emits must have Hebrew, either already in HE or
 * in PORTFOLIO_HE (spread into HE in i18n.tsx). */
const src = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const noComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
const hasHe = (k: string) => translate('he', k) !== k || !!PORTFOLIO_HE[k]

function keys(rel: string): string[] {
  const text = noComments(src(rel))
  const out = new Set<string>()
  const lit = `(?:'((?:[^'\\\\\\n]|\\\\.)*)'|"((?:[^"\\\\\\n]|\\\\.)*)")`
  for (const m of text.matchAll(new RegExp(`\\bt\\(\\s*${lit}`, 'g'))) out.add(m[1] ?? m[2])
  // Keys passed through props or picked by a ternary before t(): name="…", note="…", key = '…' : '…'
  for (const m of text.matchAll(new RegExp(`\\b(?:name|note)=${lit}`, 'g'))) out.add(m[1] ?? m[2])
  // Labels handed to a helper that calls t(label), e.g. refresh('Refresh now') in the source line.
  for (const m of text.matchAll(new RegExp(`\\brefresh\\(\\s*${lit}`, 'g'))) out.add(m[1] ?? m[2])
  for (const m of text.matchAll(new RegExp(`[?:]\\s*${lit}`, 'g'))) { const k = m[1] ?? m[2]; if (/[a-z] [a-z]/i.test(k) || /^[A-Z][a-z]/.test(k)) out.add(k) }
  return [...out].map(k => k.replace(/\\'/g, "'"))
}

describe('portfolio Hebrew coverage', () => {
  it('every view-model key has Hebrew', () => {
    expect(PORTFOLIO_VIEW_KEYS.filter(k => !hasHe(k))).toEqual([])
  })
  it('every IBKR price label key has Hebrew', () => {
    expect(Object.values(IBKR_LABEL_KEYS).filter(k => !hasHe(k))).toEqual([])
  })
  it.each([
    '../pages/Overview.tsx', '../components/portfolio/PortfolioHeader.tsx', '../components/portfolio/AttentionStrip.tsx',
    '../components/portfolio/AllocationSplit.tsx', '../components/portfolio/HoldingsList.tsx', '../components/portfolio/HoldingDetail.tsx',
    '../components/portfolio/LongTermEntry.tsx',
  ])('every literal key in %s has Hebrew', rel => {
    const found = keys(rel)
    expect(found.length).toBeGreaterThan(0)
    expect(found.filter(k => !hasHe(k))).toEqual([])
  })
  it('uses the wording the user chose', () => {
    expect(PORTFOLIO_HE['Net deposited capital']).toBe('הון שהופקד נטו')
    expect(PORTFOLIO_HE['Market P&L relative to net deposited capital (not a cash-flow-adjusted return)']).toBe('רווח מהשוק ביחס להון שהופקד נטו (לא תשואה מתואמת תזרים)')
    expect(PORTFOLIO_HE['Record trade']).toBe('רישום עסקה')
    expect(PORTFOLIO_HE['More in the portfolio']).toBe('עוד בתיק')
    expect(PORTFOLIO_HE['{p} of holdings']).toContain('מתוך ההחזקות')
    expect(PORTFOLIO_HE['Target {l}% / {s}% (default: no long-term plan saved)']).toContain('ברירת מחדל')
  })
  it('adds no empty translations', () => {
    expect(Object.entries(PORTFOLIO_HE).filter(([, v]) => !v.trim())).toEqual([])
  })
})
