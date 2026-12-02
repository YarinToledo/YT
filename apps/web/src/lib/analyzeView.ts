/**
 * Pure helpers for the stock analysis screen (/analyze, UX review §5 ג): lens parsing, the search box's direct-symbol
 * choice, the honest state of the market data, the reported figures grouped with a source per figure, the user's saved
 * thesis and risks, and the saved projections. No fetching, no clock. Text values are English i18n keys.
 * Nothing here computes a financial result of its own: figures are read as delivered; the two derived values
 * (annual revenue growth, annual net margin) reuse the existing definitions (market.ts annualRevenueGrowth and
 * CompanyResearchCard's net income ÷ revenue).
 */
import { annualRevenueGrowth, type MarketData, type YearRow } from './market'
import { companyKey, toAppSymbol } from './shareClass'
import type { CompanyHit, Decision } from './research/api'
import type { Draft } from './research/engine'
import type { Est, LtInputs, LtPins, LtSectorMed } from './ltTypes'

// ---------------------------------------------------------------- lenses and sections

/** Sections of the screen, top to bottom. */
export const SECTIONS = ['summary', 'price', 'reported', 'projections', 'value', 'rules', 'technical'] as const
export type SectionId = typeof SECTIONS[number]
/** Lenses a link can open (?lens=…): every section plus `news` (the sources and reports inside the reported data). */
export type Lens = SectionId | 'news'
/** Sections that start collapsed (the calculators, the rule checks and the technical view). */
export const COLLAPSED: readonly SectionId[] = ['value', 'rules', 'technical']

/** Older lens names (the analysis map's nodes) still open the right section. */
const LEGACY: Record<string, Lens> = { overview: 'summary', business: 'summary', growth: 'reported', valuation: 'reported', health: 'reported' }

export function parseLens(v: string | null | undefined): Lens | null {
  const s = (v ?? '').trim().toLowerCase()
  if (!s) return null
  if (s === 'news' || (SECTIONS as readonly string[]).includes(s)) return s as Lens
  return LEGACY[s] ?? null
}

/** The section a lens lives in, and the element to scroll to. */
export function lensTarget(lens: Lens): { section: SectionId; anchor: string } {
  return lens === 'news' ? { section: 'reported', anchor: 'az-news' } : { section: lens, anchor: `az-${lens}` }
}

// ---------------------------------------------------------------- search

const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/

/** The typed text as a ticker when it can be one (Latin letters, digits, dots or dashes; no spaces), else null. */
export function symbolFromQuery(q: string): string | null {
  const s = q.trim().toUpperCase()
  return SYMBOL_RE.test(s) ? s : null
}

export type SearchChoice = { kind: 'company'; hit: CompanyHit } | { kind: 'symbol'; symbol: string }

/** Short and ticker-shaped: up to 5 letters or digits, with an optional class suffix (BRK.B, BF-B). A longer Latin
 * word ("NVIDIA", "PALANTIR") is more likely a company name than a ticker. */
const SHORT_TICKER_RE = /^[A-Z0-9]{1,5}([.\-][A-Z0-9]{1,3})?$/
export const tickerLike = (sym: string): boolean => SHORT_TICKER_RE.test(sym)

/**
 * May the typed text be opened as a symbol of its own? Only when it is not one of the hits, and either it is short and
 * ticker-shaped, or the name search finished for this text and found nothing (or failed). A typed name is never
 * turned into a made-up ticker while the search is still running or when it found companies to pick from.
 * `searchDone`: the company search settled (hits, none, or an error) for exactly this text.
 */
function typedSymbol(q: string, hits: CompanyHit[], allowSymbol: boolean, searchDone: boolean): string | null {
  if (!allowSymbol) return null
  const sym = symbolFromQuery(q)
  if (!sym || hits.some(h => h.ticker.toUpperCase() === sym)) return null
  if (tickerLike(sym)) return sym
  return searchDone && hits.length === 0 ? sym : null
}

