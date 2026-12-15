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

// Copied from glossary-en.md and glossary-he.md (15.12.2026 21:05; docs/ is not in git, so this copy is the reference).
const COPY: { id: TermId; def: string; formula: string | null; he: string }[] = [
  { id: "cagr", def: "The constant yearly growth rate that would take a value from its start to its end. An \"average\" growth that accounts for compounding.", formula: "(End ÷ Start)^(1/years) − 1", he: "קצב הצמיחה השנתי הקבוע שהיה מביא מנקודת ההתחלה לנקודת הסוף. \"ממוצע\" של צמיחה שמתחשב בריבית דריבית." },
  { id: "roa", def: "Net income relative to all of the company's assets: how much profit each dollar of assets produces, regardless of how they were financed.", formula: "Net income ÷ Total assets", he: "רווח נקי ביחס לכל הנכסים של החברה. מודד כמה רווח מפיקים מכל דולר נכסים, בלי קשר לאיך הם מומנו." },
  { id: "sbc", def: "Stock-based compensation: pay to employees in shares or options instead of cash. It is a real expense, because existing shareholders end up owning a smaller slice. Shown next to OCF ÷ net income.", formula: null, he: "שכר שהחברה משלמת לעובדים במניות או באופציות במקום במזומן. זו הוצאה אמיתית: בעלי המניות הקיימים מקבלים נתח קטן יותר." },
  { id: "moving_average", def: "The average closing price of the last N days, updated every day. On the site, a price above the 200-day average is described as a long-term uptrend.", formula: "SMA(N) = Σ Close(last N) ÷ N", he: "ממוצע מחירי הסגירה של N הימים האחרונים, שמתעדכן כל יום. מחיר מעל ממוצע 200 יום מתואר באתר כמגמת עלייה ארוכה." },
  { id: "support_resistance", def: "Support: a price level below the current price where the stock stopped falling and rose before. Resistance: a level above, where it stopped rising and fell. On the site: the nearest swing low or high (the extreme of 5 candles on each side, last 120 candles).", formula: null, he: "תמיכה: רמת מחיר מתחת למחיר הנוכחי, שבה המניה עצרה ועלתה בעבר. התנגדות: רמה מעל, שבה המניה עצרה וירדה." },
  { id: "rsi", def: "A number from 0 to 100 that compares gains with losses over the last 14 days. On the site, 70 and above is \"overbought\" and 30 and below is \"oversold\".", formula: "100 − 100 ÷ (1 + Avg gain ÷ Avg loss)", he: "מספר בין 0 ל־100 שמשווה עליות לירידות ב־14 הימים האחרונים. באתר: 70 ומעלה \"קנוי יתר\", 30 ומטה \"מכור יתר\"." },
  { id: "macd", def: "The difference between a fast (12) and a slow (26) moving average. When it crosses above its signal line, the site describes positive momentum; below it, negative.", formula: "EMA12 − EMA26; Signal = EMA9(MACD)", he: "ההפרש בין ממוצע נע מהיר (12) לאיטי (26). כשהוא חוצה מעל קו הסיגנל שלו, האתר מתאר מומנטום חיובי. מתחת: שלילי." },
  { id: "atr", def: "How much the stock moves on a typical day, in dollars, averaged over the last 14 days. The site uses it to set the stop distance.", formula: "SMA14(max(High − Low, |High − Prev close|, |Low − Prev close|))", he: "כמה המניה זזה ביום טיפוסי, בדולרים, בממוצע של 14 הימים האחרונים. משמש באתר לקביעת מרחק הסטופ." },
  { id: "bollinger", def: "A band around the 20-day average, 2.1 standard deviations wide on each side. In the course strategy: an open outside the band in a major index, trading toward the return inside.", formula: "SMA20 ± 2.1 × σ20", he: "רצועה סביב ממוצע 20, ברוחב 2.1 סטיות תקן לכל צד. באסטרטגיה של הקורס: פתיחה מחוץ לרצועה במדד גדול, ומסחר לכיוון החזרה פנימה." },
  { id: "rel_volume", def: "Today's trading volume relative to the average. 2× means twice as many shares traded today as usual. Unusual volume suggests something is happening in the stock. The hot-stocks scan asks for at least 2×.", formula: "Volume ÷ Avg volume(50)", he: "מחזור המסחר של היום ביחס למחזור הממוצע. פי 2 = נסחרו היום פי שניים מניות מהרגיל. מחזור חריג מעיד שקורה משהו במניה." },
  { id: "gap", def: "When the stock opens far from yesterday's close, usually because of news. In the course strategy: a gap of 5% or more, and a breakout of the first 5-minute candle, with a 2R target.", formula: "Open ÷ Prev close − 1", he: "כשהמניה נפתחת רחוק מהסגירה של אתמול, בדרך כלל בגלל חדשות. באסטרטגיה של הקורס: פער של 5% ומעלה, ופריצה של נר 5 הדקות הראשון." },
  { id: "sc_swing", def: "A multi-day strategy: after a sharp jump in a small stock, wait for an \"inside\" candle (a small range inside the previous one) and buy its breakout. Stop at its low, target 2R–5R.", formula: null, he: "אסטרטגיה של כמה ימים: אחרי זינוק חד במניה קטנה, מחכים לנר \"פנימי\" (טווח קטן בתוך הנר הקודם), וקונים בפריצה שלו." },
  { id: "scr", def: "An intraday strategy in cheap stocks that jumped: after 2–5 candles without a new high, enter on the breakout. A high target, about 4R.", formula: null, he: "אסטרטגיה תוך־יומית במניות זולות שזינקו: אחרי 2–5 נרות בלי שיא חדש, נכנסים בפריצה. יעד גבוה, בערך 4R." },
  { id: "scm", def: "An intraday strategy on the 1-minute chart, in cheap stocks that jumped sharply: buy the breakout after a pullback to the 20-period average. Most of the position is sold at 1.5R–2R.", formula: null, he: "אסטרטגיה תוך־יומית בגרף של דקה, במניות זולות שזינקו חזק: קונים בפריצה אחרי תיקון לממוצע 20." },
  { id: "day_after", def: "A strategy for days 2–4 after a big jump: buy the breakout of the first 30-minute candle. The assumption is that the momentum continues. Target 1.7R.", formula: null, he: "אסטרטגיה לימים 2–4 אחרי זינוק גדול: קונים בפריצה של נר 30 הדקות הראשון. ההנחה: המומנטום ממשיך." },
  { id: "ssr", def: "Short sale restriction: a limit on short selling a specific stock. Before a short trade, check in TWS whether shares can be borrowed and whether the restriction is active.", formula: null, he: "הגבלה על מכירה בחסר (שורט) במניה מסוימת. לפני עסקת שורט צריך לבדוק ב־TWS אם יש מניות להשאלה ואם ההגבלה פעילה." },
  { id: "r", def: "The amount you lose if the stop is hit. A trade that made twice its risk is 2R. It measures trades of different sizes in the same unit.", formula: "1R = (Entry − Stop) × Shares; Result in R = P&L ÷ 1R", he: "הסכום שתפסיד אם הסטופ ייפגע. עסקה שהרוויחה פעמיים מהסיכון = 2R. מודדים כך עסקאות בגדלים שונים באותה יחידה." },
  { id: "win_rate", def: "The share of closed trades that made money; a trade that closed at zero is not counted. On its own it does not say whether a strategy is profitable: the size of the wins matters too. Shown with a 95% Wilson range.", formula: "Wins ÷ (Wins + Losses)", he: "כמה מהעסקאות הסגורות הרוויחו. עסקה שיצאה באפס לא נספרת. לבד הוא לא אומר אם האסטרטגיה רווחית: צריך גם את גודל הרווח." },
  { id: "expectancy", def: "How much you make or lose on average per trade if you repeat it many times. A positive expectancy is the basic condition for a profitable strategy.", formula: "$: Net P&L ÷ Closed trades; R: Win rate × Target − (1 − Win rate) − Costs", he: "כמה מרוויחים או מפסידים בממוצע על כל עסקה, אם חוזרים עליה הרבה פעמים. תוחלת חיובית היא התנאי הבסיסי לאסטרטגיה רווחית." },
  { id: "profit_factor", def: "Total profits divided by total losses. Above 1 means you made more than you lost; 1.5 means a dollar and a half of profit for every dollar of loss.", formula: "Gross profit ÷ Gross loss", he: "סך כל הרווחים חלקי סך כל ההפסדים. מעל 1 = הרווחת יותר משהפסדת. ‏1.5 = על כל דולר הפסד הרווחת דולר וחצי." },
  { id: "drawdown", def: "How far the portfolio can fall in a bad period. In the long-term plan, the site checks how much a bad year from the past would have taken off all the assets, against the limit you set.", formula: "Stock share × Worst-year decline", he: "כמה התיק יכול לרדת בתקופה רעה. בתוכנית לטווח ארוך האתר בודק כמה הייתה מורידה שנה גרועה מהעבר מכל הנכסים, מול הגבול שקבעת." },
  { id: "ttm", def: "Trailing twelve months: the last four quarters together, instead of the last fiscal year, so the figure is more current. For the balance sheet, the latest one is used.", formula: "Last fiscal year − Same period last year + Year to date", he: "ארבעת הרבעונים האחרונים יחד, במקום השנה הפיננסית האחרונה, כדי שהנתון יהיה עדכני יותר. במאזן משתמשים במאזן האחרון." },
  { id: "qqq_spy", def: "QQQ is an ETF on the Nasdaq-100 and SPY one on the S&P 500. Each buys a broad basket of large stocks at once. They are the base of the course portfolio.", formula: null, he: "QQQ היא תעודת סל על Nasdaq-100, ו־SPY על S&P 500. כל אחת קונה בבת אחת סל רחב של מניות גדולות. זה הבסיס של התיק בקורס." },
  { id: "leveraged_etf", def: "A fund that tries to deliver 2× or 3× the daily move of an index or stock, or its inverse. The leverage resets every day, so over time the result differs from the multiple.", formula: null, he: "קרן שמנסה לתת פי 2 או פי 3 מהתנועה היומית של מדד או מניה, או את ההפך. המינוף מתאפס כל יום, ולכן לאורך זמן התוצאה שונה מהמכפיל." },
  { id: "margin_account", def: "A loan from the broker to buy more than the account holds, with the account's securities as collateral. You can lose more than you deposited. The site warns when a position is worth more than the account equity.", formula: null, he: "הלוואה מהברוקר כדי לקנות יותר ממה שיש בחשבון, כשהניירות בחשבון משמשים בטוחה. אפשר להפסיד יותר מהכסף שהפקדת." },
]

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
  it('each definition and formula is the glossary’s, as written, in English and in Hebrew', () => {
    expect(COPY.map(c => c.id)).toEqual(NEW)
    for (const c of COPY) {
      expect(GLOSSARY[c.id].def, c.id).toBe(c.def)
      expect(GLOSSARY[c.id].formula ?? null, c.id).toBe(c.formula)
      expect(he(c.def), c.id).toBe(c.he)
    }
  })
  it('implied growth (the reverse DCF of #117): learning’s text, as written (glossary 15.12.2026 21:34)', () => {
    expect(TERM_IDS[51]).toBe('implied_growth')
    expect(TERM_IDS.length).toBe(52)
    expect(GLOSSARY.implied_growth.title).toBe('Implied growth')
    expect(GLOSSARY.implied_growth.def).toBe("The yearly EPS growth over the five years at which the calculator's fair value equals today's price exactly. Above the analysts' g means the price assumes more growth than they expect. Derived, not taught in the course.")
    expect(GLOSSARY.implied_growth.formula).toBe('g₀ = (P × (1 + r)^5 ÷ (EPS × Exit P/E))^(1/5) − 1')
    expect(he(GLOSSARY.implied_growth.def)).toBe('קצב הצמיחה השנתי ברווח למניה ב־5 השנים, שבו השווי ההוגן במחשבון שווה בדיוק למחיר של היום. גבוה מה־g של האנליסטים = המחיר מניח יותר צמיחה ממה שהם צופים. מחושב, לא מהקורס.')
    expect(he(GLOSSARY.implied_growth.title)).toBe('צמיחה גלומה במחיר של היום')
  })
  it('expectancy: the formula names both forms, since the journal card shows dollars and the expectancy table R (qa on #115)', () => {
    expect(GLOSSARY.expectancy.formula).toBe('$: Net P&L ÷ Closed trades; R: Win rate × Target − (1 − Win rate) − Costs')
  })
  it('g and implied return: the glossary’s text (learning added them, 15.12.2026 21:05); the formula stays the calculator’s', () => {
    expect(GLOSSARY.g.def).toBe("The yearly growth of earnings per share over the five years, as entered in the calculator. Usually the analysts' long-term estimate (LTG).")
    expect(he(GLOSSARY.g.def)).toBe('הצמיחה השנתית ברווח למניה ב־5 השנים, כפי שהוזנה במחשבון. בדרך כלל זו תחזית האנליסטים לטווח ארוך (LTG).')
    expect(GLOSSARY.implied_return.def).toBe('The yearly price return if EPS grows at g and the stock trades at the exit P/E after five years. Derived, not taught in the course; dividends are not included.')
    expect(he(GLOSSARY.implied_return.def)).toBe('התשואה השנתית במחיר, אם הרווח למניה יצמח ב־g והמניה תיסחר במכפיל היציאה בעוד 5 שנים. מחושב, לא מהקורס, ובלי דיבידנדים.')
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
