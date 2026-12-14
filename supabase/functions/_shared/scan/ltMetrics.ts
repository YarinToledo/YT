// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Series + price → LtMetrics (final spec v1 §3.4). Pure (synced to Deno): no fetch, clock or storage.
 * Margins, growth and ratios are fractions. A value that needs a missing or non-positive input is null, never guessed:
 * the rules then show na/unknown. Price is USD, so cap, P/E and P/S are null when the filings use another currency. */
import type { LtMetrics, Num, Series } from './ltTypes.ts'
import { lifeCycle } from './ltLifeCycle.ts'
import { industry } from './ltIndustry.ts'
import { sustainableGrowth } from './ltSustainable.ts'

/** |price/EPS − cap/NI| above this share of price/EPS marks mixed share classes (A). It cannot catch an ADR ratio: a
 * per-ADS price against per-ordinary-share EPS and share count skews both sides alike. Foreign filers (20-F/40-F) are
 * therefore left without cap, P/E, P/S and debt ÷ cap (flag adr_ratio_unknown). */
export const PE_TOLERANCE = 0.25

export interface MetricsInput {
  s: string
  name: string
  series: Series | null
  price: Num
  day: string | null
  sector: string | null
  sectorSrc: LtMetrics['sectorSrc']
  /** SEC SIC code, for non-members without a GICS sector. */
  sic?: number | null
  /** GICS sub-industry (index members), for the industry tags only. */
  subIndustry?: string | null
}

/** GICS Financials, or SIC 6000–6799 except 6798 (REITs). */
export function isFinancial(sector: string | null, sic?: number | null): boolean {
  if (sector) return sector === 'Financials'
  return typeof sic === 'number' && sic >= 6000 && sic <= 6799 && sic !== 6798
}

const ok = (x: Num | undefined): x is number => typeof x === 'number' && Number.isFinite(x)
const div = (a: Num | undefined, b: Num | undefined): Num => (ok(a) && ok(b) && b !== 0 ? a / b : null)
/** a ÷ b only when b > 0 (margins on revenue, growth on a positive base). */
const divPos = (a: Num | undefined, b: Num | undefined): Num => (ok(a) && ok(b) && b > 0 ? a / b : null)
const growth = (cur: Num | undefined, prev: Num | undefined): Num => (ok(cur) && ok(prev) && prev > 0 ? cur / prev - 1 : null)
const sub = (a: Num | undefined, b: Num | undefined): Num => (ok(a) && ok(b) ? a - b : null)

/** P/E and P/S from price, cap, EPS and revenue; null with `pe_inconsistent` when price/EPS and cap/NI disagree. */
function valuation(price: Num, cap: Num, eps: Num, ni: Num, rev: Num, usd: boolean): { pe: Num; ps: Num; inconsistent: boolean } {
  if (!usd) return { pe: null, ps: null, inconsistent: false }
  const pe = ok(price) && ok(eps) && eps > 0 ? price / eps : null
  if (pe !== null && ok(cap) && ok(ni) && ni > 0 && Math.abs(pe - cap / ni) > PE_TOLERANCE * pe) {
    return { pe: null, ps: null, inconsistent: true }
  }
  return { pe, ps: divPos(cap, rev), inconsistent: false }
}

