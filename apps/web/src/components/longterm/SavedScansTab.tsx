import { useCallback, useEffect, useState } from 'react'
import { isDemo, supabase } from '../../lib/data'
import { dateTime, signedPct } from '../../lib/format'
import { getLang, useT } from '../../lib/i18n'
import type { LtMsg } from '../../lib/ltApi'
import type { ScanRow } from '../../lib/ltScan'
import {
  deleteSavedScan, loadRunResults, loadSavedScans, loadScanRuns, runsView, SAVED_SCANS_MAX, SAVED_SCANS_MISSING_KEY,
  universeOf, type RunView, type SavedScan, type ScanDb,
} from '../../lib/ltSavedScans'
import type { LtCtx } from '../../pages/LongTerm'
import Term from '../Term'
import { RULE_TEXT, SCREEN_CLS, SCREEN_TEXT } from './StockTab'

const COUNT = '{n} of {max} saved scans'
const STOCKS = '{n} stocks'
const SECTOR = 'Sector: {s}'
const ALL = 'The whole long-term universe'
const ODD = 'Definition not readable'
const WEEKLY = 'Weekly'
const MANUAL = 'By hand'
const ASK = 'Delete the scan and its runs?'
const DELETE_FAILED = 'The scan could not be deleted: {msg}'
const EMPTY = 'No saved scans yet.'
const LOAD_FAILED = 'The saved scans could not be loaded: {msg}'
const RUNS_FAILED = 'The runs could not be loaded: {msg}'
const RESULTS_FAILED = 'The run could not be loaded: {msg}'
const DEMO = 'Fictional example scans, in this browser only.'
const RUNS = 'Runs'
const NO_RUNS = 'No runs yet.'
const NO_ROWS = 'No stocks in this run.'
const GATES = 'Gates {x} of {y}'
const NO_DATA = 'no data: {n}'
const PREF = 'Preferred {a} of {b}'
const PREF_NONE = 'Preferred: — (a gate fails)'
const AS_OF = 'Data as of {day}'
const AS_OF_NONE = 'Data date unknown'
const SINCE = 'Since the run before: gates {g}, preferred {s}'
const SINCE_MARGIN = 'margin {m}'
const WAS = 'Was: {status}'
const NOW_PASS = 'Now passes: {list}'
const NOW_FAIL = 'Now fails: {list}'
const RULES_CHANGED = 'Rules updated since the run before: no comparison.'
const FIRST = 'First run: nothing to compare with.'
const DROPPED = '{n} stored rows could not be read.'
const NOT_ADVICE = 'Rule check from the lessons, not a recommendation'

/** Every English key this tab shows (each has Hebrew in savedscans-he.ts). */
export const SAVED_SCANS_KEYS: readonly string[] = [COUNT, STOCKS, SECTOR, ALL, ODD, WEEKLY, MANUAL, ASK, DELETE_FAILED, EMPTY, LOAD_FAILED, RUNS_FAILED, RESULTS_FAILED,
  DEMO, RUNS, NO_RUNS, NO_ROWS, GATES, NO_DATA, PREF, PREF_NONE, AS_OF, AS_OF_NONE, SINCE, SINCE_MARGIN, WAS, NOW_PASS, NOW_FAIL,
  RULES_CHANGED, FIRST, DROPPED, NOT_ADVICE, SAVED_SCANS_MISSING_KEY, 'Saved scans']

