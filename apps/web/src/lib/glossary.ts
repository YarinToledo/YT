/** "What is it?" for the terms next to the numbers (team goals, site item 1). English keys; Hebrew in longterm-he.ts.
 * The formulas are the calculator's own (ltValue.fairValue, marginPctOf, annualPctOf), so the text cannot drift from
 * what is computed. Definitions only: no advice. */

export const TERM_IDS = ['fair_value', 'margin', 'implied_return', 'exit_pe', 'wacc', 'g', 'roe',
  'eps', 'pe', 'peg', 'ltg', 'pb', 'ev_ebitda', 'roic', 'gross_margin', 'operating_margin', 'net_margin', 'gaap_adj', 'ocf_ni', 'fcf', 'div_yield', 'debt_cap', 'debt_equity', 'current_ratio', 'quick_ratio', 'market_cap',
  'cagr', 'roa', 'sbc', 'moving_average', 'support_resistance', 'rsi', 'macd', 'atr', 'bollinger', 'rel_volume', 'gap', 'sc_swing', 'scr', 'scm', 'day_after', 'ssr', 'r', 'win_rate', 'expectancy', 'profit_factor', 'drawdown', 'ttm', 'qqq_spy', 'leveraged_etf', 'margin_account',
  'implied_growth'] as const
export type TermId = typeof TERM_IDS[number]

