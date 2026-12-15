// Supabase Edge Function: long-term (lt spec §1, §2.4). Collects the long-term planner's market data from fixed URLs
// (sources.ts) and runs the weekly digest. Modes, callers and responses are in spec §2.4:
//   universe (cron Sun, user) · facts (cron */2) · build (user) · refresh (user) · price_plan, prices (IBKR worker)
//   digest (cron Sat; also runs the owner's weekly saved scans) · setup_check (user) · filings (cron, new SEC filings of the
//   long-term holdings; filings.ts) · scan_run (user: one of their own saved scans; scans.ts)
// Auth: x-cron-secret = LT_CRON_SECRET, x-ingest-secret = INGEST_SECRET (both ≥ 24 chars, constant-time compare), or a
// signed-in user's JWT. Every mode writes its lt_jobs row; errors are {error, key?} and never carry a secret.
// I/O only: the logic is in jobs.ts and the app's synced modules (_shared/scan). Outbound calls: PostgREST with the
// service role, the fixed SEC/Wikipedia URLs (User-Agent from SEC_USER_AGENT; nothing is fetched without it) and the
// fixed Telegram endpoint. It never trades. Every output is a rule check from the course lessons, not a recommendation.
// Secrets: SEC_USER_AGENT, LT_CRON_SECRET, INGEST_SECRET, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, optional LT_OWNER_USER_ID
// and APP_URL. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Needs the migrations 20261202000000_long_term.sql (tables, lt_claim_due) and, for the schedules, 20261203010000_long_term_cron.sql.
import { activeCriteria, type LtCriteria } from '../_shared/scan/ltCriteria.ts'
import { conceptTags, factsFromConcepts, FACTS_MAX_CHARS, toSeries } from '../_shared/scan/ltFacts.ts'
import { computeMetrics, repriceMetrics } from '../_shared/scan/ltMetrics.ts'
import { matchHoldings, newestNport, parseNport } from '../_shared/scan/ltNport.ts'
import { MARKET_DROP_WINDOW_DAYS, type LtCompanyRow, type LtMetrics, type PricesRow } from '../_shared/scan/ltTypes.ts'
import { mapCiks, parseConstituents, parseSecTickers, sicToSector, type SecTicker, type SpIndex } from '../_shared/scan/ltWiki.ts'
import { etDay, sessionInfo } from '../_shared/scan/marketClock.ts'
import { companyKey } from '../_shared/scan/shareClass.ts'
import { sendTelegram } from '../_shared/telegram.ts'
import {
  backoff, CORE_ETFS, daysBefore, digestRun, dropIndexOf, heldFromTrades, historyWindow, latestInputs, MAX_BODY, mergeUniverse, MODE_CALLERS, NO_CONTRACT_SKIP_DAYS,
  ownerFrom, parseDigestLast, parseRequest, passNearOf, planPrices, prefSymbols, pricesPlan, PARSE_BUDGET_MS, PRICE_KEEP_DAYS_REST, PRICE_KEEP_YEARS,
  QQQ_TOP, REFRESH_COOLDOWN_MS, secretCaller, secretUsable, SIC_LOOKUPS_PER_RUN, validMetrics, WALL_BUDGET_MS,
  type Caller, type CompanyCore, type Extra, type FactsOutcome, type HeldName, type IndexMembers, type LtRequest, type TradeLot,
} from './jobs.ts'
import { cik10, conceptUrl, factsUrl, makeFetcher, nportUrl, qqqSubmissionsUrl, SEC_GAP_MS, SEC_TICKERS_URL, SourceError, submissionsUrl, WIKI_URLS, type Got } from './sources.ts'
import { inList, makeStore, q, StoreError, type Store } from './store.ts'
import { isUuid, ownScan, pruneRuns, runSavedScan, runWeeklyScans, SCAN_COOLDOWN_MS, ScanError, type ScanData } from './scans.ts'
import { filingsMessage, FILINGS_SEC_GAP_MS, MAX_COMPANIES, secLimited, newFilings, parseRecent, seenCutoff, seenRows, SUBMISSIONS_MAX_CHARS, type FoundFiling } from './filings.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const fail = (status: number, error: string, key?: string) => json(key ? { error, key } : { error }, status)
const env = (k: string) => Deno.env.get(k)

/** A request-scoped failure with its HTTP status and key. */
class HttpError extends Error {
  constructor(public status: number, message: string, public key?: string) { super(message) }
}

interface Ctx {
  store: Store
  get: (url: string, opts?: { maxChars?: number }) => Promise<Got>
  start: number
  today: string
  ua: string | undefined
}

const nowMs = () => Date.now()
/** Wall time one concept-file call takes (SEC_GAP_MS plus about 300 ms for the request), for the too_large start check (A). */
const TOO_LARGE_MS_PER_TAG = SEC_GAP_MS + 300
const isoNow = () => new Date(nowMs()).toISOString()

/** The signed-in user's id from their JWT (Supabase Auth checks it); null when there is no valid session. */
async function signedInUser(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization')
  const url = env('SUPABASE_URL')
  const anon = env('SUPABASE_ANON_KEY')
  if (!auth || !url || !anon) return null
  const r = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } })
  if (!r.ok) return null
  const id = ((await r.json().catch(() => null)) as { id?: unknown } | null)?.id
  return isUuid(id) ? id : null
}