/** In Hebrew a number sits in a left-to-right isolate, so a sign or a date cannot be reordered. */
const iso = (s: string | number) => (getLang() === 'he' ? `⁦${s}⁩` : String(s))
const signedInt = (n: number) => iso(n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0')

function universeText(t: ReturnType<typeof useT>, def: unknown): string {
  const u = universeOf(def)
  if (!u) return t(ODD)
  if (u.kind === 'tickers') return t(STOCKS, { n: iso(u.tickers.length) })
  if (u.kind === 'sector') return t(SECTOR, { s: u.sector })
  return t(ALL)
}

export function ScansList(p: {
  scans: SavedScan[]; selectedId: string | null; confirmId: string | null; busy: boolean
  onSelect(id: string): void; onAskDelete(id: string): void; onDelete(id: string): void; onCancel(): void
}) {
  const t = useT()
  return (
    <section className="lt-scans" aria-label={t('Saved scans')}>
      <p className="subtle lt-scans-count">{t(COUNT, { n: iso(p.scans.length), max: iso(SAVED_SCANS_MAX) })}</p>
      <ul className="lt-scans-list">
        {p.scans.map(s => (
          <li key={s.id} className={`card lt-scan-card${p.selectedId === s.id ? ' selected' : ''}`}>
            <button type="button" className="lt-scan-pick" aria-pressed={p.selectedId === s.id} onClick={() => p.onSelect(s.id)}>
              <b className="lt-scan-name">{s.name}</b>
              <span className="subtle">{universeText(t, s.def)}</span>
              <span className={`top10-chip ${s.schedule === 'weekly' ? 'ok' : 'muted'}`}>{t(s.schedule === 'weekly' ? WEEKLY : MANUAL)}</span>
            </button>
            {p.confirmId === s.id
              ? <span className="lt-scan-confirm" role="group">
                  <span>{t(ASK)}</span>
                  <button type="button" className="btn danger sm" disabled={p.busy} onClick={() => p.onDelete(s.id)}>{t('Delete')}</button>
                  <button type="button" className="btn secondary sm" disabled={p.busy} onClick={p.onCancel}>{t('Cancel')}</button>
                </span>
              : <button type="button" className="btn secondary sm" disabled={p.busy} onClick={() => p.onAskDelete(s.id)}>{t('Delete')}</button>}
          </li>
        ))}
      </ul>
    </section>
  )
}

/** What failed, and the database's message; the note words it once (qa on #125: no message inside another). */
export interface ScanError { kind: 'load' | 'runs' | 'results' | 'delete'; msg: string }
const FAILED: Record<ScanError['kind'], string> = { load: LOAD_FAILED, runs: RUNS_FAILED, results: RESULTS_FAILED, delete: DELETE_FAILED }

export function ScansNote({ missing, error, empty }: { missing: LtMsg | null; error: ScanError | null; empty: boolean }) {
  const t = useT()
  if (missing) return <p className="hint lt-scans-note">{t(missing.key, missing.vars)}</p>
  if (error) return <p className="risk-note danger" role="alert">{t(FAILED[error.kind], { msg: error.msg })}</p>
  return empty ? <p className="hint lt-scans-note">{t(EMPTY)}</p> : null
}

export function RunPicker({ runs, selectedId, onSelect }: { runs: RunView[]; selectedId: string | null; onSelect(id: string): void }) {
  const t = useT()
  if (!runs.length) return <p className="hint">{t(NO_RUNS)}</p>
  return (
    <div className="lt-scan-runs" role="group" aria-label={t(RUNS)}>
      {runs.map(r => (
        <button key={r.id} type="button" className={`chip${selectedId === r.id ? ' active' : ''}`} aria-pressed={selectedId === r.id} onClick={() => onSelect(r.id)}>
          {dateTime(r.ranAt)} · {t(r.source === 'weekly' ? WEEKLY : MANUAL)}
        </button>
      ))}
    </div>
  )
}

const ruleList = (t: ReturnType<typeof useT>, ids: string[]) => ids.map(id => t(RULE_TEXT[id] ?? id)).join(', ')

function Row({ r }: { r: ScanRow }) {
  const t = useT()
  const d = r.delta
  const toPass = d?.crossed.filter(c => c.to === 'pass').map(c => c.id) ?? []
  const toFail = d?.crossed.filter(c => c.to === 'fail').map(c => c.id) ?? []
  return (
    <li className="lt-scan-row">
      <div className="lt-scan-head">
        <span dir="ltr" className="lt-scan-ticker">{r.ticker}</span>
        <span className={`top10-chip ${SCREEN_CLS[r.status]}`}>{t(SCREEN_TEXT[r.status])}</span>
      </div>
      <div className="lt-scan-counts">
        <span>{t(GATES, { x: iso(r.gates.pass), y: iso(r.gates.total) })}{r.gates.noData.length > 0 && <> · {t(NO_DATA, { n: iso(r.gates.noData.length) })}</>}</span>
        <span>{r.score ? t(PREF, { a: iso(r.score.pass), b: iso(r.score.total) }) : t(PREF_NONE)}</span>
        <span><Term id="margin">{t('Margin')}</Term> {signedPct(r.marginMid == null ? null : r.marginMid / 100, 1)}</span>
        <span className="subtle">{r.dataAsOf ? t(AS_OF, { day: iso(r.dataAsOf) }) : t(AS_OF_NONE)}</span>
      </div>
      {d && <div className="lt-scan-delta subtle">
        <span>{t(SINCE, { g: signedInt(d.gates), s: d.score == null ? '—' : signedInt(d.score) })}{d.marginMid != null && <>, {t(SINCE_MARGIN, { m: signedPct(d.marginMid / 100, 1) })}</>}</span>
        {d.statusFrom && <span> · {t(WAS, { status: t(SCREEN_TEXT[d.statusFrom]) })}</span>}
        {toPass.length > 0 && <span> · {t(NOW_PASS, { list: ruleList(t, toPass) })}</span>}
        {toFail.length > 0 && <span> · {t(NOW_FAIL, { list: ruleList(t, toFail) })}</span>}
      </div>}
    </li>
  )
}

export function RunRows({ run, rows, dropped }: { run: RunView; rows: ScanRow[]; dropped: number }) {
  const t = useT()
  return (
    <div className="lt-scan-result">
      <p className="subtle">{t(NOT_ADVICE)}</p>
      {run.rulesChanged && <p className="hint">{t(RULES_CHANGED)}</p>}
      {run.first && <p className="hint">{t(FIRST)}</p>}
      {dropped > 0 && <p className="hint">{t(DROPPED, { n: iso(dropped) })}</p>}
      {rows.length ? <ul className="lt-scan-rows">{rows.map(r => <Row key={r.ticker} r={r} />)}</ul> : <p className="hint">{t(NO_ROWS)}</p>}
    </div>
  )
}

const db = (): ScanDb | null => (isDemo || !supabase ? null : supabase)

/** Saved scans (read and delete): the user's scans, their runs, and a run's rows. Creating, editing and running a scan
 * come next, with the scan_run mode of the long-term function. A run is a rule check from the lessons, not advice. */
export default function SavedScansTab({ ctx }: { ctx: LtCtx }) {
  const t = useT()
  const { today } = ctx
  const [scans, setScans] = useState<SavedScan[] | null>(null)
  const [missing, setMissing] = useState<LtMsg | null>(null)
  const [error, setError] = useState<ScanError | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [runs, setRuns] = useState<RunView[] | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const [result, setResult] = useState<{ rows: ScanRow[]; dropped: number } | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const r = await loadSavedScans(db(), today)
    setScans(r.scans); setMissing(r.missing); setError(r.error ? { kind: 'load', msg: r.error } : null)
    setSelected(cur => (cur && r.scans.some(s => s.id === cur) ? cur : r.scans[0]?.id ?? null))
  }, [today])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    setRuns(null); setRunId(null); setResult(null)
    if (!selected) return
    let live = true
    loadScanRuns(db(), selected, today).then(r => {
      if (!live) return
      if (r.missing || r.error) { setMissing(r.missing); setError(r.error ? { kind: 'runs', msg: r.error } : null); setRuns([]); return }
      const v = runsView(r.runs)
      setRuns(v); setRunId(v[0]?.id ?? null)
    })
    return () => { live = false }
  }, [selected, today])

  useEffect(() => {
    setResult(null)
    if (!selected || !runId) return
    let live = true
    loadRunResults(db(), selected, runId, today).then(r => {
      if (!live) return
      if (r.error) setError({ kind: 'results', msg: r.error })
      setResult({ rows: r.rows, dropped: r.dropped })
    })
    return () => { live = false }
  }, [selected, runId, today])

  const remove = async (id: string) => {
    setBusy(true)
    try { await deleteSavedScan(db(), id, today); setConfirmId(null); await load() } catch (e) {
      const err = e as Error & { vars?: Record<string, string> }
      setError({ kind: 'delete', msg: err.vars ? t(err.message, err.vars) : err.message })
    } finally { setBusy(false) }
  }

  if (!scans) return <p className="hint" aria-busy="true">{t('Loading…')}</p>
  const run = runs?.find(r => r.id === runId) ?? null
  return (
    <div className="stack lt-saved-scans">
      {ctx.demo && <p className="subtle">{t(DEMO)}</p>}
      <ScansNote missing={missing} error={error} empty={!scans.length} />
      {!missing && scans.length > 0 && <>
        <ScansList scans={scans} selectedId={selected} confirmId={confirmId} busy={busy} onSelect={setSelected}
          onAskDelete={setConfirmId} onDelete={remove} onCancel={() => setConfirmId(null)} />
        {selected && <article className="card">
          <h3 className="card-title">{t(RUNS)}</h3>
          {runs == null ? <p className="hint">{t('Loading…')}</p> : <RunPicker runs={runs} selectedId={runId} onSelect={setRunId} />}
          {run && (result ? <RunRows run={run} rows={result.rows} dropped={result.dropped} /> : <p className="hint">{t('Loading…')}</p>)}
        </article>}
      </>}
    </div>
  )
}
