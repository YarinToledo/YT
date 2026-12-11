import { useEffect, useId, useState } from 'react'
import { supabase } from '../../lib/data'
import { useLang } from '../../lib/i18n'
import { thesisKeys, validTicker, type ThesisReport } from '../../../../../supabase/functions/_shared/thesis'
import './researchThesis.css'

type Locale = 'he' | 'en'
type Company = { ticker: string; cik: string | null }
type Version = { id: string; created_at: string; report: ThesisReport }
const questions = [
  ['Why this business and why now?', 'למה העסק הזה ולמה עכשיו?'],
  ['What would justify the valuation?', 'מה מצדיק את השווי?'],
  ['What might prove us wrong?', 'מה יכול להפוך את ההשקעה לטעות?'],
  ['What would change our mind?', 'מה ישנה את דעתנו?'],
]
const official = (url: string) => /^https:\/\/(?:www\.sec\.gov\/Archives\/edgar\/data\/|data\.sec\.gov\/api\/xbrl\/companyfacts\/CIK[0-9]{10}\.json$)/.test(url)

export default function ResearchThesis(props: Company) {
  const { lang } = useLang()
  return (['he', 'en'] as const).map(locale => (
    <div key={locale} hidden={locale !== lang} className="ttt-thesis-language">
      <ThesisEditor {...props} lang={locale} active={locale === lang} />
    </div>
  ))
}

