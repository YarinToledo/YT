import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { GLOSSARY, GLOSSARY_KEYS, TERM_IDS, termForLabel, type TermId } from '../lib/glossary'
import { NOTE_TERMS } from '../lib/ltValidity'
import Term, { LabelTerm } from './Term'

// The terms of learning's glossary (docs/knowledge/glossary-he.md, 54 terms) that the site shows, after the 26 of
// #68, #92 and #93. Beta, Piotroski, Beneish and Altman have no screen yet, and ORB is not shown anywhere: they wait.
const NEW: TermId[] = ['cagr', 'roa', 'sbc', 'moving_average', 'support_resistance', 'rsi', 'macd', 'atr', 'bollinger',
  'rel_volume', 'gap', 'sc_swing', 'scr', 'scm', 'day_after', 'ssr', 'r', 'win_rate', 'expectancy', 'profit_factor',
  'drawdown', 'ttm', 'qqq_spy', 'leveraged_etf', 'margin_account']

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const he = (s: string) => translate('he', s)

/** Where each term is on screen: the file and the code that puts it in a Term (one row per place). */
const WIRED: [TermId, string, string][] = [
  ['cagr', './longterm/InputsForm.tsx', `<>{t('Seeking Alpha: EPS FWD Long Term Growth (3–5Y CAGR) (invest-summary@00:48–01:01).')} <Term id="cagr" /></>`],
  ['roa', '../lib/ltValidity.ts', `[T.roe]: 'roa'`],
  ['sbc', '../lib/ltValidity.ts', `[T.sbcGap]: 'sbc'`],
  ['sbc', '../lib/ltValidity.ts', `[T.ocfYoung]: 'sbc'`],
  ['roa', './longterm/LifeCycle.tsx', `{v.note && <>: {t(v.note)}{NOTE_TERMS[v.note] && <> <Term id={NOTE_TERMS[v.note]} /></>}</>}`],
  ['moving_average', './analyze/TechnicalSection.tsx', `['20-day average', v(tech.sma20)]`],
  ['moving_average', './analyze/TechnicalSection.tsx', `<dt><LabelTerm label="20-week average" /></dt>`],
  ['rsi', './analyze/TechnicalSection.tsx', `<dt><LabelTerm label="RSI (14)" /></dt>`],
  ['macd', './analyze/TechnicalSection.tsx', `<dt><LabelTerm label="MACD (12/26/9)" /></dt>`],
  ['atr', './analyze/TechnicalSection.tsx', `['ATR (14) · daily range', v(tech.atr)]`],
  ['support_resistance', './analyze/TechnicalSection.tsx', `<dt><LabelTerm label="Nearest support" /></dt>`],
  ['moving_average', './analyze/TechnicalSection.tsx', `<Fragment key={k}><dt><LabelTerm label={k} /></dt>`],
  ['rel_volume', '../pages/HotStocks.tsx', `<dt><LabelTerm label="Rel. volume" /></dt>`],
  ['rsi', '../pages/HotStocks.tsx', `<dt><LabelTerm label="RSI" /></dt>`],
  ['leveraged_etf', '../pages/HotStocks.tsx', `<Term id="leveraged_etf" />`],
  ['sc_swing', './StrategyScanCard.tsx', `<dt><Term id={STRATEGY_TERM[s]}>{t(STRATEGY_TAG[s])}</Term>`],
  ['ssr', './PlanRow.tsx', `{n.key === SHORT_NOTE && <> <Term id="ssr" /></>}`],
  ['win_rate', '../pages/Analytics.tsx', `<div className="metric-label"><LabelTerm label={label} /></div>`],
  ['drawdown', './longterm/PlanTab.tsx', `<th><Term id="drawdown">{t('Worst year in the course tables')}</Term></th>`],
  ['ttm', './longterm/ValueCard.tsx', `{t('P/E basis: adjusted TTM EPS when typed, else GAAP TTM (assumption). Score and info checks; none of them gates.')} <Term id="ttm" />`],
  ['qqq_spy', './Top10Card.tsx', `<Term id="qqq_spy" />`],
  // The value margin (margin of safety) stays 'margin' in the calculator card; a swap to margin_account fails here (qa on #115).
  ['margin', './longterm/ValueCard.tsx', `<Term id="margin">{t('Margin over the price')}</Term>`],
  ['margin', './longterm/ValueCard.tsx', `<Term id="margin">{t('Margin')}</Term>`],
  ['margin_account', './TradePlanner.tsx', `{t('Position value exceeds account equity — this would need margin.')} <Term id="margin_account" />`],
]