/** formula: shown as its own left-to-right line, untranslated, so a Hebrew line cannot reorder it. */
export const GLOSSARY: Record<TermId, { title: string; def: string; formula?: string }> = {
  fair_value: {
    title: 'Fair value',
    def: "The course calculator’s value per share. The EPS grows at g for five years (the default), is priced at the exit P/E, and is brought back to today at r.",
    formula: "EPS × (1 + g)^n × exit P/E ÷ (1 + r)^n; n = forecast years in the criteria (default 5)",
  },
  margin: {
    title: 'Margin',
    def: "How far the fair value is above (or, if negative, below) today’s price. The value rule asks for a minimum margin, shown on the chip above. Under the course rule: at least 40%.",
    formula: 'fair value ÷ price − 1',
  },
  implied_return: {
    title: 'Implied %/year',
    def: "The yearly price return if EPS grows at g and the stock trades at the exit P/E after five years (the default). Derived, not taught in the course; dividends are not included.",
    formula: "(EPS × (1 + g)^n × exit P/E ÷ price)^(1/n) − 1; n = forecast years in the criteria (default 5)",
  },
  exit_pe: {
    title: 'Exit P/E',
    def: 'The price-to-earnings multiple assumed at the end of the five years. When none is typed, the calculator uses the midpoint of today’s (trailing) and the forward P/E (next fiscal year’s average analyst EPS estimate).',
    formula: "Exit P/E = typed, else (trailing P/E + forward P/E) ÷ 2; trailing = price ÷ TTM EPS; forward = price ÷ next fiscal year's average analyst EPS estimate",
  },
  wacc: {
    title: 'r (WACC)',
    def: 'The yearly rate the calculator uses to bring the five-year value back to today. The course uses the company’s WACC (weighted average cost of capital: the return its lenders and shareholders require together). When none is entered, the calculator uses 10%. A higher r lowers the fair value.',
  },
  g: {
    title: 'g',
    def: "The yearly growth of earnings per share over the five years, as entered in the calculator. Usually the analysts' long-term estimate (LTG).",
  },
  roe: {
    title: 'ROE',
    def: 'Return on equity: how much profit the company makes on the owners’ capital. Large buybacks shrink equity and can make it look high; when equity is zero or negative, no ROE is shown.',
    formula: 'net income ÷ shareholders’ equity',
  },
  // The terms below are from docs/knowledge/glossary-en.md and glossary-he.md (learning, 15.12.2026), copied as written.
  eps: {
    title: "EPS",
    def: "The company's net income divided by its number of shares: how much profit \"belongs\" to each share. It is the base of the P/E and of the value calculator, which uses GAAP EPS for the trailing twelve months, diluted.",
    formula: "Net income ÷ Shares",
  },
  pe: {
    title: "P/E",
    def: "The share price divided by earnings per share: how many dollars you pay for each dollar of yearly profit. A P/E of 20 means paying 20 times the yearly profit. The forward P/E uses the expected EPS of a future year instead.",
    formula: "Price ÷ EPS",
  },
  peg: {
    title: "PEG",
    def: "The P/E divided by the expected growth rate. It tries to check whether a high P/E is \"justified\" by high growth; the lower it is, the lower the P/E relative to growth. It is not shown when the P/E or the growth is zero or negative.",
    formula: "Forward P/E ÷ LTG (%)",
  },
  ltg: {
    title: "LTG",
    def: "How much analysts expect earnings per share to grow each year, on average, over the next 3–5 years (their consensus 3–5 year CAGR). It is the g in the value calculator.",
  },
  pb: {
    title: "P/B",
    def: "The share price relative to the book value of equity: how much you pay for each dollar of recorded equity. Most useful for banks and insurers. The site takes this figure from its data provider.",
    formula: "Price ÷ Book value per share",
  },
  ev_ebitda: {
    title: "EV/EBITDA",
    def: "The value of the whole business (shares plus debt minus cash) relative to operating profit before depreciation and amortization. It compares companies with different debt more fairly than the P/E.",
    formula: "(Market cap + Debt − Cash) ÷ EBITDA",
  },
  roic: {
    title: "ROIC",
    def: "Return on invested capital: how much after-tax operating profit the business makes on each dollar invested in it, from debt and equity together. If it is above the cost of capital, growth creates value. The site shows an approximation with an assumed tax rate.",
    formula: "EBIT × (1 − Tax rate) ÷ (Debt + Equity − Cash)",
  },
  gross_margin: {
    title: "Gross margin",
    def: "How much is left of each sales dollar after the direct cost of the product. A 60% margin means 60 cents of every sales dollar remain before other expenses.",
    formula: "Gross profit ÷ Revenue",
  },
  operating_margin: {
    title: "Operating margin",
    def: "How much operating profit is left of each sales dollar, after all operating expenses and before interest and tax. It measures the profitability of the business itself.",
    formula: "EBIT ÷ Revenue",
  },
  net_margin: {
    title: "Net margin",
    def: "How much net income is left of each sales dollar, after all expenses, interest and tax. A 10% margin means 10 cents of profit from every dollar.",
    formula: "Net income ÷ Revenue",
  },
  gaap_adj: {
    title: "GAAP / adjusted EPS",
    def: "GAAP is earnings under accounting rules. Adjusted is earnings after management removes items it calls \"non-recurring\". A gap of more than 20% between them is flagged as a sign to look closer. The calculator uses GAAP, and adjusted only when there is no GAAP EPS.",
  },
  ocf_ni: {
    title: "OCF ÷ net income",
    def: "Compares the cash the business actually generated with the profit it reported. A ratio near 1 or above means the profit is \"backed\" by cash; the course rule asks for at least 0.9. The same ratio without stock-based compensation is shown next to it.",
    formula: "Operating cash flow ÷ Net income",
  },
  fcf: {
    title: "FCF",
    def: "The cash left after the company has paid for its operations and its investment in equipment and growth: money it can return to shareholders or lenders. The free cash flow yield on the site comes from its data provider.",
    formula: "EBIT × (1 − Tax rate) − (Capex − Depreciation) − Δ Working capital",
  },
  div_yield: {
    title: "Dividend yield",
    def: "The yearly dividend per share divided by the share price. A 3% yield means about $3 of dividends a year for every $100 in the stock.",
    formula: "Dividend per share ÷ Price",
  },
  debt_cap: {
    title: "Debt ÷ market cap",
    def: "Checks whether the company's debt is high relative to its size. Under the course rule it passes if cash and short-term investments cover the debt, or if net debt is at most 10% of market cap. This check never disqualifies a stock.",
    formula: "(Debt − Cash) ÷ Market cap",
  },
  debt_equity: {
    title: "Debt / equity",
    def: "How much debt the company has relative to its equity. A ratio of 2 means debt is twice the equity; the higher it is, the more leveraged the company. The site takes this figure from its data provider.",
    formula: "Debt ÷ Equity",
  },
  current_ratio: {
    title: "Current ratio",
    def: "Current assets (cash, receivables, inventory) divided by the liabilities due within a year. Above 1 means more short-term assets than short-term debts; the course rule asks for at least 1.",
    formula: "Current assets ÷ Current liabilities",
  },
  quick_ratio: {
    title: "Quick ratio",
    def: "Like the current ratio, but without inventory, which cannot always be sold quickly. Above 1 means liquid assets cover short-term debts; the course rule asks for at least 1.",
    formula: "(Current assets − Inventory) ÷ Current liabilities",
  },
  market_cap: {
    title: "Market cap",
    def: "What the whole company is worth on the stock market: share price times number of shares. The course rule asks for at least $300 million, preferably above $2 billion. The site takes this figure from its data provider.",
    formula: "Price × Shares outstanding",
  },
  // The terms below are from glossary-en.md and glossary-he.md (learning, 15.12.2026 21:05), copied as written.
  cagr: {
    title: "CAGR",
    def: "The constant yearly growth rate that would take a value from its start to its end. An \"average\" growth that accounts for compounding.",
    formula: "(End ÷ Start)^(1/years) − 1",
  },
  roa: {
    title: "ROA",
    def: "Net income relative to all of the company's assets: how much profit each dollar of assets produces, regardless of how they were financed.",
    formula: "Net income ÷ Total assets",
  },
  sbc: {
    title: "SBC",
    def: "Stock-based compensation: pay to employees in shares or options instead of cash. It is a real expense, because existing shareholders end up owning a smaller slice. Shown next to OCF ÷ net income.",
  },
  moving_average: {
    title: "Moving average",
    def: "The average closing price of the last N days, updated every day. On the site, a price above the 200-day average is described as a long-term uptrend.",
    formula: "SMA(N) = Σ Close(last N) ÷ N",
  },
  support_resistance: {
    title: "Support / resistance",
    def: "Support: a price level below the current price where the stock stopped falling and rose before. Resistance: a level above, where it stopped rising and fell. On the site: the nearest swing low or high (the extreme of 5 candles on each side, last 120 candles).",
  },
  rsi: {
    title: "RSI",
    def: "A number from 0 to 100 that compares gains with losses over the last 14 days. On the site, 70 and above is \"overbought\" and 30 and below is \"oversold\".",
    formula: "100 − 100 ÷ (1 + Avg gain ÷ Avg loss)",
  },
  macd: {
    title: "MACD",
    def: "The difference between a fast (12) and a slow (26) moving average. When it crosses above its signal line, the site describes positive momentum; below it, negative.",
    formula: "EMA12 − EMA26; Signal = EMA9(MACD)",
  },
  atr: {
    title: "ATR",
    def: "How much the stock moves on a typical day, in dollars, averaged over the last 14 days. The site uses it to set the stop distance.",
    formula: "SMA14(max(High − Low, |High − Prev close|, |Low − Prev close|))",
  },
  bollinger: {
    title: "Bollinger",
    def: "A band around the 20-day average, 2.1 standard deviations wide on each side. In the course strategy: an open outside the band in a major index, trading toward the return inside.",
    formula: "SMA20 ± 2.1 × σ20",
  },
  rel_volume: {
    title: "Relative volume",
    def: "Today's trading volume relative to the average. 2× means twice as many shares traded today as usual. Unusual volume suggests something is happening in the stock. The hot-stocks scan asks for at least 2×.",
    formula: "Volume ÷ Avg volume(50)",
  },
  gap: {
    title: "Gap",
    def: "When the stock opens far from yesterday's close, usually because of news. In the course strategy: a gap of 5% or more, and a breakout of the first 5-minute candle, with a 2R target.",
    formula: "Open ÷ Prev close − 1",
  },
  sc_swing: {
    title: "SC Swing",
    def: "A multi-day strategy: after a sharp jump in a small stock, wait for an \"inside\" candle (a small range inside the previous one) and buy its breakout. Stop at its low, target 2R–5R.",
  },
  scr: {
    title: "SCR",
    def: "An intraday strategy in cheap stocks that jumped: after 2–5 candles without a new high, enter on the breakout. A high target, about 4R.",
  },
  scm: {
    title: "SCM",
    def: "An intraday strategy on the 1-minute chart, in cheap stocks that jumped sharply: buy the breakout after a pullback to the 20-period average. Most of the position is sold at 1.5R–2R.",
  },
  day_after: {
    title: "Day After",
    def: "A strategy for days 2–4 after a big jump: buy the breakout of the first 30-minute candle. The assumption is that the momentum continues. Target 1.7R.",
  },
  ssr: {
    title: "SSR",
    def: "Short sale restriction: a limit on short selling a specific stock. Before a short trade, check in TWS whether shares can be borrowed and whether the restriction is active.",
  },
  r: {
    title: "R",
    def: "The amount you lose if the stop is hit. A trade that made twice its risk is 2R. It measures trades of different sizes in the same unit.",
    formula: "1R = (Entry − Stop) × Shares; Result in R = P&L ÷ 1R",
  },
  win_rate: {
    title: "Win rate",
    def: "The share of closed trades that made money; a trade that closed at zero is not counted. On its own it does not say whether a strategy is profitable: the size of the wins matters too. Shown with a 95% Wilson range.",
    formula: "Wins ÷ (Wins + Losses)",
  },
  expectancy: {
    title: "Expectancy",
    def: "How much you make or lose on average per trade if you repeat it many times. A positive expectancy is the basic condition for a profitable strategy.",
    formula: "$: Net P&L ÷ Closed trades; R: Win rate × Target − (1 − Win rate) − Costs",
  },
  profit_factor: {
    title: "Profit factor",
    def: "Total profits divided by total losses. Above 1 means you made more than you lost; 1.5 means a dollar and a half of profit for every dollar of loss.",
    formula: "Gross profit ÷ Gross loss",
  },
  drawdown: {
    title: "Drawdown",
    def: "How far the portfolio can fall in a bad period. In the long-term plan, the site checks how much a bad year from the past would have taken off all the assets, against the limit you set.",
    formula: "Stock share × Worst-year decline",
  },
  ttm: {
    title: "TTM",
    def: "Trailing twelve months: the last four quarters together, instead of the last fiscal year, so the figure is more current. For the balance sheet, the latest one is used.",
    formula: "Last fiscal year − Same period last year + Year to date",
  },
  qqq_spy: {
    title: "QQQ / SPY",
    def: "QQQ is an ETF on the Nasdaq-100 and SPY one on the S&P 500. Each buys a broad basket of large stocks at once. They are the base of the course portfolio.",
  },
  leveraged_etf: {
    title: "Leveraged ETF",
    def: "A fund that tries to deliver 2× or 3× the daily move of an index or stock, or its inverse. The leverage resets every day, so over time the result differs from the multiple.",
  },
  margin_account: {
    // Not "Margin": that key is the value margin (מרווח) on the long-term screens.
    title: "Margin account",
    def: "A loan from the broker to buy more than the account holds, with the account's securities as collateral. You can lose more than you deposited. The site warns when a position is worth more than the account equity.",
  },
  // The reverse DCF of #117 (glossary-en.md and glossary-he.md, learning, 15.12.2026 21:34), copied as written.
  implied_growth: {
    title: "Implied growth",
    def: "The yearly EPS growth over the five years (the default) at which the calculator's fair value equals today's price exactly. Above the analysts' g means the price assumes more growth than they expect. Derived, not taught in the course.",
    formula: "g₀ = (P × (1 + r)^n ÷ (EPS × Exit P/E))^(1/n) − 1; n = forecast years in the criteria (default 5)",
  },
}

