import { useEffect, useMemo, useState } from 'react'
import { useT } from '../../lib/i18n'
import { useStore } from '../../lib/store'
import { deleteInputs, formToInputs, inputsToForm, inputsVersion, saveInputs, URL_KEYS, type EstForm, type InputsForm as Form, type LtInputsRow, type UrlKey } from '../../lib/ltApi'
import type { LtInputs } from '../../lib/ltTypes'

const URL_TEXT: Record<UrlKey, string> = {
  growth: 'Link: long-term growth',
  wacc: 'Link: WACC',
  estimates: 'Link: analyst estimates',
  other: 'Link: other source',
}

/** The calculator inputs (spec §5 InputsForm): adjusted EPS (optional), long-term EPS growth, WACC, FY1/FY2 estimates
 * with analyst counts, an optional exit multiple and source links (shown, never fetched). Save appends a new version
 * to lt_inputs; the newest one counts. `onDraft` sends the valid draft so the calculator updates while typing. */
export default function InputsForm({ symbol, saved, today, gaapNote, fallbackWaccPct, onDraft, onSaved }: {
  symbol: string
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
  // Reset only when another saved version arrives (or the symbol or day changes): every ctx reload re-maps the rows into
  // new objects (every 60 s while the facts build), and that must not wipe what is being typed.
  const version = inputsVersion(saved)
  useEffect(() => { setF(inputsToForm(saved?.data, today)); setError(null) }, [version, today, symbol]) // eslint-disable-line react-hooks/exhaustive-deps

  const parsed = useMemo(() => formToInputs(f), [f])
  useEffect(() => { onDraft(parsed.ok ? parsed.data : null) }, [parsed, onDraft])

  const set = (k: 'ttmEpsAdj' | 'ltgPct' | 'waccPct' | 'multiple' | 'sector' | 'asOf') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const setEst = (y: 'fy1' | 'fy2', k: keyof EstForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [y]: { ...f[y], [k]: e.target.value } })
  const setUrl = (k: UrlKey) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, urls: { ...f.urls, [k]: e.target.value } })
  const bad = !parsed.ok ? parsed.field : null

  async function save() {
    if (!parsed.ok) { setError(t(parsed.error.key, parsed.error.vars)); return }
    setBusy(true); setError(null)
    try {
      await saveInputs(symbol, parsed.data, today)
      await onSaved()
      notify(t('Inputs saved for {s}', { s: symbol }))
    } catch (e) {
      const err = e as Error & { vars?: Record<string, string> }
      setError(t(err.message, err.vars))
    } finally { setBusy(false) }
  }
  async function remove() {
    if (!window.confirm(t('Delete every saved version of the inputs for {s}?', { s: symbol }))) return
    setBusy(true); setError(null)
    try { await deleteInputs(symbol, today); await onSaved(); notify(t('Inputs deleted for {s}', { s: symbol })) }
    catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const est = (y: 'fy1' | 'fy2', title: string) => (
    <fieldset className={`lt-est${bad === y ? ' bad' : ''}`}>
      <legend>{title}</legend>
      <div className="lt-form-row">
        <div className="field"><label htmlFor={`lt-${y}-end`}>{t('Fiscal year end')}</label><input id={`lt-${y}-end`} type="date" value={f[y].periodEnd} onChange={setEst(y, 'periodEnd')} /></div>
        <div className="field"><label htmlFor={`lt-${y}-low`}>{t('Low')}</label><input id={`lt-${y}-low`} inputMode="decimal" value={f[y].low} onChange={setEst(y, 'low')} /></div>
        <div className="field"><label htmlFor={`lt-${y}-avg`}>{t('Average')}</label><input id={`lt-${y}-avg`} inputMode="decimal" value={f[y].avg} onChange={setEst(y, 'avg')} /></div>
        <div className="field"><label htmlFor={`lt-${y}-high`}>{t('High')}</label><input id={`lt-${y}-high`} inputMode="decimal" value={f[y].high} onChange={setEst(y, 'high')} /></div>
        <div className="field"><label htmlFor={`lt-${y}-n`}>{t('Analysts')}</label><input id={`lt-${y}-n`} inputMode="numeric" value={f[y].analysts} onChange={setEst(y, 'analysts')} /></div>
        <div className="field"><label htmlFor={`lt-${y}-basis`}>{t('Basis')}</label>
          <select id={`lt-${y}-basis`} value={f[y].basis} onChange={setEst(y, 'basis')}>
            <option value="adjusted">{t('Adjusted (non-GAAP)')}</option><option value="gaap">GAAP</option><option value="unknown">{t('Not stated')}</option>
          </select>
        </div>
      </div>
    </fieldset>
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
        <div className={`field${bad === 'ltgPct' ? ' bad' : ''}`}><label htmlFor="lt-ltg">{t('Long-term EPS growth (%/year)')}</label><input id="lt-ltg" inputMode="decimal" value={f.ltgPct} onChange={set('ltgPct')} placeholder="35.14" /><p className="hint">{t('Seeking Alpha: EPS FWD Long Term Growth (3–5Y CAGR) (invest-summary@00:48–01:01).')}</p></div>
        <div className={`field${bad === 'waccPct' ? ' bad' : ''}`}><label htmlFor="lt-wacc">{t('WACC (%)')}</label><input id="lt-wacc" inputMode="decimal" value={f.waccPct} onChange={set('waccPct')} placeholder="10.17" /><p className="hint">{t('From a WACC site such as Alpha Spread or GuruFocus (invest-summary@01:09–01:26).')} {fallbackWaccPct != null && t('Empty: {x}% is used (an assumption).', { x: fallbackWaccPct })}</p></div>
        <div className={`field${bad === 'ttmEpsAdj' ? ' bad' : ''}`}><label htmlFor="lt-eps">{t('Adjusted EPS, last 12 months (optional)')}</label><input id="lt-eps" inputMode="decimal" value={f.ttmEpsAdj} onChange={set('ttmEpsAdj')} /><p className="hint">{t('Used only when there is no GAAP EPS yet.')}</p></div>
        <div className={`field${bad === 'multiple' ? ' bad' : ''}`}><label htmlFor="lt-mult">{t('Exit P/E (optional)')}</label><input id="lt-mult" inputMode="decimal" value={f.multiple} onChange={set('multiple')} /><p className="hint">{t('Empty: the middle of today’s and the forward P/E (invest-summary@01:31–01:52).')}</p></div>
        <div className={`field${bad === 'sector' ? ' bad' : ''}`}><label htmlFor="lt-sector">{t('Sector (override)')}</label><input id="lt-sector" value={f.sector} onChange={set('sector')} /></div>
        <div className={`field${bad === 'asOf' ? ' bad' : ''}`}><label htmlFor="lt-asof">{t('Figures taken on')}</label><input id="lt-asof" type="date" value={f.asOf} max={today} onChange={set('asOf')} /></div>
      </div>
      {est('fy1', t('EPS estimate, FY1'))}
      {est('fy2', t('EPS estimate, FY2 (optional)'))}
      <details className="lt-details">
        <summary>{t('Source links (shown, never fetched)')}</summary>
        <div className="lt-form-row">
          {URL_KEYS.map(k => (
            <div key={k} className={`field full${bad === `url_${k}` ? ' bad' : ''}`}><label htmlFor={`lt-url-${k}`}>{t(URL_TEXT[k])}</label><input id={`lt-url-${k}`} type="url" dir="ltr" value={f.urls[k]} onChange={setUrl(k)} placeholder="https://" /></div>
          ))}
        </div>
      </details>
      {!parsed.ok && <p className="hint warn">{t(parsed.error.key, parsed.error.vars)}</p>}
      {error && <p className="risk-note danger" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn" onClick={save} disabled={busy || !parsed.ok}>{t('Save inputs')}</button>
        {saved && <button type="button" className="btn secondary" onClick={remove} disabled={busy}>{t('Delete saved inputs')}</button>}
        <button type="button" className="btn secondary" disabled title={t('Coming later')}>{t('Gather with AI (paid)')}</button>
      </div>
      <p className="hint">{t('Gather with AI is coming later. Copy the figures from the analysis pages by hand meanwhile.')}</p>
    </article>
  )
}
