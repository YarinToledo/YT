import {supabase} from '../lib/data'
import {validClose} from '../lib/researchClose'
import WorkspaceTabs from '../components/living/WorkspaceTabs'
import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { num2 } from '../lib/format'
import { useLang, useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import {
  applyCompany, assess, blankDraft, positive, safeUrl, withDefaults, wouldReplace, DECISION_LABEL, DECISIONS,
  type Assessment, type DecisionKind, type Draft, type Policy,
} from '../lib/research/engine'
import { loadCompany, parseBackup, researchApi, type Decision } from '../lib/research/api'
import { PRINCIPLES } from '../lib/research/principles'
import ResearchThesis from '../components/analyze/ResearchThesis'
import CompanySearch from '../components/analyze/CompanySearch'
import CompanyFacts, { useDay } from '../components/analyze/CompanyFacts'
import StockOutlook from '../components/analyze/StockOutlook'
import { useDebounced } from '../lib/debounce'
// The rule engine is heavy: load it only when a symbol is on the page.
const RulesVerdictLine = lazy(() => import('../components/research/RulesVerdictLine'))

type Tab = 'research' | 'decisions' | 'principles' | 'policy'
const TABS: { id: Tab; label: string }[] = [
  { id: 'research', label: 'Research' },
  { id: 'decisions', label: 'Decision log' },
  { id: 'principles', label: 'Principles' },
  { id: 'policy', label: 'Investment policy' },
]

const money2 = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })

export default function Research() {
  const t = useT()
  const { settings, notify } = useStore()
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(x => x.id === params.get('tab')) ? params.get('tab') : 'research') as Tab
  // /research?s=NVDA (from the stock analysis "Record a decision"): the search starts with that symbol; the draft is
  // only replaced after the user picks the company and confirms.
  const sParam = useMemo(() => { const v = (params.get('s') ?? '').trim().toUpperCase(); return /^[A-Z0-9.\-]{1,12}$/.test(v) ? v : null }, [params])
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(blankDraft())
  const [rules, setRules] = useState<Record<string, string>>({})
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [decisions, setDecisions] = useState<Decision[]>([])
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error' | null>(null)
  const firstSave = useRef(true)

  useEffect(() => {
    researchApi.load()
      .then(s => {
        setDraft(withDefaults(s.draft)); setRules(s.rules); setDecisions(s.decisions)
        setPolicy(s.policy)
        setLoaded(true)
      })
      .catch(e => setLoadError((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Draft and principle status save automatically to the signed-in account.
  useEffect(() => {
    if (!loaded) return
    if (firstSave.current) { firstSave.current = false; return }
    setSaveState('saving')
    const id = window.setTimeout(() => {
      researchApi.saveDraft(draft, rules).then(() => setSaveState('saved')).catch(() => setSaveState('error'))
    }, 800)
    return () => window.clearTimeout(id)
  }, [draft, rules, loaded])

  const tabsId = useId()
  const openTab = (id: Tab) => setParams(id === 'research' ? {} : { tab: id })
  // One source for the trading limits: risk per trade, reward:risk, open trades and the loss limits always come from
  // the account's Risk Management settings; the research policy keeps only its own fields (goal, horizon, max exposure).
  const effective = useMemo<Policy | null>(() => policy && {
    ...policy, risk: settings.risk_per_trade_pct, rr: settings.min_reward_risk, daily: settings.daily_loss_limit_pct,
    weekly: settings.weekly_loss_limit_pct, open: settings.max_open_positions,
  }, [policy, settings])

  if (loadError) return <div className="risk-note danger">{t('Research data did not load: {msg}', { msg: t(loadError) })}</div>
  if (!loaded || !policy || !effective) return <div className="subtle">{t('Loading…')}</div>

  return (
    <div className="stack">
      <Link className="r1entry" to="/research-agent">TTT Research 1.0 · מחקר אוטומטי</Link>
      <div className="research-top">
        <WorkspaceTabs id={tabsId} label={t('Research')} selected={tab} onSelect={openTab}
          tabs={TABS.map(({ id, label }) => ({
            id,
            label: t(label) + (id === 'decisions' && decisions.length > 0 ? ` · ${decisions.length}` : ''),
          }))} />
        <span className="subtle">
          {t('Policy')}: <b>{policy.status === 'active' ? t('active · version {v}', { v: policy.version }) : t('draft')}</b>
          {saveState === 'saving' && ` · ${t('Saving…')}`}
          {saveState === 'saved' && ` · ${t('Saved to your account')}`}
          {saveState === 'error' && <span className="negative"> · {t('Not saved. Check the connection.')}</span>}
        </span>
      </div>

      <div className="stack" role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${tab}`} tabIndex={0}>
        {tab === 'research' && (
          <ResearchTab draft={draft} setDraft={setDraft} policy={effective} initialQuery={sParam}
            onSaved={d => { setDecisions(list => [d, ...list]); notify(t('Decision saved to the log')); openTab('decisions') }} />
        )}
        {tab === 'decisions' && <DecisionsTab decisions={decisions} setDecisions={setDecisions} onNew={() => openTab('research')} />}
        {tab === 'principles' && <PrinciplesTab rules={rules} setRules={setRules} />}
        {tab === 'policy' && <PolicyTab policy={effective} onSaved={p => { setPolicy(p); notify(p.status === 'active' ? t('New policy version activated') : t('Policy draft saved')) }} />}
      </div>

      <BackupCard state={{ draft, rules, policy: effective, decisions }} onImported={(d, list) => { setDraft(d.draft); setRules(d.rules); setDecisions(list) }} />
    </div>
  )
}

// ======================================================================== research tab

function ResearchTab({ draft, setDraft, policy, onSaved, initialQuery }: { draft: Draft; setDraft: (d: Draft) => void; policy: Policy; onSaved: (d: Decision) => void; initialQuery: string | null }) {
  const t = useT()
  const [result, setResult] = useState<Assessment | null>(null)
  const [saving, setSaving] = useState(false)
  // The outlook, the thesis and the rules line call the server: they get the symbol only once typing stops.
  const symbol = useDebounced(draft.ticker.trim().toUpperCase())
  const [stored,setStored]=useState<ReturnType<typeof validClose>>(null)
  const he=useLang().lang==='he'
  useEffect(()=>{
    setStored(null)
    if(!supabase||draft.isDemo||!/^[A-Z0-9.-]{1,12}$/.test(symbol))return
    let active=true
    const db=supabase
    const read=async()=>{
      try{
        const {data}=await db.from('lt_prices').select('symbol,day,close').eq('symbol',symbol).order('day',{ascending:false}).limit(1).maybeSingle()
        if(active)setStored(validClose(symbol,data,Date.now()))
      }catch{if(active)setStored(null)}
    }
    void read()
    const timer=setInterval(read,300000)
    return ()=>{active=false;clearInterval(timer)}
  },[symbol,draft.isDemo])
  const close=stored?.symbol===draft.ticker.trim().toUpperCase()&&!draft.isDemo?stored:null
  const set = (k: keyof Draft, v: string) => {
    const next = { ...draft, [k]: v }
    // Editing the identity drops the loaded company data; editing price/date drops the provider quote.
    if ((k === 'ticker' || k === 'company') && draft.companyData) { next.companyData = null; next.quote = null }
    if ((k === 'price' || k === 'asOf') && draft.quote?.available) next.quote = null
    setDraft(next); setResult(null)
  }
  const field = (k: keyof Draft, label: string, props: Record<string, unknown> = {}, full = false) => (
    <div className={`field${full ? ' full' : ''}`}>
      <label htmlFor={`r-${k}`}>{t(label)}</label>
      <input id={`r-${k}`} value={String(draft[k] ?? '')} onChange={e => set(k, e.target.value)} {...props} />
    </div>
  )
  const area = (k: keyof Draft, label: string, placeholder: string, props: Record<string, unknown> = {}) => (
    <div className="field full">
      <label htmlFor={`r-${k}`}>{t(label)}</label>
      <textarea id={`r-${k}`} rows={3} value={String(draft[k] ?? '')} placeholder={t(placeholder)} onChange={e => set(k, e.target.value)} {...props} />
    </div>
  )
  const num = { type: 'number', inputMode: 'decimal', min: '0', step: 'any', dir: 'ltr' }

  function reset() {
    const hasWork = Object.entries(draft).some(([k, v]) => k !== 'mode' && typeof v === 'string' && v)
    if (hasWork && !confirm(t('Clear the research draft? Decisions already in the log stay.'))) return
    setDraft(blankDraft()); setResult(null)
  }

  return (
    <div className="research-grid">
      {draft.mode === 'investment' && symbol && !draft.isDemo && (
        <ResearchThesis key={symbol} ticker={symbol} cik={draft.companyData?.cik ?? null} />
      )}
      {draft.mode === 'investment' && symbol && !draft.isDemo && (
        <article className="card research-rules">
          <StockOutlook key={symbol} symbol={symbol} draft={draft} policy={policy} market={close?{symbol:close.symbol,profile:{currency:'USD'},bars:[{date:close.day,close:close.close}]}:null} />
          <Suspense fallback={<p className="subtle">{t('Checking the rules…')}</p>}>
            <RulesVerdictLine symbol={symbol} />
          </Suspense>
        </article>
      )}
      <article className="card">
        <div className="card-head">
          <div><div className="card-title">{t('What are we looking at?')}</div><div className="subtle">{t('Search a company to fill in its details and reported figures.')}</div></div>
          <button className="btn sm secondary" onClick={reset}>{t('Clear draft')}</button>
        </div>

        <CompanySearch id="company-search" label="Search a company to auto-fill" placeholder="NVIDIA, MSFT or פלנטיר"
          idleStatus="US-listed companies · search by English name or symbol" loadingStatus="Loading company details and reported data…"
          initialQuery={initialQuery}
          confirmChoice={c => c.kind !== 'company' || !wouldReplace(draft, c.hit.ticker)
            || confirm(t('Switch to {name}? The current analysis will be replaced by a new draft for this company. Decisions in the log stay.', { name: c.hit.name }))}
          onChoose={async c => {
            if (c.kind !== 'company') return false
            const replacing = wouldReplace(draft, c.hit.ticker)
            const payload = await loadCompany(c.hit)
            setDraft(applyCompany(draft, payload, replacing)); setResult(null)
            return { status: 'Company details and available data were filled in. Each figure shows its period and source.' }
          }} />
        {draft.companyData && <CompanyFacts company={draft.companyData} quote={draft.quote} savedClose={close} onRefresh={payload => setDraft(applyCompany(draft, payload, false))} />}
        {draft.ticker.trim() && (
          <p className="az-crosslink">
            <Link to={`/analyze?s=${encodeURIComponent(draft.ticker.trim().toUpperCase())}`}>{t('Open the full stock analysis for {s}', { s: `\u2066${draft.ticker.trim().toUpperCase()}\u2069` })}</Link>
          </p>
        )}

        <div className="tabs" style={{ margin: '16px 0' }} role="group" aria-label={t('Analysis type')}>
          {(['investment', 'trade'] as const).map(m => (
            <button key={m} aria-pressed={draft.mode === m} className={draft.mode === m ? 'active' : ''} onClick={() => { setDraft({ ...draft, mode: m }); setResult(null) }}>
              {m === 'investment' ? t('Long-term investment') : t('Short-term trade')}
            </button>
          ))}
        </div>

        <form className="form-grid" onSubmit={e => { e.preventDefault(); setResult(assess(draft, policy)) }} noValidate>
          {field('ticker', 'Symbol', { dir: 'ltr', maxLength: 20, placeholder: 'NVDA', autoCapitalize: 'characters' })}
          {field('company', 'Company name', { maxLength: 120 })}
          {field('horizon', 'Decision horizon', { placeholder: t('e.g. 5 years') })}
          {close && <div className="field full">
            <strong>{he?'שער סגירה שמור':'Saved close'} · IBKR · <bdi>{close.symbol} ${close.close.toFixed(2)} · {close.day}</bdi></strong>
            <span className="hint">{he?'מחיר סגירה בדולרים. שימוש בו יעדכן את המחיר והתאריך בטיוטה.':'USD close. Applying updates the price and date in your draft.'}</span>
            <button type="button" className="btn secondary sm" onClick={()=>setDraft({...draft, price:String(close.close),asOf:close.local,quote:null})}>{he?'שימוש בשער הסגירה':'Use closing price'}</button>
          </div>}
          {field('price', 'Price per share ($)', { ...num, placeholder: t('not entered') })}
          {field('shares', 'Number of shares', { ...num, placeholder: t('how many you buy') })}
          {positive(draft.shares) != null && positive(draft.price) != null && (
            <div className="field full"><div className="hint">{t('Position cost: {n} × ${p} = ${c}', { n: draft.shares, p: draft.price, c: money2(Number(draft.shares) * Number(draft.price)) })}</div></div>
          )}
          {field('asOf', 'Date of the price and data', { type: 'datetime-local', dir: 'ltr' })}
          {draft.mode === 'investment' ? (
            <>
              <div className="field full"><div className="ai-sub">{t('Your value estimate per share ($)')}</div></div>
              <div className="field full fxResearch"><b>מרווח ביטחון בתרחיש שמרני</b>　<bdi>{positive(draft.bear)&&positive(draft.price)&&draft.asOf&&draft.valuationNotes?.trim()?((1-Number(draft.price)/Number(draft.bear))*100).toFixed(1)+'%':'אין בסיס מתועד להערכה'}</bdi>
              <p>נדרשים מחיר, תאריך, שווי שמרני והנחות. ערך שלילי מציין מחיר מעל השווי שהזנת.</p>
              <details><summary>מה כדאי לתעד בהנחות?</summary>בחברה, בדקו איך היא מרוויחה, מה מגן על הרווח, מה נשאר בתזרים אחרי השקעות ומה יקרה אם עלות החוב תעלה. בקרן, בדקו מדד, דמי ניהול וחפיפה. ציינו מקור, תאריך ומה יפריך את ההערכה.</details></div>
              {field('bear', 'Conservative scenario', num)}
              {field('base', 'Base scenario', num)}
              {field('bull', 'Optimistic scenario', num)}
              {area('valuationNotes', 'Valuation method and assumptions', 'What justifies the value? Which growth, cash-flow and multiple assumptions are behind it?')}
            </>
          ) : (
            <>
              {field('stop', 'Planned stop ($)', num)}
              {field('target', 'Planned target ($)', num)}
              <div className="field full"><div className="hint">{t('Long trades only. A stop is a plan; the actual fill can differ.')}</div></div>
            </>
          )}
          {area('thesis', 'Thesis: why this business, and why now?', 'How does the company make money, and what supports it going forward?')}
          {area('counter', 'The counter-argument', 'What could make this decision a mistake?')}
          {area('invalidation', 'What would change our mind?', 'A business change, a reported figure, or a condition you can check')}
          {area('sources', 'Sources for the company data — one link per line', 'https://investor.company.com/...', { dir: 'ltr' })}
          <details className="field full filters">
            <summary>{t('Portfolio fit — optional')}</summary>
            <div className="form-grid" style={{ marginTop: 10 }}>
              {field('portfolio', 'Portfolio value ($)', num)}
              {field('holding', 'Existing direct holding ($)', num)}
              {positive(draft.shares) != null && positive(draft.price) != null
                ? <div className="field"><label>{t('Amount considered ($)')}</label><input value={money2(Number(draft.shares) * Number(draft.price))} disabled dir="ltr" /><div className="hint">{t('From the number of shares × price')}</div></div>
                : field('budget', 'Amount considered ($)', num)}
            </div>
          </details>
          <div className="form-actions field full"><button className="btn" type="submit">{t('Check the decision framework')}</button></div>
        </form>
      </article>

      <AssessmentCard draft={draft} result={result} saving={saving} onSave={async (decision, reason, reviewDate) => {
        if (!result) return
        setSaving(true)
        try {
          const saved = await researchApi.addDecision({ decision, reason, reviewDate, data: structuredClone(draft), assessment: structuredClone(result), policy: structuredClone(policy), rules: {} })
          onSaved(saved)
        } finally { setSaving(false) }
      }} />
    </div>
  )
}

function AssessmentCard({ draft, result, saving, onSave }: { draft: Draft; result: Assessment | null; saving: boolean; onSave: (d: DecisionKind, reason: string, reviewDate: string | null) => Promise<void> }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  if (!result) {
    return (
      <aside className="card research-result">
        <div className="card-title">{t('Decision framework')}</div>
        <div className="empty" style={{ borderTop: 0 }}>
          <b>{t('The right question before the next action.')}</b>
          <p>{t('Enter your analysis and we will check completeness, the numbers, and the fit with the framework you chose.')}</p>
        </div>
        <div className="subtle">{t('Company details and financials load from SEC filings. Thesis, risks and value are your analysis.')}</div>
      </aside>
    )
  }
  const a = result
  return (
    <aside className="card research-result">
      <div className="card-head" style={{ padding: 0 }}>
        <div className="card-title">{t('Decision framework')}</div>
        <span className={`bias ${a.complete ? 'bullish' : 'neutral'}`}>{draft.isDemo ? t('Learning example') : a.complete ? t('Ready for review') : t('More information needed')}</span>
      </div>
      <div className="ticker" dir="ltr" style={{ fontSize: 22, marginTop: 10 }}>{draft.ticker || t('No symbol')}</div>
      <div className="subtle">{draft.company} · {draft.mode === 'trade' ? t('Short-term trade') : t('Long-term investment')}</div>
      {draft.mode === 'investment' ? (
        <div className="metric-feature">
          <small>{t('Margin vs. your conservative value')}</small>
          <strong dir="ltr" className={a.margin != null && a.margin < 0 ? 'negative' : ''}>{a.margin == null ? '—' : `${num2(a.margin, 1)}%`}</strong>
          <p>{t('conservative ÷ price − 1')}</p>
        </div>
      ) : (
        <div className="metric-feature">
          <small>{t('Planned reward:risk')}</small>
          <strong dir="ltr">{a.rr == null ? '—' : `1 : ${num2(a.rr)}`}</strong>
          <p>{t('From the entry, stop and target you entered.')}</p>
        </div>
      )}
      {a.shares != null && (
        <div className="position-line">
          <span>{t('Your position')}</span>
          <b>{t('{n} shares', { n: a.shares })}{a.cost != null ? <> · <span dir="ltr">${money2(a.cost)}</span></> : null}</b>
          {a.sharesRisk != null && <small>{t('Loss if the stop is hit: ${r}{pct}, before fees and slippage.', { r: money2(a.sharesRisk), pct: positive(draft.portfolio) ? ` (${num2((a.sharesRisk / Number(draft.portfolio)) * 100)}% ${t('of the portfolio')})` : '' })}</small>}
          {draft.mode === 'trade' && a.units != null && a.shares > a.units && <small className="negative">{t('More than the {n} shares your risk policy allows.', { n: a.units })}</small>}
        </div>
      )}
      <details className="filters research-more">
        <summary>{t('More details')}</summary>
      <ul className="check-list">
        {a.checks.map(c => <li key={c.label}><span className={c.ok ? 'positive' : 'subtle'}>{c.ok ? '✓' : '○'}</span> {t(c.label)}</li>)}
      </ul>
      {a.exposure != null
        ? <p className="subtle">{t('Planned direct exposure: {p}% of the portfolio. Indirect exposure through funds is not included.', { p: num2(a.exposure, 1) })}</p>
        : <p className="subtle">{t('Portfolio fit not checked yet. You can fill in the portfolio figures in the form.')}</p>}
      {draft.mode === 'trade' && a.units != null && (
        <p className="subtle">{t('Size cap from your numbers: {n} whole shares. Planned risk to the stop: ${r}, before fees and slippage.', { n: a.units, r: num2(a.plannedRisk) })}</p>
      )}
      <p className="hint">{t('The checks test the data you entered; they do not verify the sources or the valuation. A margin against value is not a loss limit.')}</p>
      </details>
      {!open ? <button className="btn" style={{ width: '100%' }} onClick={() => setOpen(true)}>{t('Record my decision')}</button>
        : <DecisionForm complete={a.complete} saving={saving} onCancel={() => setOpen(false)} onSave={async (d, r, rd) => { await onSave(d, r, rd); setOpen(false) }} />}
    </aside>
  )
}

function DecisionForm({ complete, saving, onSave, onCancel }: { complete: boolean; saving: boolean; onSave: (d: DecisionKind, r: string, rd: string | null) => Promise<void>; onCancel: () => void }) {
  const t = useT()
  const [decision, setDecision] = useState<DecisionKind>(complete ? 'watch' : 'more')
  const [reason, setReason] = useState('')
  const [reviewDate, setReviewDate] = useState('')
  const [err, setErr] = useState<string | null>(null)
  return (
    <form className="form-grid" style={{ marginTop: 12 }} onSubmit={async e => {
      e.preventDefault()
      if (!reason.trim()) return setErr(t('Write the reason for the decision.'))
      setErr(null)
      try { await onSave(decision, reason.trim().slice(0, 16000), reviewDate || null) } catch (x) { setErr((x as Error).message) }
    }}>
      <div className="field full"><label>{t('My decision')}</label>
        <select value={decision} onChange={e => setDecision(e.target.value as DecisionKind)}>{DECISIONS.map(d => <option key={d} value={d}>{t(DECISION_LABEL[d])}</option>)}</select>
      </div>
      <div className="field full"><label>{t('My reason')}</label><textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} placeholder={t('Why did you choose this action?')} /></div>
      <div className="field full"><label>{t('Date to review again')}</label><input type="date" value={reviewDate} onChange={e => setReviewDate(e.target.value)} dir="ltr" /></div>
      <div className="field full hint">{t('A snapshot of the analysis and the policy is saved. This is a decision record; it does not place a trade.')}</div>
      {err && <div className="field full negative">{err}</div>}
      <div className="form-actions field full">
        <button type="button" className="btn secondary" onClick={onCancel}>{t('Cancel')}</button>
        <button className="btn" disabled={saving}>{saving ? t('Saving…') : t('Save to the log')}</button>
      </div>
    </form>
  )
}

// ======================================================================== decisions tab

function DecisionsTab({ decisions, setDecisions, onNew }: { decisions: Decision[]; setDecisions: (f: (d: Decision[]) => Decision[]) => void; onNew: () => void }) {
  const t = useT()
  const day = useDay()
  const [filter, setFilter] = useState<'all' | 'investment' | 'trade'>('all')
  const items = decisions.filter(d => filter === 'all' || d.data.mode === filter)
  return (
    <section className="stack">
      <div className="card-head" style={{ padding: 0 }}>
        <div className="tabs">
          {(['all', 'investment', 'trade'] as const).map(f => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>{t(f === 'all' ? 'All decisions' : f === 'investment' ? 'Investments' : 'Trades')}</button>
          ))}
        </div>
        <button className="btn sm" onClick={onNew}>{t('New analysis')}</button>
      </div>
      {items.length === 0 ? (
        <article className="card"><div className="empty" style={{ borderTop: 0 }}>{t("Today's thinking is tomorrow's lesson. After checking an analysis, save your decision and reason; it will appear here with the data you had.")}</div></article>
      ) : items.map(r => <DecisionCard key={r.id} r={r} day={day} onReview={rev => setDecisions(list => list.map(x => (x.id === r.id ? { ...x, reviews: [...x.reviews, rev] } : x)))} />)}
    </section>
  )
}

function DecisionCard({ r, day, onReview }: { r: Decision; day: (v: string | null) => string; onReview: (rev: Decision['reviews'][number]) => void }) {
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const d = r.data, a = r.assessment
  const due = r.reviewDate && new Date(r.reviewDate) < new Date()
  return (
    <article className="card decision-card">
      <div className="card-head" style={{ padding: 0 }}>
        <div className="card-title"><span className="ticker" dir="ltr">{d.ticker || t('No symbol')}</span> <span className="company">{d.company}</span></div>
        <span className={`bias ${d.isDemo ? 'neutral' : ''}`}>{t(DECISION_LABEL[r.decision])}</span>
      </div>
      <div className="subtle">
        {day(r.createdAt)} · {d.mode === 'trade' ? t('Short-term trade') : t('Long-term investment')} · {t('policy v{v} ({s})', { v: r.policy.version, s: r.policy.status === 'active' ? t('active') : t('draft') })}
        {r.imported && ` · ${t('imported')}`}{d.isDemo && ` · ${t('fictional example')}`}
      </div>
      <p>{r.reason}</p>
      {r.reviewDate && <p className={due ? 'negative' : 'subtle'}>{t('Review date: {d}', { d: day(r.reviewDate) })}</p>}
      {r.decision === 'consider' && d.ticker && !d.isDemo && (
        <p>{d.mode === 'trade'
          ? <Link className="btn sm" to={`/?${new URLSearchParams({ symbol: d.ticker, ...(d.price ? { entry: d.price } : {}), ...(d.price && d.stop ? { stop: d.stop } : {}), ...(d.price && d.stop && d.target ? { target: d.target } : {}) })}`}>{t('Open in the trade planner')}</Link>
          : <Link className="btn sm" to={`/?${new URLSearchParams({ buy: d.ticker, ...(d.price ? { price: d.price } : {}), ...(d.shares ? { shares: d.shares } : {}) })}`}>{t('Record the purchase')}</Link>}</p>
      )}
      <details>
        <summary>{t('Snapshot at decision time')}</summary>
        <dl className="snapshot">
          <dt>{t('Price entered')}</dt><dd dir="ltr">{d.price ? `$${d.price}` : '—'}</dd>
          {d.shares ? <><dt>{t('Number of shares')}</dt><dd dir="ltr">{d.shares}{a.cost != null ? ` · $${money2(a.cost)}` : ''}</dd></> : null}
          <dt>{t('Data date')}</dt><dd>{d.asOf ? new Date(d.asOf).toLocaleString() : '—'}</dd>
          <dt>{t('Decision horizon')}</dt><dd>{d.horizon || '—'}</dd>
          <dt>{t('Thesis')}</dt><dd>{d.thesis || '—'}</dd>
          <dt>{t('The counter-argument')}</dt><dd>{d.counter || '—'}</dd>
          <dt>{t('What would change our mind?')}</dt><dd>{d.invalidation || '—'}</dd>
          <dt>{d.mode === 'trade' ? t('Planned reward:risk') : t('Margin vs. your conservative value')}</dt>
          <dd dir="ltr">{d.mode === 'trade' ? (a.rr == null ? '—' : `1 : ${num2(a.rr)}`) : (a.margin == null ? '—' : `${num2(a.margin, 1)}%`)}</dd>
          <dt>{t('Valuation method and assumptions')}</dt><dd>{d.valuationNotes || '—'}</dd>
        </dl>
        <p className="subtle">{t('{ok} of {n} framework checks were complete at decision time.', { ok: a.checks.filter(x => x.ok).length, n: a.checks.length })}</p>
        {a.sources.length > 0 && <ul className="source-list">{a.sources.map(u => safeUrl(u)).filter(Boolean).map(u => <li key={u}><a href={u!} target="_blank" rel="noopener noreferrer" dir="ltr">{u}</a></li>)}</ul>}
      </details>
      {r.reviews.map(x => (
        <div key={x.id} className="review-item"><small className="subtle">{t('Later review · {d}', { d: day(x.createdAt) })}</small><p>{x.note}</p></div>
      ))}
      {!adding ? <button className="btn sm secondary" onClick={() => setAdding(true)}>{t('Add a review')}</button> : (
        <form className="form-grid" onSubmit={async e => {
          e.preventDefault()
          if (!note.trim()) return
          try { onReview(await researchApi.addReview(r.id, note.trim().slice(0, 16000))); setNote(''); setAdding(false) } catch (x) { setErr((x as Error).message) }
        }}>
          <div className="field full"><label>{t('What have we learned since?')}</label><textarea rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder={t('What changed? Does the original reason still hold? What do we take forward?')} /></div>
          <div className="field full hint">{t('The review is added to the original decision; the original stays as it was.')}</div>
          {err && <div className="field full negative">{err}</div>}
          <div className="form-actions field full"><button type="button" className="btn secondary" onClick={() => setAdding(false)}>{t('Cancel')}</button><button className="btn">{t('Add review')}</button></div>
        </form>
      )}
    </article>
  )
}

// ======================================================================== principles & policy

function PrinciplesTab({ rules, setRules }: { rules: Record<string, string>; setRules: (r: Record<string, string>) => void }) {
  const t = useT()
  const { lang } = useLang()
  return (
    <section className="principles-grid">
      {PRINCIPLES.map(p => (
        <article className="card" key={p.id}>
          <div className="eyebrow">{t('From the reading')}</div>
          <div className="card-title" style={{ fontSize: 17, margin: '6px 0' }}>{p.title[lang]}</div>
          <p className="subtle">{p.body[lang]}</p>
          <div className="risk-note">{t('Proposed rule:')} {p.rule[lang]}</div>
          <div className="principle-foot">
            <small className="subtle">{t('The Intelligent Investor, pages {p} · our wording', { p: p.pages })}</small>
            <select value={rules[p.id] ?? 'idea'} aria-label={t('Rule status')} onChange={e => setRules({ ...rules, [p.id]: e.target.value })}>
              <option value="idea">{t('Idea')}</option><option value="discuss">{t('Under discussion')}</option><option value="active">{t('Active')}</option>
            </select>
          </div>
        </article>
      ))}
    </section>
  )
}

function PolicyTab({ policy, onSaved }: { policy: Policy; onSaved: (p: Policy) => void }) {
  const t = useT()
  const [form, setForm] = useState<Policy>(policy)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => setForm(policy), [policy])
  const set = (k: keyof Policy, v: string) => setForm(f => ({ ...f, [k]: k === 'goal' || k === 'horizon' ? v : v === '' ? '' : Number(v) }) as Policy)
  const n = (k: keyof Policy, label: string, extra: Record<string, unknown> = {}) => (
    <div className="field"><label>{t(label)}</label><input type="number" inputMode="decimal" step="any" dir="ltr" value={String(form[k] ?? '')} onChange={e => set(k, e.target.value)} {...extra} /></div>
  )
  async function save(active: boolean) {
    // The trading limits are the account's (policy prop), not editable here.
    const next: Policy = { ...form, risk: policy.risk, rr: policy.rr, daily: policy.daily, weekly: policy.weekly, open: policy.open, version: policy.version + (policy.updatedAt ? 1 : 0), status: active ? 'active' : 'draft', updatedAt: new Date().toISOString() }
    const ok = (['risk', 'daily', 'weekly'] as const).every(k => Number(next[k]) > 0 && Number(next[k]) <= 100) && Number(next.rr) > 0
      && Number.isInteger(Number(next.open)) && Number(next.open) >= 1 && (next.maxStock === '' || (Number(next.maxStock) > 0 && Number(next.maxStock) <= 100))
    if (!ok) return setErr(t('Check the policy values.'))
    setBusy(true); setErr(null)
    try { onSaved(await researchApi.addPolicy(next)) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <article className="card">
      <div className="card-head" style={{ padding: 0 }}>
        <div><div className="card-title">{t('Rules before action')}</div><div className="subtle">{t('Your personal framework. Every decision is saved with its policy version.')}</div></div>
        <span className="pill">{t('version {v} · {s}', { v: policy.version, s: policy.status === 'active' ? t('active') : t('draft') })}</span>
      </div>
      <div className="form-grid" style={{ marginTop: 16 }}>
        <div className="field full"><label>{t('Goal of the money')}</label><input value={form.goal} onChange={e => set('goal', e.target.value)} placeholder={t('e.g. building long-term wealth')} /></div>
        <div className="field"><label>{t('When the money is needed')}</label><input value={form.horizon} onChange={e => set('horizon', e.target.value)} /></div>
        {n('maxStock', 'Max direct exposure per stock (%)', { min: 0.1, max: 100 })}
        <div className="field full">
          <div className="ai-sub">{t('Short-term trading framework')}</div>
          <div className="hint">{t('From your Risk Management settings, the one place these limits are set.')} <Link to="/risk">{t('Change them in Risk Management')}</Link></div>
        </div>
        <dl className="field full policy-limits">
          <div><dt>{t('Planned risk per trade (%)')}</dt><dd dir="ltr">{num2(Number(policy.risk))}</dd></div>
          <div><dt>{t('Minimum reward:risk')}</dt><dd dir="ltr">{num2(Number(policy.rr))}</dd></div>
          <div><dt>{t('Trades at the same time')}</dt><dd dir="ltr">{policy.open}</dd></div>
          <div><dt>{t('Daily loss limit (%)')}</dt><dd dir="ltr">{num2(Number(policy.daily))}</dd></div>
          <div><dt>{t('Weekly loss limit (%)')}</dt><dd dir="ltr">{num2(Number(policy.weekly))}</dd></div>
        </dl>
        <div className="field full hint">{t('Saving creates a new version; earlier versions stay attached to the decisions made under them.')}</div>
        {err && <div className="field full negative">{err}</div>}
        <div className="form-actions field full">
          <button className="btn secondary" disabled={busy} onClick={() => save(false)}>{t('Save as draft')}</button>
          <button className="btn" disabled={busy} onClick={() => save(true)}>{t('Activate new version')}</button>
        </div>
      </div>
    </article>
  )
}

// ======================================================================== backup

function BackupCard({ state, onImported }: { state: { draft: Draft; rules: Record<string, string>; policy: Policy; decisions: Decision[] }; onImported: (d: { draft: Draft; rules: Record<string, string> }, list: Decision[]) => void }) {
  const t = useT()
  const [msg, setMsg] = useState<ReactNode>(null)
  const exportJson = useCallback(() => {
    const journal = state.decisions.map(d => ({ id: d.id, createdAt: d.createdAt, decision: d.decision, reason: d.reason, reviewDate: d.reviewDate ?? '', data: d.data, assessment: d.assessment, policy: d.policy, rules: d.rules, reviews: d.reviews.map(r => ({ createdAt: r.createdAt, note: r.note })) }))
    const blob = new Blob([JSON.stringify({ format: 'tradepilot-research', version: 1, exportedAt: new Date().toISOString(), state: { draft: state.draft, policy: state.policy, rules: state.rules, journal } }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `TOLEDO_TRADING_TEAM_Research_Backup_${new Date().toISOString().slice(0, 10)}.json`; a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, [state])
  const existing = useMemo(() => new Set(state.decisions.map(d => `${d.createdAt}|${d.reason}`)), [state.decisions])

  async function importFile(file: File) {
    try {
      if (file.size > 5_000_000) throw new Error(t('The file is larger than 5MB.'))
      const b = parseBackup(await file.text())
      const fresh = b.decisions.filter(d => !existing.has(`${d.createdAt}|${d.reason}`))
      const keepDraft = !state.draft.ticker && !state.draft.thesis
      if (!confirm(t('Import {n} decisions from the backup into your account? {d}', { n: fresh.length, d: keepDraft ? t('The backup draft will also be loaded.') : t('Your current draft stays.') }))) return
      const n = await researchApi.importDecisions(fresh)
      const after = await researchApi.load()
      onImported({ draft: keepDraft ? b.draft : state.draft, rules: { ...b.rules, ...state.rules } }, after.decisions)
      setMsg(t('Imported {n} decisions. {skip}', { n, skip: b.decisions.length - fresh.length ? t('{k} already existed and were skipped.', { k: b.decisions.length - fresh.length }) : '' }))
    } catch (e) { setMsg(<span className="negative">{t('Import failed: {msg}', { msg: t((e as Error).message) })}</span>) }
  }

  return (
    <article className="card">
      <div className="card-head" style={{ padding: 0 }}>
        <div><div className="card-title">{t('Backup')}</div><div className="subtle">{t('Research is saved to your account. Move a backup from the standalone research app here, or export a copy.')}</div></div>
        <div className="btn-row">
          <label className="btn sm secondary" tabIndex={0}>{t('Import backup')}<input type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importFile(f); e.target.value = '' }} /></label>
          <button className="btn sm secondary" onClick={exportJson}>{t('Export backup')}</button>
        </div>
      </div>
      {msg && <div className="subtle" style={{ marginTop: 10 }}>{msg}</div>}
    </article>
  )
}
