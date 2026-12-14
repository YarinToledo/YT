/** "What is it?" for the terms next to the numbers (team goals, site item 1). English keys; Hebrew in longterm-he.ts.
 * The formulas are the calculator's own (ltValue.fairValue, marginPctOf, annualPctOf), so the text cannot drift from
 * what is computed. Definitions only: no advice. */

export const TERM_IDS = ['fair_value', 'margin', 'implied_return', 'exit_pe', 'wacc', 'g', 'roe'] as const
export type TermId = typeof TERM_IDS[number]

/** formula: shown as its own left-to-right line, untranslated, so a Hebrew line cannot reorder it. */
export const GLOSSARY: Record<TermId, { title: string; def: string; formula?: string }> = {
  fair_value: {
    title: 'Fair value',
    def: 'The course calculator’s value per share. The EPS grows at g for five years, is priced at the exit P/E, and is brought back to today at r.',
    formula: 'EPS × (1 + g)^5 × exit P/E ÷ (1 + r)^5',
  },
  margin: {
    title: 'Margin',
    def: 'How far the fair value is above today’s price. The value rule asks for a minimum margin, shown on the chip above.',
    formula: 'fair value ÷ price − 1',
  },
  implied_return: {
    title: 'Implied %/year',
    def: 'The yearly price return if the EPS grows at g and the stock trades at the exit P/E after five years. Derived, not taught in the course; dividends are not included.',
    formula: '(EPS × (1 + g)^5 × exit P/E ÷ price)^(1/5) − 1',
  },
  exit_pe: {
    title: 'Exit P/E',
    def: 'The price-to-earnings multiple assumed at the end of the five years. When none is typed, the calculator uses the midpoint of today’s (trailing) and the forward P/E.',
  },
  wacc: {
    title: 'r (WACC)',
    def: 'The weighted average cost of capital: the yearly return the company’s investors require, used here as the discount rate. A higher r lowers the fair value.',
  },
  g: {
    title: 'g',
    def: 'The yearly growth of earnings per share over the five years, as entered (usually the analysts’ long-term estimate).',
  },
  roe: {
    title: 'ROE',
    def: 'Return on equity. It shows how much profit the company makes on the owners’ capital; buybacks and negative equity can distort it.',
    formula: 'net income ÷ shareholders’ equity',
  },
}

/** The English keys Term and the glossary show, for the Hebrew test. */
export const GLOSSARY_KEYS: readonly string[] = [
  'What is {x}?',
  ...TERM_IDS.map(id => GLOSSARY[id].def),
]