function ThesisEditor({ ticker, cik, lang, active }: Company & { lang: Locale; active: boolean }) {
  const id = useId()
  const [visited, setVisited] = useState(active)
  useEffect(() => { if (active) setVisited(true) }, [active])
  const t = (en: string, he: string) => lang === 'he' ? he : en
  const [versions, setVersions] = useState<Version[]>([])
  const [report, setReport] = useState<ThesisReport | null>(null)
  const [mode, setMode] = useState<'loading' | 'idle' | 'creating' | 'saving'>('loading')
  const [dirty, setDirty] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState(false)
  const sb = supabase

  useEffect(() => {
    if (!visited) return
    if (!sb || !validTicker(ticker)) { setMode('idle'); return }
    let active = true
    sb.from('research_theses').select('id,created_at,report').eq('ticker', ticker).eq('report->>lang', lang).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20)
      .then(({data, error}) => {
        if (!active) return
        if (error) { setNotice('load'); setError(true) }
        else { setVersions(data ?? []); setReport(data?.[0]?.report ?? null) }
        setMode('idle')
      })
    return () => { active = false }
  }, [sb, ticker, lang, visited])

  if (!visited || !sb || !validTicker(ticker)) return null

  const message: Record<string, [string, string]> = {
    load: ['Saved versions could not be loaded.', 'לא ניתן היה לטעון גרסאות שמורות.'],
    create: ['Could not build a sourced draft. Your previous draft was kept.', 'לא ניתן היה לבנות טיוטה מבוססת מקורות. הטיוטה הקודמת נשמרה.'],
    quota: ['The daily research limit was reached. Try again tomorrow.', 'מכסת המחקר היומית הסתיימה. אפשר לנסות שוב מחר.'],
    save: ['This version was not saved. The draft is still open.', 'הגרסה לא נשמרה. הטיוטה עדיין פתוחה.'],
    saved: ['New private version saved. Earlier versions were kept.', 'גרסה פרטית חדשה נשמרה. הגרסאות הקודמות נשמרו.'],
  }

  async function generate() {
    if (!sb || !cik || mode !== 'idle') return
    if (dirty && !window.confirm(t('Replace the unsaved text on screen? Saved versions will not change.', 'להחליף את הטקסט שלא נשמר? גרסאות שמורות לא ישתנו.'))) return
    setMode('creating'); setNotice(''); setError(false)
    try {
      const { data, error } = await sb.functions.invoke<ThesisReport>('research-thesis', { body: { cik, ticker, lang } })
      if (error || !data || data.ticker !== ticker || data.lang !== lang || !data.sections || !Array.isArray(data.sources)) {
        const status = (error as { context?: Response } | null)?.context?.status
        setNotice(status === 429 ? 'quota' : 'create'); setError(true)
      } else { setReport(data); setDirty(true) }
    } catch { setNotice('create'); setError(true) }
    finally { setMode('idle') }
  }

  async function save() {
    if (!sb || !report || report.lang !== lang || mode !== 'idle') return
    setMode('saving'); setNotice(''); setError(false)
    try {
      const { data, error } = await sb.from('research_theses').insert({ ticker, report }).select('id,created_at,report').single()
      if (error || !data) throw error || new Error('No saved version')
      setVersions(v => [data, ...v].slice(0, 20)); setDirty(false); setNotice('saved')
    } catch { setNotice('save'); setError(true) }
    finally { setMode('idle') }
  }

  return <article className="card ttt-thesis">
    <div className="card-head">
      <div><h2 className="card-title">{t('Investment thesis', 'תזת השקעה')} · <bdi>{ticker}</bdi></h2>
        <div className="subtle">{t('Editable AI draft based on SEC reports. Check the evidence. Not a buy or sell recommendation.', 'טיוטת AI לעריכה, על בסיס דיווחי SEC. בדוק את המקורות. לא המלצת קנייה או מכירה.')}</div>
      </div>
    </div>
    <div className="ttt-thesis-controls">
      <button type="button" className="btn primary" onClick={generate} disabled={!cik || mode !== 'idle'}>{mode === 'creating' ? t('Reading official filings…', 'קורא דיווחים רשמיים…') : t('Build thesis', 'בנה תזה')}</button>
      {report && <button type="button" className="btn secondary" onClick={save} disabled={!dirty || mode !== 'idle'}>{t('Save new version', 'שמור גרסה חדשה')}</button>}
      {report && <button type="button" className="btn secondary" disabled={mode !== 'idle'} onClick={() => {
        document.body.classList.add('ttt-thesis-print')
        try { window.print() } finally { document.body.classList.remove('ttt-thesis-print') }
      }}>{t('Print / save as PDF', 'הדפסה / שמירה כ־PDF')}</button>}
      {versions.length > 0 && <label>{t('Saved versions', 'גרסאות שמורות')} <select value="" disabled={mode !== 'idle'} onChange={e => {
        const old = versions.find(v => v.id === e.target.value)
        if (old && (!dirty || window.confirm(t('Discard unsaved changes?', 'לוותר על השינויים שלא נשמרו?')))) { setReport(old.report); setDirty(false); setNotice(''); setError(false) }
      }}>
        <option value="">{t('Select saved version', 'בחר גרסה שמורה')}</option>
        {versions.map(v => <option key={v.id} value={v.id}>{new Date(v.created_at).toLocaleString(lang === 'he' ? 'he-IL' : 'en-US')}</option>)}
      </select></label>}
    </div>
    <div className="subtle">{t('Reports are saved in the language in which they were created. Switch the site language to see the other versions.', 'כל דוח נשמר בשפה שבה נוצר. כדי לראות גרסאות בשפה השנייה, החלף את שפת האתר.')}</div>
    {!cik && <div className="subtle">{t('Select a verified company using the search above to build a new thesis.', 'כדי לבנות תזה חדשה, בחר חברה מאומתת דרך החיפוש למעלה.')}</div>}
    {notice && <div role={error ? 'alert' : 'status'} className={error ? 'negative' : 'subtle'}>{t(...message[notice])}</div>}
    {dirty && <div className="subtle">{t('Unsaved draft. Save before switching companies.', 'טיוטה שלא נשמרה. שמור לפני מעבר לחברה אחרת.')}</div>}
    {report?.kind === 'sec' && <div role="status" className="subtle">{t('AI synthesis is unavailable. This is a basic SEC-sourced draft, not an AI analysis.', 'סיכום ה־AI אינו זמין כרגע. זו טיוטת בסיס מנתוני ה־SEC, לא ניתוח AI.')}</div>}
    {report && <div className="ttt-thesis-paper" lang={lang} dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <div className="ttt-thesis-print-title"><h1>TTT · <bdi>{ticker}</bdi> · {t('Investment thesis', 'תזת השקעה')}</h1><p>{report.kind === 'sec' ? t('Basic SEC-sourced draft, without AI synthesis.', 'טיוטת בסיס מדיווחי SEC, ללא סיכום AI.') : t('Draft based on SEC filings. Not a buy or sell recommendation.', 'טיוטה על בסיס דיווחי SEC. לא המלצת קנייה או מכירה.')}</p></div>
      <p className="subtle">{t('Research generated on', 'מועד הכנת המחקר')}: <bdi>{report.createdAt.slice(0,10)}</bdi></p>
      {thesisKeys.map((k,i) => <section key={k} className="field">
        <label htmlFor={id+'-ttt-thesis-'+k}>{t(questions[i][0], questions[i][1])}</label>
        <textarea id={id+'-ttt-thesis-'+k} disabled={mode !== 'idle'} rows={5} maxLength={2800} value={report.sections[k].text} onChange={e => {
          const value = e.target.value
          setReport(previous => previous ? { ...previous, sections: { ...previous.sections, [k]: {...previous.sections[k], text: value} } } : previous)
          setDirty(true); setNotice('')
        }} />
        <div className="ttt-thesis-print-text">{report.sections[k].text}</div>
        <ul className="ttt-thesis-sources">{report.sources.filter(s => report.sections[k].sources.includes(s.id) && official(s.url)).map(s =>
          <li key={s.id}><a href={s.url} target="_blank" rel="noreferrer" dir="ltr">SEC · {s.title}{s.filed ? ' · ' + s.filed : ''}</a></li>)}</ul>
      </section>)}
    </div>}
  </article>
}