/** lt_jobs row of a run; a failed write never hides the run's own answer. */
async function writeJob(store: Store, job: string, ok: boolean, detail: Record<string, unknown>): Promise<void> {
  await store.upsert('lt_jobs', [{ job, ran_at: isoNow(), ok, detail }], 'job').catch(() => {})
}

const parseJson = (g: Got, what: string): unknown => {
  try { return JSON.parse(g.text) } catch { throw new HttpError(502, `${what} is not valid JSON`, 'bad_source') }
}

async function tickers(c: Ctx): Promise<SecTicker[]> {
  const g = await c.get(SEC_TICKERS_URL)
  if (g.status !== 200) throw new HttpError(502, `SEC ticker file: HTTP ${g.status}`, 'sec_http')
  return parseSecTickers(parseJson(g, 'SEC ticker file'))
}

/** SIC code and its sector (A) from the company's submissions file; null on any failure. */
async function sicOf(c: Ctx, cik: string): Promise<{ sic: number; sector: string | null } | null> {
  try {
    const g = await c.get(submissionsUrl(cik))
    if (g.status !== 200) return null
    const sic = Number((JSON.parse(g.text) as { sic?: unknown }).sic)
    return Number.isInteger(sic) && sic > 0 ? { sic, sector: sicToSector(sic) } : null
  } catch { return null }
}

// ------------------------------------------------------------------------------------------------ owner

async function owner(store: Store): Promise<{ userId: string; prefs: unknown } | null> {
  const id = env('LT_OWNER_USER_ID')
  const rows = await store.select<{ user_id: string; prefs: unknown }>(
    id && /^[0-9a-f-]{36}$/i.test(id.trim()) ? `account_settings?select=user_id,prefs&user_id=eq.${q(id.trim())}` : 'account_settings?select=user_id,prefs&limit=2')
  const o = ownerFrom(id, rows)
  return o.ok ? { userId: o.userId, prefs: rows.find(r => r.user_id === o.userId)?.prefs ?? {} } : null
}

const heldOf = async (store: Store, userId: string): Promise<HeldName[]> => heldFromTrades(await store.select<TradeLot>(
  `trades?select=symbol,entry_price,quantity&user_id=eq.${q(userId)}&status=eq.OPEN&direction=eq.LONG&investment_horizon=eq.LONG_TERM&limit=1000`))

/** The owner's active rule set (lt_criteria, newest versions first). */
async function ownerCriteria(store: Store, userId: string): Promise<LtCriteria> {
  const rows = await store.select<{ version: number; config: unknown }>(`lt_criteria?select=version,config&user_id=eq.${q(userId)}&order=version.desc&limit=50`)
  return activeCriteria(rows).criteria
}

const digestLast = async (store: Store) =>
  parseDigestLast((await store.select<{ data: unknown }>('lt_reference?select=data&key=eq.digest_last'))[0]?.data)

// ------------------------------------------------------------------------------------------------ universe (§3.2)