/** The English keys Term and the glossary show, for the Hebrew test. */
export const GLOSSARY_KEYS: readonly string[] = [
  'What is {x}?',
  ...TERM_IDS.map(id => GLOSSARY[id].def),
]

/** Site labels (the glossary's keys, as the site writes them, before t()) → their term. Glossary keys that are not a
 * label in the code are left out, and so are labels that do not go through LabelTerm ("Cash ÷ debt", "Gross margin
 * change") or whose meaning is not the term's ("Free cash flow ÷ net income" is a ratio, not FCF). No label → no "?". */
export const TERM_LABELS: Readonly<Record<string, TermId>> = {
  "EPS": 'eps',
  "EPS (diluted)": 'eps',
  "GAAP EPS": 'eps',
  "FY1 EPS": 'eps',
  "FY2 EPS": 'eps',
  "P/E": 'pe',
  "Forward P/E": 'pe',
  "Sector forward P/E": 'pe',
  "P/E against the sector": 'pe',
  "PEG": 'peg',
  "Long-term EPS growth (%/year)": 'ltg',
  "Long-term growth": 'ltg',
  "P/B": 'pb',
  "EV/EBITDA": 'ev_ebitda',
  "ROIC (approximate, {p}% tax assumed)": 'roic',
  "Gross margin": 'gross_margin',
  "Operating margin": 'operating_margin',
  "Net margin": 'net_margin',
  "Net margin (annual report)": 'net_margin',
  "Net margin at or above the sector median": 'net_margin',
  "GAAP and adjusted EPS close together": 'gaap_adj',
  "Adjusted EPS": 'gaap_adj',
  "OCF ÷ net income": 'ocf_ni',
  "Operating cash flow ÷ net income": 'ocf_ni',
  "Free cash flow yield": 'fcf',
  "Dividend yield": 'div_yield',
  "Debt ÷ market cap": 'debt_cap',
  "Debt": 'debt_cap',
  "Debt / equity": 'debt_equity',
  "Current ratio": 'current_ratio',
  "Quick ratio": 'quick_ratio',
  "Market cap": 'market_cap',
  'Return on equity': 'roe',
  "20-day average": 'moving_average',
  "50-day average": 'moving_average',
  "200-day average": 'moving_average',
  "20-week average": 'moving_average',
  "50-week average": 'moving_average',
  "RSI (14)": 'rsi',
  "RSI": 'rsi',
  "MACD": 'macd',
  "MACD (12/26/9)": 'macd',
  "ATR (14) · daily range": 'atr',
  "Nearest support": 'support_resistance',
  "Nearest resistance": 'support_resistance',
  "Rel. volume": 'rel_volume',
  "Win rate": 'win_rate',
  "Profit factor": 'profit_factor',
  "Expectancy": 'expectancy',
  "Average R": 'r',
}

/** The term for a label as written in the code (before t()), or null. */
export const termForLabel = (label: string): TermId | null => TERM_LABELS[label] ?? null
