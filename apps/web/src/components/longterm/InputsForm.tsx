import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Term from '../Term'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import {
  applyPreview, deleteInputs, EST_ROWS, estRowEmpty, formToInputs, gatherLtInputs, inputsToForm, inputsVersion, monthEnd, saveInputs, SM_KEYS, URL_KEYS,
  type ChecklistForm, type EstForm, type InputsForm as Form, type LtAiPreview, type LtError, type LtInputsRow, type SmKey, type TriForm, type UrlKey,
} from '../../lib/ltApi'
import type { LtInputs } from '../../lib/ltTypes'

const URL_TEXT: Record<UrlKey, string> = {
  growth: 'Link: long-term growth',
  wacc: 'Link: WACC',
  estimates: 'Link: analyst estimates',
  other: 'Link: other source',
}
const SM_TEXT: Record<SmKey, string> = {
  peFwd: 'Sector median P/E, forward (FWD)',
  peTtm: 'Sector median P/E, last 12 months (TTM)',
  pegFwd: 'Sector median PEG, non-GAAP forward',
  ltgPct: 'Sector median long-term EPS growth (%)',
  nmPct: 'Sector median net margin (%)',
}
const TRI_TEXT: Record<TriForm, string> = { '': 'Not checked', yes: 'Yes', no: 'No' }
/** AI preview reasons and flags (supabase/functions/market-data/ltinputs.ts DROP and FLAG): English keys. */
const AI_FIELD_TEXT: Record<string, string> = {
  ttmEpsAdj: 'Adjusted EPS', ltgPct: 'Long-term growth', waccPct: 'WACC', sector: 'Sector', sectorMed: 'Sector medians',
}
const fieldText = (f: string) => AI_FIELD_TEXT[f] ?? AI_FIELD_TEXT[f.split('.')[0]] ?? f

/** The calculator inputs (spec §5 InputsForm, invest3-merged §7 item 5): adjusted EPS (optional), long-term EPS growth,
 * WACC, estimate years FY1–FY6 with analyst counts, an optional exit multiple, medians copied from the stock's own
 * Seeking Alpha pages, the manual checklist and source links (shown, never fetched). "Gather with AI" fills a preview;
 * nothing is saved until Save, which appends a new version to lt_inputs (the newest counts). `onDraft` sends the valid
 * draft so the calculator and the rule checks update while typing. */