async function runUniverse(c: Ctx) {
  const { store } = c
  const members: IndexMembers[] = []
  const reasons: Record<string, string> = {}
  for (const index of Object.keys(WIKI_URLS) as SpIndex[]) {
    let parsed: ReturnType<typeof parseConstituents> | null = null
    try {
      const g = await c.get(WIKI_URLS[index])
      parsed = g.status === 200 ? parseConstituents(g.text, index) : null
      if (!parsed) reasons[index] = `HTTP ${g.status}`
    } catch (e) {
      if (e instanceof SourceError && e.status === 500) throw e
      reasons[index] = (e as Error).message
    }
    if (parsed && !parsed.ok) reasons[index] = parsed.reason ?? 'sanity check failed'
    members.push({ index, ok: !!parsed?.ok, rows: parsed?.ok ? parsed.rows : [] })
  }
  const secList = await tickers(c)
  let unmapped: string[] = []
  for (const m of members) {
    if (!m.ok) continue
    const r = mapCiks(m.rows, secList)
    m.rows = r.rows
    unmapped = unmapped.concat(r.unmapped)
  }

  // QQQ: the newest N-PORT, matched to SEC companies (spec §3.2); a failure keeps the stored reference.
  let qqq: { asOf: string | null; accession: string | null; matched: number; unmatched: number; top: string[]; error?: string } =
    { asOf: null, accession: null, matched: 0, unmatched: 0, top: [] }
  try {
    const sub = await c.get(qqqSubmissionsUrl())
    if (sub.status !== 200) throw new Error(`QQQ submissions: HTTP ${sub.status}`)
    const newest = newestNport(parseJson(sub, 'QQQ submissions'))
    if (!newest) throw new Error('no NPORT-P filing listed')
    const doc = await c.get(nportUrl(newest.accn))
    if (doc.status !== 200) throw new Error(`N-PORT document: HTTP ${doc.status}`)
    const parsed = parseNport(doc.text)
    const match = matchHoldings(parsed.holdings, secList)
    qqq = { asOf: parsed.asOf ?? newest.reportDate ?? null, accession: newest.accn, matched: match.matched.length, unmatched: match.unmatched.length, top: match.matched.slice(0, QQQ_TOP).map(m => m.s) }
    await store.upsert('lt_reference', [{
      key: 'qqq_nport', as_of: qqq.asOf,
      data: { accession: newest.accn, filed: newest.filed, asOf: qqq.asOf, holdings: match.matched.slice(0, 60).map(m => ({ s: m.s, cik: m.cik, balance: m.balance, valUSD: m.valUSD, pctVal: m.pctVal })), unmatched: match.unmatched.slice(0, 60) },
    }], 'key')
  } catch (e) {
    if (e instanceof SourceError && e.status === 500) throw e
    qqq.error = (e as Error).message.slice(0, 200)
    const prev = (await store.select<{ as_of: string | null; data: { accession?: string; holdings?: { s: string }[] } }>('lt_reference?select=as_of,data&key=eq.qqq_nport'))[0]
    if (prev) qqq = { ...qqq, asOf: prev.as_of, accession: prev.data.accession ?? null, top: (prev.data.holdings ?? []).slice(0, QQQ_TOP).map(h => h.s) }
  }

  const ciks = new Map<string, SecTicker>()
  for (const t of secList) if (!ciks.has(t.s)) ciks.set(t.s, t)
  const extra = (s: string, index: Extra['index']): Extra => ({ s, cik: ciks.get(s)?.cik ?? ciks.get(companyKey(s))?.cik ?? null, name: ciks.get(s)?.name ?? null, index })
  const extras: Extra[] = qqq.top.map(s => extra(s, 'qqq'))
  const o = await owner(store)
  if (o) {
    const p = prefSymbols(o.prefs)
    extras.push(...(await heldOf(store, o.userId)).map(h => extra(h.s, 'held')), ...p.top10.map(s => extra(s, 'top10')), ...p.extras.map(s => extra(s, 'extra')))
  }

  const prev = await store.selectAll<CompanyCore>('lt_companies?select=symbol,cik,name,sector,sub_industry,sector_src,sic,indexes,in_universe,removed_at,priority&order=symbol', 5)
  const merged = mergeUniverse(prev, members, extras, passNearOf(await digestLast(store)), nowMs())
  // Non-members without a GICS sector: SIC → sector (A), a few per run.
  let lookups = 0
  for (const r of merged.upserts) {
    if (lookups >= SIC_LOOKUPS_PER_RUN || nowMs() - c.start > WALL_BUDGET_MS / 2) break
    if (!r.in_universe || r.sector || !cik10(r.cik)) continue
    lookups++
    const s = await sicOf(c, cik10(r.cik)!)
    if (s) Object.assign(r, { sic: s.sic, sector: s.sector, sector_src: s.sector ? 'sic' : null })
  }
  await store.upsert('lt_companies', merged.upserts.map(r => ({ ...r, cik: cik10(r.cik)?.replace(/^0+/, '') ?? null })), 'symbol')
  for (let i = 0; i < merged.purge.length; i += 100) await store.del(`lt_companies?symbol=in.${inList(merged.purge.slice(i, i + 100))}`)

  // Price retention (spec §2.1): priority 0 and the core ETFs 10 years, the rest 40 days. Errors are ignored.
  // The add-on-drop index of the owner's rule set is kept as long as the core ETFs.
  const ownerRules = o ? await ownerCriteria(store, o.userId).catch(() => null) : null
  const dropIndex = ownerRules ? dropIndexOf(ownerRules) : []
  const keep = [...new Set([...CORE_ETFS, ...dropIndex, ...merged.upserts.filter(r => r.in_universe && r.priority === 0).map(r => r.symbol)])]
  await store.del(`lt_prices?day=lt.${daysBefore(c.today, PRICE_KEEP_DAYS_REST)}&symbol=not.in.${inList(keep)}`).catch(() => {})
  await store.del(`lt_prices?day=lt.${daysBefore(c.today, Math.round(PRICE_KEEP_YEARS * 365.25))}`).catch(() => {})

  const ok = members.every(m => m.ok)
  const res = {
    ok, asOf: c.today, counts: merged.counts, added: merged.added.length, removed: merged.removed.length, unmapped,
    qqq: { asOf: qqq.asOf, accession: qqq.accession, matched: qqq.matched, unmatched: qqq.unmatched },
  }
  await writeJob(store, 'universe', ok, { ...res, unmapped: unmapped.slice(0, 50), kept: merged.kept, reasons, sicLookups: lookups, qqqError: qqq.error ?? null, addedList: merged.added.slice(0, 50), removedList: merged.removed.slice(0, 50) })
  return res
}

// ------------------------------------------------------------------------------------------------ facts (§3.3, §3.4)

type FactsCompany = Pick<LtCompanyRow, 'symbol' | 'cik' | 'name' | 'sector' | 'sub_industry' | 'sector_src' | 'sic' | 'price' | 'price_day' | 'facts_status' | 'facts_attempts'>
interface FactsDone { s: string; status: FactsOutcome; ms: number; bytes: number }
const FACTS_COLS = 'symbol,cik,name,sector,sub_industry,sector_src,sic,price,price_day,facts_status,facts_attempts'