export function computeMetrics(i: MetricsInput): LtMetrics {
  const s = i.series
  const fin = isFinancial(i.sector, i.sic)
  const flags = new Set(s?.flags ?? ['no_facts'])
  const usd = !s || s.currency === 'USD'
  // The ADS ratio is unknown for a 20-F/40-F filer, so a USD price cannot be set against its per-share figures.
  const adr = usd && flags.has('foreign_filer')
  if (adr) flags.add('adr_ratio_unknown')
  const priced = usd && !adr
  const price = ok(i.price) && i.price > 0 ? i.price : null
  const t = s?.ttm ?? null
  const p = s?.ttmPrev ?? null
  const b = s?.bal ?? null
  const cap = priced && price !== null && s?.shares ? price * s.shares.val : null
  const rev = t?.rev ?? null
  const ni = t?.ni ?? null
  const eps = t?.eps ?? null
  const ocf = t?.ocf ?? null
  const fcf = sub(ocf, t?.capex)
  const fcfPrev = sub(p?.ocf, p?.capex)
  const v = valuation(price, cap, eps, ni, rev, priced)
  if (v.inconsistent) flags.add('pe_inconsistent')
  const gmOf = (x: { gp: Num; rev: Num } | undefined) => (fin || !x ? null : divPos(x.gp, x.rev))
  const fy = s?.fy ?? []
  const cashAll = ok(b?.cash) ? b!.cash! + (b!.sti ?? 0) : null
  const debt = b?.debt ?? null
  const om = divPos(t?.op, rev)
  const revY = growth(rev, p?.rev)
  return {
    v: 1, s: i.s, name: i.name, sector: i.sector, sectorSrc: i.sectorSrc, fin, cur: s?.currency ?? 'USD',
    price, day: i.day, cap, rev, ni, eps, ocf, fcf,
    gm: gmOf(t ?? undefined), om, nm: divPos(ni, rev), ocfm: divPos(ocf, rev),
    revY, revQ: growth(s?.q?.cur.rev, s?.q?.yearAgo?.rev), epsY: growth(eps, p?.eps), fcfY: growth(fcf, fcfPrev),
    pe: v.pe, ps: v.ps,
    cashDebt: ok(debt) && debt > 0 ? div(cashAll, debt) : null,
    debtCap: divPos(debt, cap),
    debt: ok(debt) ? debt : null,
    curRatio: divPos(b?.assetsCur, b?.liabCur),
    // Companies without inventory do not tag it; it counts as 0 only when current assets are known.
    quick: ok(b?.assetsCur) ? divPos(b!.assetsCur! - (b!.inventory ?? 0), b?.liabCur) : null,
    ocfNi: divPos(ocf, ni),
    roe: divPos(ni, b?.equity), roa: divPos(ni, b?.assets),
    gmTrend: fy.length >= 4 ? sub(gmOf(fy[0]), gmOf(fy[3])) : null,
    liabChg: b && s?.balPrev ? sub(divPos(b.liab, b.assets), divPos(s.balPrev.liab, s.balPrev.assets)) : null,
    buyback: t?.buyback ?? null,
    // FY0…FY−3 only: the series keeps six years for the life-cycle stage, the rule counts four.
    profYears: fy.length ? fy.slice(0, 4).filter(y => ok(y.ni) && y.ni > 0).length : null,
    lc: lifeCycle({ series: s, fin, revY, om, fcf, ni, buyback: t?.buyback ?? null }),
    ind: s ? industry(s, { sector: i.sector, subIndustry: i.subIndustry, sic: i.sic }) : undefined,
    gs: sustainableGrowth(s) ?? undefined,
    basis: t?.basis ?? 'fy', end: t?.end ?? null, filed: s?.src.ni?.filed ?? s?.src.rev?.filed ?? null,
    flags: [...flags].sort(),
  }
}

/** A new close: only price, day, cap, pe, ps and debtCap change. Cap scales with the price when the old one is known;
 * otherwise `shares` (Series.shares.val) is needed. EPS and revenue come from the stored metrics. Debt is m.debt, else
 * `debt` (Series.bal.debt, for metrics stored before m.debt existed), else worked back from the old debtCap × cap. */
export function repriceMetrics(m: LtMetrics, price: number, day: string, shares?: number | null, debtIn?: Num): LtMetrics {
  if (!ok(price) || price <= 0) return m
  const usd = m.cur === 'USD' && !m.flags.includes('foreign_filer')
  const cap = !usd ? null
    : ok(m.cap) && ok(m.price) && m.price > 0 ? m.cap * (price / m.price)
      : ok(shares) && shares > 0 ? price * shares : null
  const flags = new Set(m.flags)
  flags.delete('pe_inconsistent')
  const v = valuation(price, cap, m.eps, m.ni, m.rev, usd)
  if (v.inconsistent) flags.add('pe_inconsistent')
  const debt = ok(m.debt) ? m.debt : ok(debtIn) ? debtIn : ok(m.debtCap) && ok(m.cap) ? m.debtCap * m.cap : null
  return { ...m, price, day, cap, pe: v.pe, ps: v.ps, debtCap: divPos(debt, cap), flags: [...flags].sort() }
}