export default function InputsForm({ symbol, company, demo, saved, today, gaapNote, fallbackWaccPct, onDraft, onSaved }: {
  symbol: string
  company: string | null
  demo: boolean
  saved: LtInputsRow | undefined
  today: string
  gaapNote: string | null
  /** criteria.value.fallbackWaccPct: used when the WACC is empty (A). */
  fallbackWaccPct: number | null
  onDraft(d: LtInputs | null): void
  onSaved(): Promise<void>
}) {
  const t = useT()
  const { notify } = useStore()
  const [f, setF] = useState<Form>(() => inputsToForm(saved?.data, today))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<LtAiPreview | null>(null)
  const [fromAi, setFromAi] = useState(false)
  // Reset only when another saved version arrives (or the symbol or day changes): every ctx reload re-maps the rows into
  // new objects (every 60 s while the facts build), and that must not wipe what is being typed.
  const version = inputsVersion(saved)
  useEffect(() => { setF(inputsToForm(saved?.data, today)); setError(null); setPreview(null); setFromAi(false) }, [version, today, symbol]) // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = useMemo(() => formToInputs(f), [f])
  useEffect(() => { onDraft(parsed.ok ? parsed.data : null) }, [parsed, onDraft])
  // Filled rows plus one empty row, at least two.
  const rows = Math.min(EST_ROWS, Math.max(2, f.est.reduce((n, e, i) => (estRowEmpty(e) ? n : i + 2), 0)))

  const set = (k: 'ttmEpsAdj' | 'ltgPct' | 'waccPct' | 'multiple' | 'sector' | 'asOf') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const setEst = (i: number, k: keyof EstForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, est: f.est.map((x, j) => (j === i ? { ...x, [k]: k === 'periodEnd' ? monthEnd(e.target.value) : e.target.value } : x)) })
  const setSm = (k: SmKey | 'asOf') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, sectorMed: { ...f.sectorMed, [k]: e.target.value } })
  const setCl = <K extends keyof ChecklistForm>(k: K, v: ChecklistForm[K]) => setF({ ...f, checklist: { ...f.checklist, [k]: v } })
  const setUrl = (k: UrlKey) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, urls: { ...f.urls, [k]: e.target.value } })
  const bad = !parsed.ok ? parsed.field : null
  const errText = (e: unknown) => { const x = e as LtError; return t(x.message, x.vars) }

  async function save() {
    if (!parsed.ok) { setError(t(parsed.error.key, parsed.error.vars)); return }
    setBusy(true); setError(null)
    try {
      await saveInputs(symbol, parsed.data, today, fromAi ? 'ai' : 'manual')
      await onSaved()
      notify(t('Inputs saved for {s}', { s: symbol }))
    } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  async function remove() {
    if (!window.confirm(t('Delete every saved version of the inputs for {s}?', { s: symbol }))) return
    setBusy(true); setError(null)
    try { await deleteInputs(symbol, today); await onSaved(); notify(t('Inputs deleted for {s}', { s: symbol })) }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  async function gather() {
    if (!window.confirm(t('Gather with AI is a paid call (about 10–30¢) that copies figures from analysis pages. Continue?'))) return
    setBusy(true); setError(null); setPreview(null)
    try { setPreview(await gatherLtInputs(symbol, company)) } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }
  function takePreview() {
    if (!preview) return
    setF(applyPreview(f, preview.proposal, today)); setFromAi(true); setPreview(null)
  }

  const num = (id: string, label: string, value: string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, field: string, hint?: ReactNode, placeholder?: string) => (
    <div key={id} className={`field${bad === field ? ' bad' : ''}`}><label htmlFor={id}>{label}</label><input id={id} inputMode="decimal" value={value} onChange={onChange} placeholder={placeholder} />{hint && <p className="hint">{hint}</p>}</div>
  )
  const est = (i: number) => {
    const e = f.est[i], id = `lt-fy${i + 1}`, few = !estRowEmpty(e) && e.analysts.trim() === '1'
    return (
      <fieldset key={i} className={`lt-est${bad === `fy${i + 1}` ? ' bad' : ''}`}>
        <legend>{t('EPS estimate, FY{n}', { n: i + 1 })}{i > 0 && ` (${t('optional')})`}</legend>
        <div className="lt-form-row">
          <div className="field"><label htmlFor={`${id}-end`}>{t('Fiscal year ends (month)')}</label><input id={`${id}-end`} type="month" value={e.periodEnd.slice(0, 7)} onChange={setEst(i, 'periodEnd')} /></div>
          <div className="field"><label htmlFor={`${id}-avg`}>{t('Average')}</label><input id={`${id}-avg`} inputMode="decimal" value={e.avg} onChange={setEst(i, 'avg')} /></div>
          <div className="field"><label htmlFor={`${id}-low`}>{t('Low')}</label><input id={`${id}-low`} inputMode="decimal" value={e.low} onChange={setEst(i, 'low')} /></div>
          <div className="field"><label htmlFor={`${id}-high`}>{t('High')}</label><input id={`${id}-high`} inputMode="decimal" value={e.high} onChange={setEst(i, 'high')} /></div>
          <div className="field"><label htmlFor={`${id}-n`}>{t('Analysts')}</label><input id={`${id}-n`} inputMode="numeric" value={e.analysts} onChange={setEst(i, 'analysts')} /></div>
          <div className="field"><label htmlFor={`${id}-basis`}>{t('Basis')}</label>
            <select id={`${id}-basis`} value={e.basis} onChange={setEst(i, 'basis')}>
              <option value="adjusted">{t('Adjusted (non-GAAP)')}</option><option value="gaap">GAAP</option><option value="unknown">{t('Not stated')}</option>
            </select>
          </div>
        </div>
        {few && <p className="hint warn">{t('One analyst: the rules leave this year out (invest-workshop-1@1:26:13–1:26:21).')}</p>}
      </fieldset>
    )
  }
  const tri = (k: 'countryRisk' | 'cyclical', label: string) => (
    <div className="field"><label htmlFor={`lt-cl-${k}`}>{label}</label>
      <select id={`lt-cl-${k}`} value={f.checklist[k]} onChange={e => setCl(k, e.target.value as TriForm)}>
        {(Object.keys(TRI_TEXT) as TriForm[]).map(v => <option key={v} value={v}>{t(TRI_TEXT[v])}</option>)}
      </select>
    </div>
  )

  return (
    <article className="card lt-inputs">
      <div className="card-head">
        <div>
          <h3 className="card-title">{t('Calculator inputs')}</h3>
          <p className="subtle">{saved ? t('Saved {d} ({src}). A save adds a new version; the newest counts.', { d: saved.asOf, src: saved.source === 'ai' ? t('from the AI preview') : t('typed') }) : t('Nothing saved yet for {s}.', { s: symbol })}</p>
        </div>
      </div>
      {gaapNote && <p className="hint">{gaapNote}</p>}
      <div className="lt-form-row">
        {num('lt-ltg', t('Long-term EPS growth (%/year)'), f.ltgPct, set('ltgPct'), 'ltgPct', <>{t('Seeking Alpha: EPS FWD Long Term Growth (3–5Y CAGR) (invest-summary@00:48–01:01).')} <Term id="cagr" /></>, '35.14')}
        {num('lt-wacc', t('WACC (%)'), f.waccPct, set('waccPct'), 'waccPct', `${t('From a WACC site such as Alpha Spread or GuruFocus (invest-summary@01:09–01:26).')}${fallbackWaccPct != null ? ` ${t('Empty: {x}% is used (an assumption).', { x: fallbackWaccPct })}` : ''}`, '10.17')}
        {num('lt-eps', t('Adjusted EPS, last 12 months (optional)'), f.ttmEpsAdj, set('ttmEpsAdj'), 'ttmEpsAdj', t('Used only when there is no GAAP EPS yet.'))}
        {num('lt-mult', t('Exit P/E (optional)'), f.multiple, set('multiple'), 'multiple', t('Empty: the middle of today’s and the forward P/E (invest-summary@01:31–01:52).'))}
        <div className={`field${bad === 'sector' ? ' bad' : ''}`}><label htmlFor="lt-sector">{t('Sector (override)')}</label><input id="lt-sector" value={f.sector} onChange={set('sector')} /></div>
        <div className={`field${bad === 'asOf' ? ' bad' : ''}`}><label htmlFor="lt-asof">{t('Figures taken on')}</label><input id="lt-asof" type="date" value={f.asOf} max={today} onChange={set('asOf')} /></div>
      </div>

      {Array.from({ length: rows }, (_, i) => est(i))}
      <p className="hint">{t('Copy every year the estimates page shows, in fiscal order. The rules read years with at least 5 analysts (invest-workshop-2@1:38:01–1:38:24).')}</p>

      <details className="lt-details" open={SM_KEYS.some(k => f.sectorMed[k].trim()) || undefined}>
        <summary>{t('From this stock’s Seeking Alpha pages')}</summary>
        <p className="hint">{t('The sector medians Seeking Alpha prints next to this stock’s figures (Valuation and Profitability tabs). Copied figures only; the rules compare the stock with them.')}</p>
        <div className="lt-form-row">
          {SM_KEYS.map(k => num(`lt-sm-${k}`, t(SM_TEXT[k]), f.sectorMed[k], setSm(k), `sm_${k}`))}
          <div className={`field${bad === 'sm_asOf' ? ' bad' : ''}`}><label htmlFor="lt-sm-asof">{t('Copied on')}</label><input id="lt-sm-asof" type="date" value={f.sectorMed.asOf} max={today} onChange={setSm('asOf')} /></div>
        </div>
      </details>

      <details className="lt-details" open>
        <summary>{t('Checklist (by hand)')}</summary>
        <div className="lt-form-row">
          <div className={`field full${bad === 'cl_thesis' ? ' bad' : ''}`}><label htmlFor="lt-cl-thesis">{t('Thesis: the economic reason, in your own words')}</label><textarea id="lt-cl-thesis" rows={3} maxLength={2000} value={f.checklist.thesis} onChange={e => setCl('thesis', e.target.value)} /></div>
          <div className={`field full${bad === 'cl_risks' ? ' bad' : ''}`}><label htmlFor="lt-cl-risks">{t('Risks')}</label><textarea id="lt-cl-risks" rows={2} maxLength={2000} value={f.checklist.risks} onChange={e => setCl('risks', e.target.value)} /></div>
          <div className={`field${bad === 'cl_articlesBull' ? ' bad' : ''}`}><label htmlFor="lt-cl-bull">{t('Analyses read: for')}</label><input id="lt-cl-bull" inputMode="numeric" value={f.checklist.articlesBull} onChange={e => setCl('articlesBull', e.target.value)} /></div>
          <div className={`field${bad === 'cl_articlesBear' ? ' bad' : ''}`}><label htmlFor="lt-cl-bear">{t('Analyses read: against')}</label><input id="lt-cl-bear" inputMode="numeric" value={f.checklist.articlesBear} onChange={e => setCl('articlesBear', e.target.value)} /></div>
          {tri('countryRisk', t('Country risk'))}
          {tri('cyclical', t('Cyclical business'))}
          <label className="field check lt-check"><input type="checkbox" checked={f.checklist.chartViewed} onChange={e => setCl('chartViewed', e.target.checked)} /> {t('I looked at the price chart (context only)')}</label>
        </div>
        <p className="hint">{t('Thesis and risks: invest-workshop-1@1:27:47–1:27:57. Analyses 2 for and 2 against: invest-summary@13:37–13:44, invest-workshop-2@1:29:04–1:29:06. Chart: invest-workshop-1@1:27:58–1:28:07.')}</p>
      </details>

      <details className="lt-details">
        <summary>{t('Source links (shown, never fetched)')}</summary>
        <div className="lt-form-row">
          {URL_KEYS.map(k => (
            <div key={k} className={`field full${bad === `url_${k}` ? ' bad' : ''}`}><label htmlFor={`lt-url-${k}`}>{t(URL_TEXT[k])}</label><input id={`lt-url-${k}`} type="url" dir="ltr" value={f.urls[k]} onChange={setUrl(k)} placeholder="https://" /></div>
          ))}
        </div>
        {Object.keys(f.moreUrls).length > 0 && (
          <ul className="lt-list">{Object.entries(f.moreUrls).map(([k, u]) => <li key={k}><span className="lt-src" dir="ltr">{k}</span> <span dir="ltr" className="subtle">{u}</span></li>)}</ul>
        )}
      </details>

      {preview && <AiPreview p={preview} onUse={takePreview} onClose={() => setPreview(null)} />}
      {fromAi && <p className="hint">{t('Figures from the AI preview are in the form. Check them against the pages, then save.')}</p>}
      {!parsed.ok && <p className="hint warn">{t(parsed.error.key, parsed.error.vars)}</p>}
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn" onClick={save} disabled={busy || !parsed.ok}>{t('Save inputs')}</button>
        {saved && <button type="button" className="btn secondary" onClick={remove} disabled={busy}>{t('Delete saved inputs')}</button>}
        <button type="button" className="btn secondary" onClick={gather} disabled={busy || demo} title={demo ? t('Not available in demo mode.') : undefined}>{t('Gather with AI (paid)')}</button>
      </div>
      <p className="hint">{demo ? t('Not available in demo mode.') : t('Gather with AI copies figures from the analysis pages into a preview. Nothing is saved until you tap Save.')}</p>
    </article>
  )
}

/** The AI preview: what was copied, what was dropped and why, flags, sources and the day's usage. */
function AiPreview({ p, onUse, onClose }: { p: LtAiPreview; onUse(): void; onClose(): void }) {
  const t = useT()
  const ests = p.proposal.estimates ?? [p.proposal.fy1, p.proposal.fy2].filter(x => !!x)
  return (
    <section className="lt-ai-preview" aria-label={t('AI preview')}>
      <div className="ai-sub">{t('AI preview')}{p.usage && <span className="subtle"> · {t('{n} of {max} today', { n: p.usage.today, max: p.usage.max })}</span>}</div>
      <ul className="lt-list">
        {p.proposal.ltgPct != null && <li>{t('Long-term growth')}: <span dir="ltr">{p.proposal.ltgPct}%</span></li>}
        {p.proposal.waccPct != null && <li>WACC: <span dir="ltr">{p.proposal.waccPct}%</span></li>}
        {p.proposal.ttmEpsAdj != null && <li>{t('Adjusted EPS')}: <span dir="ltr">{p.proposal.ttmEpsAdj}</span></li>}
        {ests.map(e => e && <li key={e.periodEnd}><span dir="ltr">{e.label} {e.periodEnd}: {e.low} / {e.avg} / {e.high} · {e.analysts}</span>{e.analysts === 1 && <span className="top10-chip warn"> {t('1 analyst: left out by the rules')}</span>}</li>)}
      </ul>
      {p.dropped.length > 0 && <><div className="subtle">{t('Dropped')}</div><ul className="lt-list">{p.dropped.map((d, i) => <li key={i}>{t(fieldText(d.field))} <span className="lt-src" dir="ltr">{d.field}</span>: {t(d.reason)}</li>)}</ul></>}
      {p.flags.length > 0 && <><div className="subtle">{t('Flags')}</div><ul className="lt-list">{p.flags.map((d, i) => <li key={i}>{t(fieldText(d.field))} <span className="lt-src" dir="ltr">{d.field}</span>: {t(d.code)}</li>)}</ul></>}
      {p.missing.length > 0 && <p className="hint">{t('Not found: {list}', { list: p.missing.map(f => t(fieldText(f))).join(', ') })}</p>}
      {p.sources.length > 0 && <details className="lt-details"><summary>{t('Sources ({n})', { n: p.sources.length })}</summary><ul className="lt-list">{p.sources.map(s => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer" dir="ltr">{s.title || s.url}</a></li>)}</ul></details>}
      <div className="btn-row">
        <button type="button" className="btn" onClick={onUse}>{t('Put these figures in the form')}</button>
        <button type="button" className="btn secondary" onClick={onClose}>{t('Close the preview')}</button>
      </div>
      <p className="hint">{t('Rule check from the lessons, not a recommendation')}</p>
    </section>
  )
}