/** One company: companyfacts (or, too large, the concept files of ltFacts.TAGS) → Series → metrics, both stored. */
async function factsOne(c: Ctx, co: FactsCompany, budget: { parseMs: number; limited: boolean }): Promise<FactsDone & { metrics: LtMetrics | null }> {
  const t0 = nowMs()
  const done = (status: FactsOutcome, bytes = 0, metrics: LtMetrics | null = null) => ({ s: co.symbol, status, ms: nowMs() - t0, bytes, metrics })
  const cik = cik10(co.cik)
  if (!cik) return done('missing')
  const parse = (text: string) => {
    const p0 = performance.now()
    try { return JSON.parse(text) as unknown } finally { budget.parseMs += performance.now() - p0 }
  }
  const httpFail = (g: Got) => {
    if (g.status === 429 || g.status === 403) budget.limited = true
    return done('failed')
  }
  let raw: unknown = null
  let large = co.facts_status === 'too_large'
  let bytes = 0
  if (!large) {
    const g = await c.get(factsUrl(cik), { maxChars: FACTS_MAX_CHARS })
    if (g.status === 404) return done('missing')
    if (g.status !== 200) return httpFail(g)
    bytes = g.chars
    if (g.tooLarge) large = true
    else raw = parse(g.text)
  }
  if (large) {
    const bodies: unknown[] = []
    for (const t of conceptTags()) {
      // The run's budget, not the source, stops here: released without a failure count.
      if (nowMs() - c.start > WALL_BUDGET_MS) return done('deferred', bytes)
      const g = await c.get(conceptUrl(cik, t.taxonomy, t.tag), { maxChars: FACTS_MAX_CHARS })
      if (g.status === 404) continue
      if (g.status !== 200) return httpFail(g)
      bytes += g.chars
      bodies.push(parse(g.text))
    }
    raw = factsFromConcepts(cik, bodies)
  }
  const series = toSeries(raw, c.today)
  if (!series) return done('missing', bytes)
  const m = computeMetrics({
    s: co.symbol, name: co.name ?? co.symbol, series, price: co.price == null ? null : Number(co.price), day: co.price_day,
    sector: co.sector, sectorSrc: co.sector_src === 'sic' ? 'sic' : 'gics', sic: co.sic, subIndustry: co.sub_industry,
  })
  const at = isoNow()
  await c.store.upsert('lt_facts', [{ symbol: co.symbol, cik: series.cik, series, fetched_at: at }], 'symbol')
  await c.store.upsert('lt_metrics', [{ symbol: co.symbol, sector: m.sector, m, updated_at: at }], 'symbol')
  return done(large ? 'too_large' : 'ok', bytes, m)
}

async function settleFacts(c: Ctx, co: FactsCompany, outcome: FactsOutcome) {
  if (outcome === 'deferred') {
    await c.store.patch(`lt_companies?symbol=eq.${q(co.symbol)}`, { claimed_at: null })
    return
  }
  await c.store.patch(`lt_companies?symbol=eq.${q(co.symbol)}`, backoff({ facts_status: co.facts_status, facts_attempts: co.facts_attempts }, outcome, nowMs()))
}

async function runFacts(c: Ctx, job: 'facts' | 'build', max: number) {
  if (!c.ua) throw new HttpError(500, 'SEC_USER_AGENT is not set', 'sec_user_agent_missing')
  const claimed = await c.store.rpc<FactsCompany[]>('lt_claim_due', { p_limit: max })
  const budget = { parseMs: 0, limited: false }
  const done: FactsDone[] = []
  for (let i = 0; i < claimed.length; i++) {
    const co = claimed[i]
    // A too_large company needs one SEC call per concept tag: start it only when the run has the time left for them.
    const needMs = co.facts_status === 'too_large' ? conceptTags().length * TOO_LARGE_MS_PER_TAG : 0
    if (nowMs() - c.start + needMs > WALL_BUDGET_MS || budget.parseMs > PARSE_BUDGET_MS || budget.limited) {
      // Release the rest now instead of letting their claims expire after 10 minutes.
      await c.store.patch(`lt_companies?symbol=in.${inList(claimed.slice(i).map(x => x.symbol))}`, { claimed_at: null }).catch(() => {})
      break
    }
    let r: FactsDone
    try {
      r = await factsOne(c, co, budget)
    } catch (e) {
      if (e instanceof SourceError && e.status === 500) throw e
      r = { s: co.symbol, status: 'failed', ms: 0, bytes: 0 }
    }
    await settleFacts(c, co, r.status)
    done.push({ s: r.s, status: r.status, ms: r.ms, bytes: r.bytes })
  }
  const due = await c.store.count(`lt_companies?in_universe=is.true&cik=not.is.null&facts_next_at=lte.${q(isoNow())}`)
  const res = { ok: true, done, due, parseMs: Math.round(budget.parseMs), wallMs: nowMs() - c.start }
  const wrote = done.filter(d => d.status === 'ok' || d.status === 'too_large').length
  if (wrote > 0) await writeJob(c.store, 'metrics', true, { by: job, wrote })
  await writeJob(c.store, job, !budget.limited, { done: done.length, wrote, due, parseMs: res.parseMs, wallMs: res.wallMs, limited: budget.limited })
  return res
}