/** Enter in the search box: the hit whose ticker is exactly what was typed, else the typed symbol when typedSymbol
 * allows it, else nothing (the user picks from the list). A name typed in Hebrew or English never auto-picks a company
 * and is never opened as a ticker while there are company hits for it. */
export function choiceOnSubmit(q: string, hits: CompanyHit[], allowSymbol: boolean, searchDone = true): SearchChoice | null {
  const sym = symbolFromQuery(q)
  if (!sym) return null
  const exact = hits.find(h => h.ticker.toUpperCase() === sym)
  if (exact) return { kind: 'company', hit: exact }
  const typed = typedSymbol(q, hits, allowSymbol, searchDone)
  return typed ? { kind: 'symbol', symbol: typed } : null
}

/** Whether to offer "Open by symbol <symbol>" beside the company hits: same rule as Enter (typedSymbol). */
export function offerSymbol(q: string, hits: CompanyHit[], allowSymbol: boolean, searchDone = true): string | null {
  return typedSymbol(q, hits, allowSymbol, searchDone)
}

// ---------------------------------------------------------------- market data state

export type MarketCopy = 'fresh' | 'saved' | 'stale' | 'demo'
export type MarketState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  /** Nothing to show: the reason replaces every price, date and "as of". */
  | { kind: 'failed'; reason: string }
  | {
    kind: 'ok'
    /** When the provider snapshot was taken (the function's fetchedAt), never the time of this page load. */
    fetchedAt: string
    copy: MarketCopy
    /** When the browser copy was saved (saved and stale copies). */
    savedAt: number | null
    /** Date of the newest daily bar, or null when there is no price history. */
    lastBar: string | null
    /** Provider of the price history (e.g. FMP), else of the profile; null when not named. */
    provider: string | null
    /** A refresh is running over data already shown. */
    refreshing: boolean
    /** A refresh failed over data already shown. */
    refreshError: string | null
  }

export function marketState(a: { symbol: string | null; loading: boolean; error: string | null; data: MarketData | null; demo: boolean }): MarketState {
  if (!a.symbol) return { kind: 'idle' }
  if (!a.data) {
    if (a.loading) return { kind: 'loading' }
    if (a.error) return { kind: 'failed', reason: a.error }
    return { kind: 'loading' }
  }
  const d = a.data
  const copy: MarketCopy = a.demo ? 'demo' : d.cache?.stale ? 'stale' : d.cache?.cached ? 'saved' : 'fresh'
  return {
    kind: 'ok',
    fetchedAt: d.fetchedAt,
    copy,
    savedAt: copy === 'saved' || copy === 'stale' ? d.cache?.at ?? null : null,
    lastBar: d.bars.length ? d.bars[d.bars.length - 1].date : null,
    provider: d.dataSources?.history ?? d.dataSources?.profile ?? null,
    refreshing: a.loading,
    refreshError: a.loading ? null : a.error,
  }
}

// ---------------------------------------------------------------- reported data

export type FigureFmt = 'usd' | 'pct' | 'x' | 'eps'
export interface Figure {
  /** English label key. */
  label: string
  value: number | null
  fmt: FigureFmt
  /** English key: what the figure covers (e.g. 'Trailing 12 months'). */
  basis: string
  /** Fiscal period end (or year) of an annual figure. */
  period?: string
  currency?: string
  /** Provider that delivered it (FMP, SEC), or 'Calculated' for the two derived values. */
  source: string | null
  /** Filing link for an SEC annual figure. */
  url?: string
  /** English key: why the value is missing. Set only when value is null. */
  missing?: string
  /** English key: how a calculated value is calculated. */
  how?: string
}
export type GroupId = 'revenue' | 'profit' | 'eps' | 'valuation' | 'balance'
export interface FigureGroup { id: GroupId; title: string; figures: Figure[] }

export const GROUP_TITLE: Record<GroupId, string> = {
  revenue: 'Revenue and growth',
  profit: 'Profitability',
  eps: 'Earnings per share (EPS)',
  valuation: 'Valuation',
  balance: 'Balance sheet',
}

