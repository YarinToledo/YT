import { useEffect, useRef, useState } from 'react'
import { useT } from '../../lib/i18n'
import { searchCompany, type CompanyHit } from '../../lib/research/api'
import { choiceOnSubmit, offerSymbol, type SearchChoice } from '../../lib/analyzeView'

/** What a pick returns: false = cancelled (the box keeps the query); otherwise the status line to show afterwards. */
export type ChooseResult = false | { status?: string } | void

/**
 * Company search by English name, Hebrew alias (e.g. "פלנטיר") or symbol, through the official company list
 * (Edge Function `research`; the aliases live in supabase/functions/_shared/sec.ts). Shared by /analyze and /research.
 * With `allowSymbol` the typed ticker can be chosen directly, so a symbol still works when the company list is
 * unavailable (demo mode, funds, non-SEC listings).
 */
export default function CompanySearch({ id, label, placeholder, idleStatus, loadingStatus, selectedLabel, initialQuery, allowSymbol = false, confirmChoice, onChoose }: {
  id: string
  /** English keys. */
  label: string
  placeholder: string
  idleStatus: string
  loadingStatus?: string
  /** Shown in the box after a pick or when the screen already has a company (not searched again). */
  selectedLabel?: string | null
  /** Searched once on mount (e.g. /research?s=NVDA). */
  initialQuery?: string | null
  allowSymbol?: boolean
  /** Asked before anything changes (e.g. "replace the current draft?"); false keeps everything as it was. */
  confirmChoice?(choice: SearchChoice): boolean
  onChoose(choice: SearchChoice): ChooseResult | Promise<ChooseResult>
}) {
  const t = useT()
  const [q, setQ] = useState(initialQuery ?? selectedLabel ?? '')
  const [hits, setHits] = useState<CompanyHit[]>([])
  const [status, setStatus] = useState<string>(idleStatus)
  const [busy, setBusy] = useState(false)
  // The trimmed text whose search settled (hits, none, or an error); a typed name is opened as a symbol only after it.
  const [searchedFor, setSearchedFor] = useState<string | null>(null)
  const seq = useRef(0)        // search requests
  const loadSeq = useRef(0)    // picks (separate, so a search can't cancel a load)
  const picked = useRef(initialQuery ? '' : selectedLabel ?? '') // label written into the box; not a new search

  // A company chosen elsewhere (a link, a peer, back/forward) shows in the box without a search.
  useEffect(() => {
    if (selectedLabel == null || selectedLabel === picked.current) return
    picked.current = selectedLabel
    setQ(selectedLabel); setHits([]); setStatus(idleStatus)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLabel])

  useEffect(() => {
    const query = q.trim()
    if (q === picked.current) return
    picked.current = ''
    if (!query) { setHits([]); setStatus(idleStatus); return }
    const n = ++seq.current
    const timer = window.setTimeout(() => {
      setStatus('Searching the official company list…')
      searchCompany(query)
        .then(r => { if (n !== seq.current) return; setHits(r); setSearchedFor(query); setStatus(r.length ? 'Select a company to fill in its data.' : allowSymbol ? 'No company found by that name. You can open the typed symbol.' : 'No company found. Try a symbol or an English name.') })
        .catch(e => { if (n === seq.current) { setHits([]); setSearchedFor(query); setStatus((e as Error).message) } })
    }, 400)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  async function choose(choice: SearchChoice) {
    if (confirmChoice && !confirmChoice(choice)) return
    seq.current++ // drop any search still in flight
    const n = ++loadSeq.current
    const label = choice.kind === 'company' ? `${choice.hit.name} · ${choice.hit.ticker}` : choice.symbol
    setBusy(true)
    if (loadingStatus) setStatus(loadingStatus)
    try {
      const r = await onChoose(choice)
      if (n !== loadSeq.current) return
      if (r === false) { setStatus(hits.length ? 'Select a company to fill in its data.' : idleStatus); return }
      picked.current = label
      setHits([]); setQ(label)
      setStatus(r?.status ?? idleStatus)
    } catch (e) {
      if (n === loadSeq.current) setStatus((e as Error).message)
    } finally { if (n === loadSeq.current) setBusy(false) }
  }

  // Only for text the user typed: a label written into the box after a pick is not offered again.
  const searchDone = searchedFor === q.trim()
  const direct = q !== picked.current ? offerSymbol(q, hits, allowSymbol, searchDone) : null
  const statusId = `${id}-status`
  return (
    <form className="company-search az-search" role="search" onSubmit={e => {
      e.preventDefault()
      const c = choiceOnSubmit(q, hits, allowSymbol, searchDone)
      if (c) choose(c)
      else if (hits.length > 0) setStatus('Select a company to fill in its data.')
      else if (q.trim() && !searchDone) setStatus('Searching the official company list…')
    }}>
      <div className="field">
        <label htmlFor={id}>{t(label)}</label>
        <input id={id} type="search" autoComplete="off" enterKeyHint="search" value={q} disabled={busy} placeholder={t(placeholder)}
          onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setHits([]) }} aria-describedby={statusId} />
        <div id={statusId} className="hint" role="status">{t(status)}</div>
      </div>
      {(hits.length > 0 || direct) && (
        <div className="company-results" role="listbox" aria-label={t('Company search results')}>
          {hits.map(h => (
            <button key={`${h.cik}-${h.ticker}`} type="button" role="option" aria-selected={false} className="company-option" onClick={() => choose({ kind: 'company', hit: h })}>
              <span><b dir="ltr">{h.ticker}</b><small>{h.exchange}</small></span>
              <span dir="auto">{h.name}</span>
            </button>
          ))}
          {direct && (
            <button type="button" role="option" aria-selected={false} className="company-option az-direct" onClick={() => choose({ kind: 'symbol', symbol: direct })}>
              <span><b dir="ltr">{direct}</b></span>
              <span>{t('Open by symbol')}</span>
            </button>
          )}
        </div>
      )}
    </form>
  )
}