async function runRefresh(c: Ctx, symbol: string) {
  if (!c.ua) throw new HttpError(500, 'SEC_USER_AGENT is not set', 'sec_user_agent_missing')
  const last = (await c.store.select<{ ran_at: string }>('lt_jobs?select=ran_at&job=eq.refresh'))[0]
  if (last && nowMs() - Date.parse(last.ran_at) < REFRESH_COOLDOWN_MS) throw new HttpError(429, 'Try again in a few seconds', 'refresh_cooldown')
  await writeJob(c.store, 'refresh', true, { symbol, started: true })
  let co = (await c.store.select<FactsCompany>(`lt_companies?select=${FACTS_COLS}&symbol=eq.${q(symbol)}`))[0]
  if (!co) {
    // A "Check" of a name outside the universe (spec §3.2): it enters as an extra.
    const t = (await tickers(c)).find(x => x.s === symbol || x.s === companyKey(symbol))
    if (!t) throw new HttpError(400, 'No SEC company for this symbol', 'unknown_symbol')
    const s = await sicOf(c, t.cik)
    await c.store.upsert('lt_companies', [{
      symbol, cik: t.cik.replace(/^0+/, ''), name: t.name, sector: s?.sector ?? null, sub_industry: null, sector_src: s?.sector ? 'sic' : null, sic: s?.sic ?? null,
      indexes: ['extra'], in_universe: true, removed_at: null, priority: 0,
    }], 'symbol')
    co = (await c.store.select<FactsCompany>(`lt_companies?select=${FACTS_COLS}&symbol=eq.${q(symbol)}`))[0]
    if (!co) throw new HttpError(502, 'Company row was not stored', 'db')
  }
  const budget = { parseMs: 0, limited: false }
  const r = await factsOne(c, co, budget)
  await settleFacts(c, co, r.status)
  const metrics = r.metrics ?? (await c.store.select<{ m: LtMetrics }>(`lt_metrics?select=m&symbol=eq.${q(symbol)}`))[0]?.m ?? null
  if (r.metrics) await writeJob(c.store, 'metrics', true, { by: 'refresh', wrote: 1 })
  await writeJob(c.store, 'refresh', r.status !== 'failed', { symbol, status: r.status, ms: r.ms, bytes: r.bytes })
  return { ok: true, symbol, status: r.status, metrics }
}

// ------------------------------------------------------------------------------------------------ prices (§3.13)

async function runPricePlan(c: Ctx, budget: number) {
  const s = sessionInfo(c.today)
  const session = { open: s.open, early: s.early, closeEt: s.closeEt, closeIsrael: s.closeIsrael }
  if (!s.open) {
    await writeJob(c.store, 'price_plan', true, { day: c.today, open: false, planned: 0 })
    return { day: c.today, session, due: 0, symbols: [] }
  }
  const companies = await c.store.selectAll<{ symbol: string; priority: 0 | 1 | 2; price_day: string | null; price_err_until: string | null; in_universe: boolean }>(
    'lt_companies?select=symbol,priority,price_day,price_err_until,in_universe&in_universe=is.true&order=symbol', 5)
  const o = await owner(c.store)
  const held = o ? (await heldOf(c.store, o.userId)).map(h => h.s) : []
  // The add-on-drop index of the owner's rule set when it is not a core ETF (VOO, DIA…): priced every session.
  const extra0 = o ? dropIndexOf(await ownerCriteria(c.store, o.userId)) : []
  const pricedToday = new Set((await c.store.selectAll<{ symbol: string }>(`lt_prices?select=symbol&day=eq.${c.today}&order=symbol`, 5)).map(r => r.symbol))
  const tier0 = [...new Set([...CORE_ETFS, ...extra0, ...held, ...companies.filter(x => x.priority === 0).map(x => x.symbol)])]
  const [from, to] = historyWindow(c.today)
  const withHistory = new Set<string>()
  for (let i = 0; i < tier0.length; i += 100) {
    const rows = await c.store.selectAll<{ symbol: string }>(`lt_prices?select=symbol&symbol=in.${inList(tier0.slice(i, i + 100))}&day=gte.${from}&day=lte.${to}&order=symbol`, 5)
    for (const r of rows) withHistory.add(r.symbol)
  }
  const plan = planPrices({ day: c.today, open: true, now: nowMs(), budget, companies, held, passNear: passNearOf(await digestLast(c.store)), pricedToday, withHistory, extra0 })
  await writeJob(c.store, 'price_plan', true, { day: c.today, open: true, due: plan.due, planned: plan.symbols.length, budget })
  return { day: c.today, session, due: plan.due, symbols: plan.symbols }
}