/** Newest annual row (by period end, else year). */
export function latestYear(years: YearRow[]): YearRow | null {
  return [...years].sort((a, b) => (b.periodEnd ?? b.year).localeCompare(a.periodEnd ?? a.year))[0] ?? null
}

/** Why annualRevenueGrowth is null, following its own conditions (it is not recomputed here). */
export function growthMissing(years: YearRow[]): string {
  if (years.length < 2) return 'Needs two annual reports'
  const prior = years[years.length - 2], last = years[years.length - 1]
  if (prior.currency !== last.currency) return 'The two latest reports use different currencies'
  if (prior.revenue == null || last.revenue == null) return 'Revenue is missing in one of the two latest reports'
  if (prior.revenue <= 0) return 'The earlier revenue is zero or negative'
  return 'The two latest reports are not consecutive years'
}

function ttmMissing(d: MarketData, part: 'ratios' | 'metrics'): string {
  if (d.errors[part]) return 'Not available: the provider returned an error for this data'
  if (!d.fundamentals) return 'Not available from the data source for this symbol'
  return 'Not reported by the data source'
}

/** The reported figures in four groups (plus the balance sheet), each with its basis and source. Missing figures
 * carry the reason instead of a value. */
export function reportedGroups(d: MarketData): FigureGroup[] {
  const f = d.fundamentals
  const latest = latestYear(d.years)
  const incomeSrc = d.dataSources?.income ?? null
  const ratiosSrc = d.dataSources?.ratios ?? null
  const metricsSrc = d.dataSources?.metrics ?? null
  const profileSrc = d.dataSources?.profile ?? null
  const fileUrl = (metric: string) => latest?.sources?.find(s => s.metric === metric)?.url
  const annualMissing = d.errors.income ? 'Not available: the provider returned an error for this data' : 'No annual report available'
  const annual = (label: string, metric: 'revenue' | 'netIncome' | 'eps', fmt: FigureFmt): Figure => {
    const v = latest ? latest[metric] : null
    return {
      label, value: v ?? null, fmt, basis: 'Latest annual report', period: latest?.periodEnd ?? latest?.year,
      currency: latest?.currency ?? d.profile?.currency ?? undefined, source: incomeSrc, url: fileUrl(metric),
      missing: v == null ? (latest ? 'Not in the latest annual report' : annualMissing) : undefined,
    }
  }
  const ttm = (label: string, key: keyof NonNullable<MarketData['fundamentals']>, fmt: FigureFmt, part: 'ratios' | 'metrics'): Figure => {
    const v = f ? f[key] : null
    return { label, value: v ?? null, fmt, basis: 'Trailing 12 months', source: part === 'ratios' ? ratiosSrc : metricsSrc, missing: v == null ? ttmMissing(d, part) : undefined }
  }
  const growth = annualRevenueGrowth(d.years)
  const margin = latest?.revenue != null && latest.revenue > 0 && latest.netIncome != null ? latest.netIncome / latest.revenue : null
  const cap = d.profile?.marketCap ?? null
  return [
    {
      id: 'revenue', title: GROUP_TITLE.revenue, figures: [
        annual('Revenue', 'revenue', 'usd'),
        {
          label: 'Annual revenue growth', value: growth, fmt: 'pct', basis: 'Two latest annual reports', period: latest?.periodEnd ?? latest?.year,
          source: growth == null ? null : 'Calculated', how: 'Latest annual revenue ÷ the year before − 1, same currency',
          missing: growth == null ? growthMissing(d.years) : undefined,
        },
      ],
    },
    {
      id: 'profit', title: GROUP_TITLE.profit, figures: [
        annual('Net income', 'netIncome', 'usd'),
        {
          label: 'Net margin (annual report)', value: margin, fmt: 'pct', basis: 'Latest annual report', period: latest?.periodEnd ?? latest?.year,
          source: margin == null ? null : 'Calculated', how: 'Net income ÷ revenue',
          missing: margin == null ? (latest ? 'Revenue or net income is missing in the latest report' : annualMissing) : undefined,
        },
        ttm('Gross margin', 'grossMargin', 'pct', 'ratios'),
        ttm('Operating margin', 'operatingMargin', 'pct', 'ratios'),
        ttm('Net margin', 'netMargin', 'pct', 'ratios'),
        ttm('Return on equity', 'roe', 'pct', 'metrics'),
      ],
    },
    { id: 'eps', title: GROUP_TITLE.eps, figures: [annual('EPS (diluted)', 'eps', 'eps')] },
    {
      id: 'valuation', title: GROUP_TITLE.valuation, figures: [
        { label: 'Market cap', value: cap, fmt: 'usd', basis: 'Provider snapshot', source: profileSrc, missing: cap == null ? (d.errors.profile ? 'Not available: the provider returned an error for this data' : 'Not reported by the data source') : undefined },
        ttm('P/E', 'pe', 'x', 'ratios'),
        ttm('P/S', 'ps', 'x', 'ratios'),
        ttm('P/B', 'pb', 'x', 'ratios'),
        ttm('EV/EBITDA', 'evEbitda', 'x', 'metrics'),
        ttm('Dividend yield', 'dividendYield', 'pct', 'ratios'),
        ttm('Free cash flow yield', 'fcfYield', 'pct', 'metrics'),
      ],
    },
    {
      id: 'balance', title: GROUP_TITLE.balance, figures: [
        ttm('Debt / equity', 'debtToEquity', 'x', 'ratios'),
        ttm('Current ratio', 'currentRatio', 'x', 'ratios'),
      ],
    },
  ]
}

