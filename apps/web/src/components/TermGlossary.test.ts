import { readdirSync, readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { GLOSSARY, TERM_IDS, TERM_LABELS, termForLabel, type TermId } from '../lib/glossary'
import { LabelTerm } from './Term'

// The text copied from learning's glossary (docs/knowledge/glossary-en.md of 15.12.2026 08:58 and glossary-he.md of
// 15.12.2026 09:07, learning's 155-character Hebrew lines). docs/ is
// not in git, so this copy is the reference: a change to a definition must come from the glossary, and this list with it.
const COPY: { id: TermId; def: string; formula: string | null; he: string }[] = [
  { id: "eps", def: "The company's net income divided by its number of shares: how much profit \"belongs\" to each share. It is the base of the P/E and of the value calculator, which uses GAAP EPS for the trailing twelve months, diluted.", formula: "Net income ÷ Shares", he: "הרווח הנקי חלקי מספר המניות: כמה רווח שייך לכל מניה. הבסיס של מכפיל הרווח ושל המחשבון, שמשתמש ב־EPS לפי GAAP, ב־12 החודשים האחרונים, diluted." },
  { id: "pe", def: "The share price divided by earnings per share: how many dollars you pay for each dollar of yearly profit. A P/E of 20 means paying 20 times the yearly profit. The forward P/E uses the expected EPS of a future year instead.", formula: "Price ÷ EPS", he: "מחיר המניה חלקי הרווח למניה: כמה משלמים על כל דולר רווח שנתי. מכפיל 20 = פי 20 מהרווח. מכפיל עתידי (forward) משתמש ברווח הצפוי לשנה עתידית." },
  { id: "peg", def: "The P/E divided by the expected growth rate. It tries to check whether a high P/E is \"justified\" by high growth; the lower it is, the lower the P/E relative to growth. It is not shown when the P/E or the growth is zero or negative.", formula: "Forward P/E ÷ LTG (%)", he: "מכפיל הרווח חלקי הצמיחה הצפויה: האם מכפיל גבוה מוצדק בצמיחה. נמוך יותר = מכפיל נמוך יחסית לצמיחה. לא מוצג כשהמכפיל או הצמיחה אפס או שליליים." },
  { id: "ltg", def: "How much analysts expect earnings per share to grow each year, on average, over the next 3–5 years (their consensus 3–5 year CAGR). It is the g in the value calculator.", formula: null, he: "הצמיחה השנתית הממוצעת ברווח למניה שהאנליסטים צופים ל־3–5 השנים הקרובות (קונצנזוס). זה ה־g במחשבון השווי." },
  { id: "pb", def: "The share price relative to the book value of equity: how much you pay for each dollar of recorded equity. Most useful for banks and insurers. The site takes this figure from its data provider.", formula: "Price ÷ Book value per share", he: "מחיר המניה ביחס להון העצמי בספרים: כמה משלמים על כל דולר הון רשום. מתאים במיוחד לבנקים ולביטוח. הנתון מגיע מספק הנתונים של האתר." },
  { id: "ev_ebitda", def: "The value of the whole business (shares plus debt minus cash) relative to operating profit before depreciation and amortization. It compares companies with different debt more fairly than the P/E.", formula: "(Market cap + Debt − Cash) ÷ EBITDA", he: "שווי כל העסק (מניות ועוד חוב פחות מזומן) ביחס לרווח התפעולי לפני פחת והפחתות. משווה בין חברות עם חוב שונה בצורה הוגנת יותר מ־P/E." },
  { id: "roic", def: "Return on invested capital: how much after-tax operating profit the business makes on each dollar invested in it, from debt and equity together. If it is above the cost of capital, growth creates value. The site shows an approximation with an assumed tax rate.", formula: "EBIT × (1 − Tax rate) ÷ (Debt + Equity − Cash)", he: "רווח תפעולי אחרי מס על כל דולר שהושקע בעסק, מחוב ומהון. מעל מחיר ההון, הצמיחה יוצרת ערך. באתר זה קירוב, עם שיעור מס מונח." },
  { id: "gross_margin", def: "How much is left of each sales dollar after the direct cost of the product. A 60% margin means 60 cents of every sales dollar remain before other expenses.", formula: "Gross profit ÷ Revenue", he: "כמה נשאר מכל דולר מכירות אחרי העלות הישירה של המוצר. שולי 60% = נשארים 60 סנט מכל דולר לפני הוצאות אחרות." },
  { id: "operating_margin", def: "How much operating profit is left of each sales dollar, after all operating expenses and before interest and tax. It measures the profitability of the business itself.", formula: "EBIT ÷ Revenue", he: "כמה רווח תפעולי נשאר מכל דולר מכירות, אחרי הוצאות הפעילות ולפני ריבית ומס. מודד את רווחיות העסק עצמו." },
  { id: "net_margin", def: "How much net income is left of each sales dollar, after all expenses, interest and tax. A 10% margin means 10 cents of profit from every dollar.", formula: "Net income ÷ Revenue", he: "כמה רווח נקי נשאר מכל דולר מכירות, אחרי כל ההוצאות, הריבית והמס. שולי 10% = 10 סנט רווח מכל דולר." },
  { id: "gaap_adj", def: "GAAP is earnings under accounting rules. Adjusted is earnings after management removes items it calls \"non-recurring\". A gap of more than 20% between them is flagged as a sign to look closer. The calculator uses GAAP, and adjusted only when there is no GAAP EPS.", formula: null, he: "GAAP: רווח לפי כללי החשבונאות. Adjusted: אחרי שההנהלה הוציאה פריטים \"לא חוזרים\". פער מעל 20% מסומן לבדיקה. המחשבון משתמש ב־GAAP, וב־adjusted רק כשאין GAAP." },
  { id: "ocf_ni", def: "Compares the cash the business actually generated with the profit it reported. A ratio near 1 or above means the profit is \"backed\" by cash; the course rule asks for at least 0.9. The same ratio without stock-based compensation is shown next to it.", formula: "Operating cash flow ÷ Net income", he: "המזומן מהפעילות ביחס לרווח שדווח. קרוב ל־1 ומעלה = הרווח מגובה במזומן. בכלל של הקורס: לפחות 0.9. לידו מוצג אותו יחס בלי תגמול במניות (SBC)." },
  { id: "fcf", def: "The cash left after the company has paid for its operations and its investment in equipment and growth: money it can return to shareholders or lenders. The free cash flow yield on the site comes from its data provider.", formula: "EBIT × (1 − Tax rate) − (Capex − Depreciation) − Δ Working capital", he: "המזומן שנשאר אחרי מימון הפעילות וההשקעות בציוד ובצמיחה: כסף שאפשר להחזיר לבעלי המניות או לחוב. תשואת ה־FCF באתר מגיעה מספק הנתונים." },
  { id: "div_yield", def: "The yearly dividend per share divided by the share price. A 3% yield means about $3 of dividends a year for every $100 in the stock.", formula: "Dividend per share ÷ Price", he: "הדיבידנד השנתי למניה חלקי מחיר המניה. תשואה של 3% = כ־3 דולר דיבידנד בשנה על כל 100 דולר במניה." },
  { id: "debt_cap", def: "Checks whether the company's debt is high relative to its size. Under the course rule it passes if cash and short-term investments cover the debt, or if net debt is at most 10% of market cap. This check never disqualifies a stock.", formula: "(Debt − Cash) ÷ Market cap", he: "חוב ביחס לגודל החברה. בכלל של הקורס: עובר אם המזומן וההשקעות הקצרות מכסים את החוב, או שהחוב נטו עד 10% משווי השוק. הבדיקה אף פעם לא פוסלת." },
  { id: "debt_equity", def: "How much debt the company has relative to its equity. A ratio of 2 means debt is twice the equity; the higher it is, the more leveraged the company. The site takes this figure from its data provider.", formula: "Debt ÷ Equity", he: "כמה חוב יש לחברה ביחס להון העצמי. יחס 2 = החוב כפול מההון. גבוה יותר = ממונפת יותר. הנתון מגיע מספק הנתונים של האתר." },
  { id: "current_ratio", def: "Current assets (cash, receivables, inventory) divided by the liabilities due within a year. Above 1 means more short-term assets than short-term debts; the course rule asks for at least 1.", formula: "Current assets ÷ Current liabilities", he: "הנכסים השוטפים (מזומן, לקוחות, מלאי) חלקי ההתחייבויות לשנה הקרובה. מעל 1 = יותר נכסים קצרים מחובות קצרים. בכלל של הקורס: לפחות 1." },
  { id: "quick_ratio", def: "Like the current ratio, but without inventory, which cannot always be sold quickly. Above 1 means liquid assets cover short-term debts; the course rule asks for at least 1.", formula: "(Current assets − Inventory) ÷ Current liabilities", he: "כמו יחס שוטף, אבל בלי המלאי, שלא תמיד אפשר למכור מהר. מעל 1 = הנכסים הנזילים מכסים את החובות הקצרים. בכלל של הקורס: לפחות 1." },
  { id: "market_cap", def: "What the whole company is worth on the stock market: share price times number of shares. The course rule asks for at least $300 million, preferably above $2 billion. The site takes this figure from its data provider.", formula: "Price × Shares outstanding", he: "שווי כל החברה בבורסה: מחיר המניה כפול מספר המניות. בכלל של הקורס: לפחות 300 מיליון דולר, ועדיף מעל 2 מיליארד. הנתון מגיע מספק הנתונים." },
]

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const root = new URL('../', import.meta.url)
const code = (readdirSync(root, { recursive: true, withFileTypes: true }) as import('node:fs').Dirent[])
  .filter(d => d.isFile() && /\.tsx?$/.test(d.name) && !/\.test\.|-he\.ts$|He\.ts$|glossary\.ts$/.test(d.name))
  .map(d => readFileSync(`${(d as unknown as { parentPath?: string; path: string }).parentPath ?? (d as unknown as { path: string }).path}/${d.name}`, 'utf8'))
  .join('\n')
const render = (label: string) => renderToStaticMarkup(createElement(LangProvider, null, createElement(LabelTerm, { label, defaultOpen: true })))

describe('Term: the glossary terms on the stock analysis screen and the long-term stock tab', () => {
  it('TERM_LABELS, the whole map (qa on #92): a label moved to another term or dropped fails here', () => {
    expect(TERM_LABELS).toEqual({
      'EPS': 'eps', 'EPS (diluted)': 'eps', 'GAAP EPS': 'eps', 'FY1 EPS': 'eps', 'FY2 EPS': 'eps',
      'P/E': 'pe', 'Forward P/E': 'pe', 'Sector forward P/E': 'pe', 'P/E against the sector': 'pe',
      'PEG': 'peg',
      'Long-term EPS growth (%/year)': 'ltg', 'Long-term growth': 'ltg',
      'P/B': 'pb',
      'EV/EBITDA': 'ev_ebitda',
      'ROIC (approximate, {p}% tax assumed)': 'roic',
      'Gross margin': 'gross_margin',
      'Operating margin': 'operating_margin',
      'Net margin': 'net_margin', 'Net margin (annual report)': 'net_margin', 'Net margin at or above the sector median': 'net_margin',
      'GAAP and adjusted EPS close together': 'gaap_adj', 'Adjusted EPS': 'gaap_adj',
      'OCF ÷ net income': 'ocf_ni', 'Operating cash flow ÷ net income': 'ocf_ni',
      'Free cash flow yield': 'fcf',
      'Dividend yield': 'div_yield',
      'Debt ÷ market cap': 'debt_cap', 'Debt': 'debt_cap',
      'Debt / equity': 'debt_equity',
      'Current ratio': 'current_ratio',
      'Quick ratio': 'quick_ratio',
      'Market cap': 'market_cap',
      'Return on equity': 'roe',
      // The 25 more terms (TermGlossary2.test.ts)
      '20-day average': 'moving_average', '50-day average': 'moving_average', '200-day average': 'moving_average',
      '20-week average': 'moving_average', '50-week average': 'moving_average',
      'RSI (14)': 'rsi', 'RSI': 'rsi', 'MACD': 'macd', 'MACD (12/26/9)': 'macd', 'ATR (14) · daily range': 'atr',
      'Nearest support': 'support_resistance', 'Nearest resistance': 'support_resistance', 'Rel. volume': 'rel_volume',
      'Win rate': 'win_rate', 'Profit factor': 'profit_factor', 'Expectancy': 'expectancy', 'Average R': 'r',
    })
    for (const l of ['Free cash flow ÷ net income', 'Cash ÷ debt', 'Gross margin change']) expect(termForLabel(l), l).toBeNull()
  })
  it('19 new terms, after the 7 from #68 (unchanged)', () => {
    expect(TERM_IDS.slice(0, 7)).toEqual(['fair_value', 'margin', 'implied_return', 'exit_pe', 'wacc', 'g', 'roe'])
    expect(TERM_IDS.slice(7, 26)).toEqual(COPY.map(c => c.id))
  })
  it('each definition and formula is the glossary’s, as written, in English and in Hebrew', () => {
    for (const c of COPY) {
      expect(GLOSSARY[c.id].def, c.id).toBe(c.def)
      expect(GLOSSARY[c.id].formula ?? null, c.id).toBe(c.formula)
      expect(translate('he', c.def), c.id).toBe(c.he)
    }
  })
  it('the terms that show a formula (a fixed list)', () => {
    expect(TERM_IDS.slice(0, 26).filter(id => GLOSSARY[id].formula)).toEqual(['fair_value', 'margin', 'implied_return', 'exit_pe', 'roe',
      'eps', 'pe', 'peg', 'pb', 'ev_ebitda', 'roic', 'gross_margin', 'operating_margin', 'net_margin', 'ocf_ni', 'fcf', 'div_yield',
      'debt_cap', 'debt_equity', 'current_ratio', 'quick_ratio', 'market_cap'])
    expect(GLOSSARY.ltg.formula).toBeUndefined()
    expect(GLOSSARY.gaap_adj.formula).toBeUndefined()
  })
  it('every label key exists in the site code, and each maps to a known term', () => {
    for (const [k, id] of Object.entries(TERM_LABELS)) {
      expect(TERM_IDS, k).toContain(id)
      expect(code.includes(`'${k}'`) || code.includes(`"${k}"`), k).toBe(true)
    }
    expect(termForLabel('P/S')).toBeNull()
    expect(termForLabel('Return on equity')).toBe('roe')
  })
  it('LabelTerm: a label with a term gets the "?" and its definition, formula left to right; others stay plain', () => {
    // The test environment renders in English; the Hebrew text itself is checked above through translate().
    const pe = render('P/E')
    expect(pe).toContain('aria-label="What is P/E?"')
    expect(pe).toContain(COPY.find(c => c.id === 'pe')!.def)
    expect(pe).toContain('<span class="term-f" dir="ltr">Price ÷ EPS</span>')
    expect(render('Long-term growth')).not.toContain('term-f')
    expect(render('P/S')).toBe('P/S')
    expect(render('ROIC (approximate, {p}% tax assumed)')).toContain('term-q')
  })
  it('wired at the three label points', () => {
    expect(src('./analyze/ReportedData.tsx')).toContain('<dt><LabelTerm label={f.label} /></dt>')
    expect(src('./longterm/StockTab.tsx')).toContain('<LabelTerm label={RULE_TEXT[r.id] ?? r.id} />')
    const lc = src('./longterm/LifeCycle.tsx')
    expect(lc).toContain(`<dt><LabelTerm label="Operating margin" /></dt>`)
    expect(lc).toContain(`<dt><LabelTerm label="ROIC (approximate, {p}% tax assumed)" vars={{ p: roicTaxPct() }} /></dt>`)
    // FCF ÷ net income is a ratio, not FCF: its row has no "?" (qa on #92).
    expect(lc).toContain(`<dt>{t('Free cash flow ÷ net income')}</dt>`)
    expect(lc).not.toContain(`<LabelTerm label="Free cash flow ÷ net income"`)
  })
})