async function runPrices(c: Ctx, rows: PricesRow[]) {
  const p = pricesPlan(rows)
  await c.store.upsert('lt_prices', p.closes, 'symbol,day')
  const symbols = rows.map(r => r.s)
  const companies = await c.store.select<{ symbol: string; price_day: string | null }>(`lt_companies?select=symbol,price_day&symbol=in.${inList(symbols)}`)
  const known = new Map(companies.map(x => [x.symbol, x.price_day]))
  const fresh = Object.entries(p.latest).filter(([s, b]) => known.has(s) && (!known.get(s) || b.day >= known.get(s)!))
  await Promise.all(fresh.map(([s, b]) => c.store.patch(`lt_companies?symbol=eq.${q(s)}`, { price: b.close, price_day: b.day })))
  const until = new Date(nowMs() + NO_CONTRACT_SKIP_DAYS * 86_400_000).toISOString()
  const skip = p.noContract.filter(s => known.has(s))
  if (skip.length) await c.store.patch(`lt_companies?symbol=in.${inList(skip)}`, { price_err_until: until })

  let repriced = 0
  if (fresh.length) {
    const ms = await c.store.select<{ symbol: string; m: LtMetrics }>(`lt_metrics?select=symbol,m&symbol=in.${inList(fresh.map(([s]) => s))}`)
    // Metrics built before any close have no cap; the shares (and, for rows stored before m.debt existed, the debt)
    // come from lt_facts so debt ÷ cap is rebuilt now, not at the next facts run.
    const needShares = ms.filter(r => r.m?.cap == null).map(r => r.symbol)
    const shares = new Map<string, number>()
    const debts = new Map<string, number>()
    if (needShares.length) {
      const fs = await c.store.select<{ symbol: string; shares: { val?: number } | null; debt: unknown }>(`lt_facts?select=symbol,shares:series->shares,debt:series->bal->debt&symbol=in.${inList(needShares)}`)
      for (const f of fs) {
        if (typeof f.shares?.val === 'number') shares.set(f.symbol, f.shares.val)
        if (typeof f.debt === 'number' && Number.isFinite(f.debt)) debts.set(f.symbol, f.debt)
      }
    }
    const at = isoNow()
    const out = validMetrics(ms).flatMap(m => {
      const b = p.latest[m.s]
      if (!b || (m.day && b.day < m.day)) return []
      return [{ symbol: m.s, sector: m.sector, m: repriceMetrics(m, b.close, b.day, shares.get(m.s) ?? null, debts.get(m.s) ?? null), updated_at: at }]
    })
    await c.store.upsert('lt_metrics', out, 'symbol')
    repriced = out.length
  }
  if (repriced > 0) await writeJob(c.store, 'metrics', true, { by: 'prices', repriced })
  await writeJob(c.store, 'prices', true, { symbols: rows.length, closes: p.closes.length, repriced, noContract: p.noContract, errors: p.errors.slice(0, 25) })
  return { ok: true, symbols: rows.length, closes: p.closes.length, repriced }
}

// ------------------------------------------------------------------------------------------------ digest (§3.14)

async function runDigest(c: Ctx, dryRun: boolean) {
  const o = await owner(c.store)
  if (!o) throw new HttpError(500, 'Set LT_OWNER_USER_ID: more than one account (or none) exists', 'owner_ambiguous')
  const criteriaRows = await c.store.select<{ version: number; config: unknown }>(`lt_criteria?select=version,config&user_id=eq.${q(o.userId)}&order=version.desc&limit=50`)
  const inputs = latestInputs(await c.store.selectAll<{ symbol: string; data: unknown }>(`lt_inputs?select=symbol,data&user_id=eq.${q(o.userId)}&order=created_at.desc`, 5))
  const metrics = validMetrics(await c.store.selectAll<{ m: unknown }>('lt_metrics?select=m&order=symbol', 5))
  const [held, last, universe, facts, priceRow, jobs] = await Promise.all([
    heldOf(c.store, o.userId), digestLast(c.store), c.store.count('lt_companies?in_universe=is.true'), c.store.count('lt_facts'),
    c.store.select<{ day: string }>('lt_prices?select=day&order=day.desc&limit=1'),
    c.store.select<{ job: string; ran_at: string }>('lt_jobs?select=job,ran_at&job=eq.metrics'),
  ])
  // Closes of the add-on-drop index the active rule set names (default QQQ).
  const index = activeCriteria(criteriaRows).criteria.review.addOnDrop.index
  // The same window as the app's Review card (MARKET_DROP_WINDOW_DAYS); digestDrop applies it too.
  const closes = await c.store.selectAll<{ day: string; close: number | string }>(`lt_prices?select=day,close&symbol=eq.${q(index)}&day=gte.${daysBefore(c.today, MARKET_DROP_WINDOW_DAYS)}&order=day`, 5)
  const appUrl = (env('APP_URL') ?? 'https://yt-esuv.vercel.app').replace(/\/$/, '')
  const run = digestRun({
    today: c.today, now: nowMs(), metrics, criteriaRows, inputs, held, last, counts: { universe, facts },
    priceDay: priceRow[0]?.day ?? null, metricsRanAt: jobs[0]?.ran_at ?? null,
    indexCloses: Object.fromEntries(closes.map(r => [r.day, Number(r.close)])), link: `${appUrl}/long-term`,
  })
  if (!dryRun) {
    try {
      await sendTelegram(run.text, { token: env('TELEGRAM_BOT_TOKEN'), chatId: env('TELEGRAM_CHAT_ID') }, { deadline: c.start + WALL_BUDGET_MS })
    } catch (e) {
      throw new HttpError(502, (e as Error).message, 'telegram')
    }
    await c.store.upsert('lt_reference', [{ key: 'digest_last', as_of: c.today, data: run.store }], 'key')
  }
  // The owner's weekly saved scans, on the same stored rows; a failure here never fails the digest.
  const scanData: ScanData = { today: c.today, metrics, criteriaRows, inputs }
  const send = (text: string) => sendTelegram(text, { token: env('TELEGRAM_BOT_TOKEN'), chatId: env('TELEGRAM_CHAT_ID') }, { deadline: c.start + WALL_BUDGET_MS }).then(() => undefined)
  const scans = await runWeeklyScans(c.store, o.userId, scanData, send, { nowMs: nowMs(), dryRun })
    .catch(e => ({ scans: 0, ran: 0, failed: 1, sent: 0, truncated: 0, errors: [String((e as Error)?.message ?? e).slice(0, 120)] }))
  await writeJob(c.store, 'digest', true, { sent: !dryRun, chars: run.text.length, rows: run.rows.length, passes: run.store.passes.length, held: held.length, scans })
  return { ok: true, sent: !dryRun, chars: run.text.length, scans: { ran: scans.ran, failed: scans.failed, sent: scans.sent }, ...(dryRun ? { text: run.text } : {}) }
}