// ---------------------------------------------------------------- the user's own thesis and risks

export type SavedFrom = 'longterm' | 'decision' | 'draft'
export interface SavedText { text: string; from: SavedFrom; at: string | null }

const sameSymbol = (a: string | null | undefined, b: string) => !!a && companyKey(toAppSymbol(a)) === companyKey(toAppSymbol(b))

/** The thesis and risks the user wrote for this symbol: the long-term inputs' checklist first (per symbol), then the
 * newest recorded decision, then the open research draft. Null when nothing was written ("לא הוזן" on screen). */
export function savedThesis(a: {
  symbol: string
  lt?: { data: LtInputs; createdAt: string } | null
  decisions?: Decision[]
  draft?: Draft | null
}): { thesis: SavedText | null; risks: SavedText | null } {
  const cl = a.lt?.data.checklist
  const decision = (a.decisions ?? []).filter(d => sameSymbol(d.data?.ticker, a.symbol)).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0]
  const draft = a.draft && sameSymbol(a.draft.ticker, a.symbol) ? a.draft : null
  const pick = (lt: string | undefined, dec: string | undefined, dr: string | undefined): SavedText | null => {
    if (lt?.trim()) return { text: lt.trim(), from: 'longterm', at: a.lt!.createdAt }
    if (dec?.trim()) return { text: dec.trim(), from: 'decision', at: decision!.createdAt }
    if (dr?.trim()) return { text: dr.trim(), from: 'draft', at: null }
    return null
  }
  return {
    thesis: pick(cl?.thesis, decision?.data.thesis, draft?.thesis),
    risks: pick(cl?.risks, decision?.data.counter, draft?.counter),
  }
}

/** The thesis and risks block's state. `partialError`: one of the two sources (research decisions and draft, or the
 * long-term inputs) failed while the other loaded; a field found in neither must then show that reason, not
 * "Not entered", because the missing note may live in the source that failed. */
export type SavedLoad =
  | { state: 'loading' }
  | { state: 'error'; reason: string }
  | { state: 'ready'; thesis: SavedText | null; risks: SavedText | null; partialError?: { source: 'research' | 'longterm'; reason: string } }

type SourceLoad = { state: 'loading' | 'ready' | 'error'; reason?: string }

/** Combines the two loads of the user's notes into one state for the summary. `ltWanted`: the screen loads the long-
 * term inputs (the full page; the research desk's embedded views do not). */