/** The labels that go through LabelTerm, and their term. */
const LABELS: Record<string, TermId> = {
  '20-day average': 'moving_average', '50-day average': 'moving_average', '200-day average': 'moving_average',
  '20-week average': 'moving_average', '50-week average': 'moving_average',
  'RSI (14)': 'rsi', 'RSI': 'rsi',
  'MACD': 'macd', 'MACD (12/26/9)': 'macd',
  'ATR (14) · daily range': 'atr',
  'Nearest support': 'support_resistance', 'Nearest resistance': 'support_resistance',
  'Rel. volume': 'rel_volume',
  'Win rate': 'win_rate', 'Profit factor': 'profit_factor', 'Expectancy': 'expectancy', 'Average R': 'r',
}

describe('Term: the glossary terms the site shows (25 more)', () => {
  it('25 new terms after the 26 of #68, #92 and #93, in this order', () => {
    expect(TERM_IDS.slice(26, 51)).toEqual(NEW)
  })
  it('the terms with no screen yet are not in the glossary code', () => {
    for (const id of ['beta', 'piotroski', 'beneish', 'altman', 'orb']) expect(TERM_IDS as readonly string[], id).not.toContain(id)
  })
  it('every new term has a title, an English definition and its Hebrew', () => {
    for (const id of NEW) {
      expect(GLOSSARY[id].title.length, id).toBeGreaterThan(0)
      expect(GLOSSARY[id].def.length, id).toBeGreaterThan(20)
      expect(GLOSSARY[id].def.replace('OCF ÷ net income', ''), id).not.toMatch(/[÷^]| × /)
      expect(he(GLOSSARY[id].def), id).not.toBe(GLOSSARY[id].def)
      expect(he(GLOSSARY[id].def), id).toMatch(/[֐-׿]/)
      expect(GLOSSARY_KEYS, id).toContain(GLOSSARY[id].def)
    }
  })
  // The text itself (definition, formula and Hebrew) is checked against the glossary for every term in GlossaryCopy.test.ts.
  it('implied growth is the 52nd term (the reverse DCF of #117)', () => {
    expect(TERM_IDS[51]).toBe('implied_growth')
    expect(TERM_IDS.length).toBe(52)
    expect(he(GLOSSARY.implied_growth.title)).toBe('צמיחה גלומה במחיר של היום')
  })
  it('each label maps to its term', () => {
    for (const [k, id] of Object.entries(LABELS)) expect(termForLabel(k), k).toBe(id)
  })
  it('each new term is wired on a screen', () => {
    for (const [id, file, code] of WIRED) expect(src(file), `${id} in ${file}`).toContain(code)
    const wired = new Set([...WIRED.map(w => w[0]), ...Object.values(LABELS),
      // The six strategies share one place in StrategyScanCard (its STRATEGY_TERM map).
      'sc_swing', 'day_after', 'bollinger', 'gap', 'scm', 'scr'])
    for (const id of NEW) expect(wired.has(id), id).toBe(true)
    const scan = src('./StrategyScanCard.tsx')
    expect(scan).toContain(`const STRATEGY_TERM: Record<StrategyId, TermId> = { scSwing: 'sc_swing', dayAfter: 'day_after', bollinger: 'bollinger', gap: 'gap', scm: 'scm', scr: 'scr' }`)
  })
  it('the validity notes that get a term', () => {
    expect(NOTE_TERMS).toEqual({
      'ROE and ROA are unreliable in a young company; equity can even be negative.': 'roa',
      'In young companies the gap comes mostly from stock-based pay.': 'sbc',
      'Stock-based pay inflates cash flow in a young company.': 'sbc',
    })
  })
  it('a Term with no label shows only the "?", named after the term, in English and in Hebrew', () => {
    const en = renderToStaticMarkup(createElement(LangProvider, null, createElement(Term, { id: 'ttm' })))
    expect(en).toContain('aria-label="What is TTM?"')
    expect(en.startsWith('<span class="term"><button')).toBe(true)
    expect(renderToStaticMarkup(createElement(LangProvider, null, createElement(LabelTerm, { label: 'RSI (14)' })))).toContain('aria-label="What is RSI (14)?"')
    // The button's Hebrew name: broker margin is not the value margin (מרווח).
    expect(translate('he', 'What is {x}?', { x: translate('he', GLOSSARY.margin_account.title) })).toBe("מה זה מרג'ין?")
    expect(translate('he', GLOSSARY.drawdown.title)).toBe('ירידה מהשיא')
  })
})