// ------------------------------------------------------------------------------------------------ scan_run (saved scans)

/** A signed-in user's own saved scan, run now on the stored rows and stored as a 'manual' run. */
async function runScanNow(c: Ctx, userId: string, scanId: string) {
  const scan = await ownScan(c.store, scanId, userId)
  if (!scan) throw new HttpError(404, 'No such saved scan', 'not_found')
  const [criteriaRows, inputRows, metricRows] = await Promise.all([
    c.store.select<{ version: number; config: unknown }>(`lt_criteria?select=version,config&user_id=eq.${q(userId)}&order=version.desc&limit=50`),
    c.store.selectAll<{ symbol: string; data: unknown }>(`lt_inputs?select=symbol,data&user_id=eq.${q(userId)}&order=created_at.desc`, 5),
    c.store.selectAll<{ m: unknown }>('lt_metrics?select=m&order=symbol', 5),
  ])
  const data: ScanData = { today: c.today, metrics: validMetrics(metricRows), criteriaRows, inputs: latestInputs(inputRows) }
  const r = await runSavedScan(c.store, scan, 'manual', data, { nowMs: nowMs(), cooldownMs: SCAN_COOLDOWN_MS })
  await pruneRuns(c.store, scan.id)
  await writeJob(c.store, 'scan_run', true, { runId: r.runId, rows: r.record.results.length, truncated: r.record.truncated })
  return {
    ok: true, runId: r.runId, criteriaV: r.criteriaV, rows: r.record.results.length, truncated: r.record.truncated,
    missing: r.record.missing, rulesChanged: r.record.rulesChanged, changed: r.record.changes.length,
  }
}

// ------------------------------------------------------------------------------------------------ filings (SEC)

/** New 10-K / 10-Q / 8-K / 20-F / 6-K filings of the owner's long-term holdings (filings.ts). Each accession is sent
 * once: lt_filings_seen is written before the send and the new rows are removed again when the send fails. A company
 * whose submissions cannot be read is skipped this run (retried next run). */
async function runFilings(c: Ctx, dryRun: boolean) {
  const o = await owner(c.store)
  if (!o) throw new HttpError(500, 'Set LT_OWNER_USER_ID: more than one account (or none) exists', 'owner_ambiguous')
  const held = (await heldOf(c.store, o.userId)).map(h => h.s).sort().slice(0, MAX_COMPANIES)
  const companies = held.length
    ? await c.store.select<{ symbol: string; cik: string | null }>(`lt_companies?select=symbol,cik&symbol=in.${inList(held)}`)
    : []
  const found: FoundFiling[] = []
  let failed = 0
  let limited = false
  for (const co of companies) {
    const cik = cik10(co.cik)
    if (!cik || nowMs() - c.start > WALL_BUDGET_MS / 2) continue
    try {
      const got = await c.get(submissionsUrl(cik), { maxChars: SUBMISSIONS_MAX_CHARS })
      // 429/403: SEC asks us to slow down; no more requests this run (the next run retries every company)
      if (secLimited(got.status)) { failed++; limited = true; break }
      if (got.status !== 200 || !got.text) { failed++; continue }
      const all = parseRecent(JSON.parse(got.text))
      const seen = new Set((await c.store.select<{ accession: string }>(`lt_filings_seen?select=accession&cik=eq.${cik}&limit=1000`)).map(r => r.accession))
      found.push(...newFilings(all, seen, c.today).map(f => ({ ...f, symbol: co.symbol, cik })))
    } catch {
      failed++
    }
  }
  let sent = 0
  if (!dryRun && found.length) {
    const fresh = new Set((await c.store.insertNew<{ accession: string }>('lt_filings_seen', seenRows(found), 'accession')).map(r => r.accession))
    const toSend = found.filter(f => fresh.has(f.accession))
    for (const text of filingsMessage(toSend)) {
      try {
        await sendTelegram(text, { token: env('TELEGRAM_BOT_TOKEN'), chatId: env('TELEGRAM_CHAT_ID') }, { deadline: c.start + WALL_BUDGET_MS })
        sent++
      } catch (e) {
        if (fresh.size) await c.store.del(`lt_filings_seen?accession=in.${inList([...fresh])}`).catch(() => undefined)
        throw new HttpError(502, (e as Error).message, 'telegram')
      }
    }
    await c.store.del(`lt_filings_seen?filed=lt.${seenCutoff(c.today)}`).catch(() => undefined)
  }
  await writeJob(c.store, 'filings', failed === 0, { held: held.length, checked: companies.length, found: found.length, sent, failed, limited })
  return { ok: true, held: held.length, checked: companies.length, found: found.length, sent, failed, limited, ...(dryRun ? { filings: found } : {}) }
}