export function savedNotesLoad(a: {
  symbol: string | null
  research: SourceLoad & { decisions: Decision[]; draft: Draft | null }
  lt: SourceLoad & { row: { data: LtInputs; createdAt: string } | null }
  ltWanted: boolean
}): SavedLoad {
  if (!a.symbol) return { state: 'loading' }
  const rFail = a.research.state === 'error'
  const lFail = a.ltWanted && a.lt.state === 'error'
  if (rFail && (lFail || !a.ltWanted)) return { state: 'error', reason: a.research.reason ?? a.lt.reason ?? 'Error' }
  if (a.research.state === 'loading' || (a.ltWanted && a.lt.state === 'loading')) return { state: 'loading' }
  const s = savedThesis({
    symbol: a.symbol,
    lt: a.lt.state === 'ready' ? a.lt.row : null,
    decisions: rFail ? [] : a.research.decisions,
    draft: rFail ? null : a.research.draft,
  })
  const partialError = rFail ? { source: 'research' as const, reason: a.research.reason ?? 'Error' }
    : lFail ? { source: 'longterm' as const, reason: a.lt.reason ?? 'Error' } : undefined
  return partialError ? { state: 'ready', ...s, partialError } : { state: 'ready', ...s }
}

/** Why "Margin vs. your conservative value" is not shown. research/engine.ts assess() computes that margin only for an
 * investment analysis (mode ≠ 'trade'), so a draft left on the trade analysis type has none even with a full range. */
export function marginMissingReason(draft: Pick<Draft, 'mode'> | null | undefined): string {
  return draft?.mode === 'trade'
    ? 'The research draft is set to a trade analysis; the margin of safety is computed for an investment analysis'
    : 'Needs an ordered positive range and a price'
}

/** The research draft when it is about this symbol (its bear/base/bull values belong to it), else null. */
export const draftFor = (draft: Draft | null | undefined, symbol: string): Draft | null => (draft && sameSymbol(draft.ticker, symbol) ? draft : null)

// ---------------------------------------------------------------- projections (saved calculator inputs)

export interface ProjectionsView {
  /** The date the inputs are as of (LtInputs.asOf). */
  asOf: string
  savedAt: string
  source: 'manual' | 'ai'
  ltgPct: number | null
  waccPct: number | null
  multiple: number | null
  ttmEpsAdj: number | null
  estimates: Est[]
  sectorMed: LtSectorMed | null
}

/** The newest saved calculator inputs as read-only projections; null when none were saved. */
export function projectionsView(row: { data: LtInputs; source: 'manual' | 'ai'; asOf: string; createdAt: string } | null | undefined): ProjectionsView | null {
  if (!row) return null
  const d = row.data
  const estimates = d.estimates?.length ? d.estimates : [d.fy1, d.fy2].filter((e): e is Est => !!e)
  return {
    asOf: d.asOf || row.asOf,
    savedAt: row.createdAt,
    source: row.source,
    ltgPct: d.ltgPct ?? null,
    waccPct: d.waccPct ?? null,
    multiple: d.multiple ?? null,
    ttmEpsAdj: d.ttmEpsAdj ?? null,
    estimates,
    sectorMed: d.sectorMed ?? null,
  }
}

// ---------------------------------------------------------------- long-term plan pin

/** "Include in the plan" for one symbol, the same change the long-term Stock tab makes: on adds it (and drops it from
 * the excluded list); off removes it. */
export function toggleInclude(pins: LtPins, s: string, max: number): LtPins {
  const k = companyKey(s)
  const drop = (list: string[]) => list.filter(x => companyKey(x) !== k)
  const on = pins.include.some(x => companyKey(x) === k)
  if (on) return { ...pins, include: drop(pins.include) }
  return { ...pins, include: [...drop(pins.include), s].slice(-max), exclude: drop(pins.exclude) }
}

export const isIncluded = (pins: LtPins, s: string) => pins.include.some(x => companyKey(x) === companyKey(s))