// ------------------------------------------------------------------------------------------------ setup check

async function runSetupCheck(c: Ctx) {
  const probe = async (url: string) => {
    if (!c.ua) return { ok: false, ms: 0 }
    const t0 = nowMs()
    try { return { ok: (await c.get(url)).status === 200, ms: nowMs() - t0 } } catch { return { ok: false, ms: nowMs() - t0 } }
  }
  const res = {
    secrets: {
      SEC_USER_AGENT: !!c.ua, LT_CRON_SECRET: secretUsable(env('LT_CRON_SECRET')), INGEST_SECRET: secretUsable(env('INGEST_SECRET')),
      TELEGRAM: !!(env('TELEGRAM_BOT_TOKEN') && env('TELEGRAM_CHAT_ID')),
    },
    sec: await probe(qqqSubmissionsUrl()),
    wiki: await probe(WIKI_URLS.sp500),
  }
  await writeJob(c.store, 'setup_check', res.sec.ok && res.wiki.ok, res)
  return res
}

// ------------------------------------------------------------------------------------------------ handler

async function run(c: Ctx, req: LtRequest, userId: string | null): Promise<unknown> {
  switch (req.mode) {
    case 'universe': return await runUniverse(c)
    case 'facts': case 'build': return await runFacts(c, req.mode, req.max)
    case 'refresh': return await runRefresh(c, req.symbol)
    case 'price_plan': return await runPricePlan(c, req.budget)
    case 'prices': return await runPrices(c, req.rows)
    case 'digest': return await runDigest(c, req.dryRun)
    case 'setup_check': return await runSetupCheck(c)
    case 'filings': return await runFilings(c, req.dryRun)
    case 'scan_run':
      if (!userId) throw new HttpError(401, 'Unauthorized', 'unauthorized')
      return await runScanNow(c, userId, req.scanId)
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return fail(405, 'Use POST')
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return fail(400, 'Body too large', 'body_too_large')
  const text = await req.text().catch(() => '')
  if (text.length > MAX_BODY) return fail(400, 'Body too large', 'body_too_large')
  let body: unknown = null
  try { body = JSON.parse(text) } catch { /* invalid JSON */ }
  const parsed = parseRequest(body)
  if (!parsed.ok) return fail(400, parsed.error, parsed.key)
  const mode = parsed.req.mode

  const bySecret = secretCaller(
    { cron: req.headers.get('x-cron-secret'), ingest: req.headers.get('x-ingest-secret') },
    { cron: env('LT_CRON_SECRET'), ingest: env('INGEST_SECRET') },
  )
  if (bySecret && !bySecret.ok) return fail(bySecret.status, bySecret.error, bySecret.key)
  const userId = bySecret?.ok ? null : await signedInUser(req).catch(() => null)
  const caller: Caller | null = bySecret?.ok ? bySecret.caller : userId ? 'user' : null
  if (!caller || !MODE_CALLERS[mode].includes(caller)) return fail(401, 'Unauthorized', 'unauthorized')

  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) return fail(500, 'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set', 'supabase_env_missing')
  const store = makeStore(url, key)
  const start = nowMs()
  const ua = env('SEC_USER_AGENT')?.trim() || undefined
  // filings runs beside facts: its SEC calls are spaced wider (filings.ts FILINGS_SEC_GAP_MS)
  const c: Ctx = { store, get: makeFetcher({ userAgent: ua, ...(mode === 'filings' ? { secGapMs: FILINGS_SEC_GAP_MS } : {}) }), start, today: etDay(start), ua }
  try {
    return json(await run(c, parsed.req, userId))
  } catch (e) {
    const known = e instanceof HttpError || e instanceof SourceError || e instanceof ScanError
    const status = known ? e.status : 502
    const k = known ? e.key : e instanceof StoreError ? 'db' : 'failed'
    const message = String((e as Error)?.message ?? e).slice(0, 300)
    // A client error (an unknown symbol in "Why not?", a cooldown) is not a failed run: no failed job row.
    if (status >= 500) await writeJob(store, mode, false, { error: message, key: k ?? null })
    return fail(status, message, k)
  }
})
