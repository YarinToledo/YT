import { readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { LangProvider, translate } from '../lib/i18n'
import { demoRunResults, demoRuns, demoScans, runsView, SAVED_SCANS_MIGRATION, SAVED_SCANS_MISSING_KEY, type KV, type SavedScan } from '../lib/ltSavedScans'
import type { ScanRow } from '../lib/ltScan'
import { LT_TABS } from '../pages/LongTerm'
import { RunPicker, RunRows, SAVED_SCANS_KEYS, ScansList, ScansNote } from './longterm/SavedScansTab'

const TODAY = '2026-12-15'
const kv = (): KV => { const m = new Map<string, string>(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v) } } }
const scans = demoScans(TODAY, kv())
const weekly = runsView(demoRuns(scans[0].id, TODAY))
const latest = demoRunResults(scans[0].id, weekly[0].id, TODAY)
const noDataRow: ScanRow = {
  ticker: 'SOLACE', status: 'data', gates: { pass: 1, total: 4, passed: ['cap'], failed: [], noData: ['value', 'analysts', 'articles'] },
  score: { pass: 1, total: 7, noData: [], na: [] }, marginMid: null, dataAsOf: null,
}
const en = (el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangProvider, null, el))
const noop = () => {}
const list = (x: Partial<Parameters<typeof ScansList>[0]> = {}) => h(ScansList, { scans, selectedId: scans[0].id, confirmId: null, busy: false, onSelect: noop, onAskDelete: noop, onDelete: noop, onCancel: noop, ...x })

describe('saved scans tab: the list', () => {
  it('each scan with its universe and schedule, the count of the 20, and a delete button', () => {
    const out = en(list())
    expect(out).toContain('2 of 20 saved scans')
    expect(out).toContain('Demo companies')
    expect(out).toContain('4 stocks')
    expect(out).toContain('Sector: Information Technology')
    expect(out).toContain('Weekly')
    expect(out).toContain('By hand')
    expect(out.match(/>Delete</g)?.length).toBe(2)
    expect(out).toContain('aria-pressed="true"')
    // No create or edit in this version (they come with #121).
    expect(out).not.toMatch(/New scan|Edit/)
  })
  it('delete asks first, and says the runs go with it', () => {
    const out = en(list({ confirmId: scans[1].id }))
    expect(out).toContain('Delete the scan and its runs?')
    expect(out).toContain('>Cancel<')
    // Only the scan being deleted asks; the other keeps its plain delete button (qa on #125).
    expect(out.split('Delete the scan and its runs?').length - 1).toBe(1)
    expect(out.match(/>Delete</g)?.length).toBe(2)
    expect(en(list())).not.toContain('Delete the scan and its runs?')
  })
  it('a definition it cannot read is named so, not guessed', () => {
    const odd: SavedScan = { ...scans[0], id: 'x', def: { universe: { kind: 'after_filing' } } }
    expect(en(list({ scans: [odd] }))).toContain('Definition not readable')
  })
  it('no scans, tables missing, or an error: one plain line each', () => {
    expect(en(h(ScansNote, { missing: null, error: null, empty: true }))).toContain('No saved scans yet.')
    const miss = en(h(ScansNote, { missing: { key: SAVED_SCANS_MISSING_KEY, vars: { file: SAVED_SCANS_MIGRATION } }, error: null, empty: true }))
    expect(miss).toContain(`Saved scans are not in the database yet (migration ${SAVED_SCANS_MIGRATION}).`)
    expect(miss).not.toContain('No saved scans yet.')
    expect(en(h(ScansNote, { missing: null, error: { kind: 'load', msg: 'permission denied' }, empty: true }))).toContain('The saved scans could not be loaded: permission denied')
  })
  it('each error says once what failed, never wrapped in another (qa on #125)', () => {
    const note = (kind: 'load' | 'runs' | 'results' | 'delete') => en(h(ScansNote, { missing: null, error: { kind, msg: 'boom' }, empty: false }))
    expect(note('runs')).toContain('The runs could not be loaded: boom')
    expect(note('results')).toContain('The run could not be loaded: boom')
    const del = note('delete')
    expect(del).toContain('The scan could not be deleted: boom')
    for (const out of [note('runs'), note('results'), del]) expect(out).not.toContain('The saved scans could not be loaded')
    for (const out of [note('load'), note('runs'), note('results'), del]) expect(out.match(/could not be/g)?.length).toBe(1)
  })
})

describe('saved scans tab: the runs', () => {
  it('the runs, newest first, with how each ran', () => {
    const out = en(h(RunPicker, { runs: weekly, selectedId: weekly[0].id, onSelect: noop }))
    expect(out.match(/<button/g)?.length).toBe(3)
    expect(out).toContain('Weekly')
  })
  it('a row: gates X of Y, preferred A of B, the mid margin as a term, the data date and the change since the run before', () => {
    const out = en(h(RunRows, { run: weekly[0], rows: latest, dropped: 0 }))
    expect(out).toContain('<span dir="ltr" class="lt-scan-ticker">ORBITL</span>')
    expect(out).toContain('Gates 4 of 4')
    expect(out).toContain('Preferred 13 of 13')
    expect(out).toContain('<span class="term">Margin<button type="button" class="term-q"')
    expect(out).toContain('Data as of 2026-10-30')
    expect(out).toContain('Since the run before: gates 0, preferred 0')
  })
  it('CEDARH: a gate fails, so no preferred count; the status it had, and the gate that crossed', () => {
    const out = en(h(RunRows, { run: weekly[0], rows: latest.filter(r => r.ticker === 'CEDARH'), dropped: 0 }))
    expect(out).toContain('Gates 3 of 4')
    expect(out).toContain('Preferred: — (a gate fails)')
    expect(out).toContain('Was: Passes')
    expect(out).toContain('Now fails: Course calculator margin')
    expect(out).toContain('Fails a gate')
  })
  it('the change since the run before carries its sign: + up, − (U+2212) down (qa on #125)', () => {
    const moved: ScanRow = { ...noDataRow, ticker: 'MOVED', delta: { gates: 1, score: -2, marginMid: null, crossed: [] } }
    const out = en(h(RunRows, { run: weekly[0], rows: [moved], dropped: 0 }))
    expect(out).toContain('Since the run before: gates +1, preferred \u22122')
    expect(out).not.toContain('preferred -2')
  })
  it('gates with no data are counted apart; an unknown margin and data date say so', () => {
    const out = en(h(RunRows, { run: weekly[2], rows: [noDataRow], dropped: 0 }))
    expect(out).toContain('Gates 1 of 4 · no data: 3')
    expect(out).toContain('Data date unknown')
    expect(out).toContain('First run: nothing to compare with.')
  })
  it('a run on other rules than the run before: said once, and no change per row', () => {
    const out = en(h(RunRows, { run: weekly[1], rows: demoRunResults(scans[0].id, weekly[1].id, TODAY), dropped: 2 }))
    expect(out).toContain('Rules updated since the run before: no comparison.')
    expect(out).not.toContain('Since the run before:')
    expect(out).toContain('2 stored rows could not be read.')
    expect(out).toContain('Rule check from the lessons, not a recommendation')
  })
})

describe('saved scans tab: Hebrew', () => {
  it('every text has Hebrew', () => {
    for (const k of SAVED_SCANS_KEYS) expect(translate('he', k), k).not.toBe(k)
    expect(translate('he', 'Saved scans')).toBe('סריקות שמורות')
  })
  it('rendered in Hebrew: every number in a left-to-right isolate', async () => {
    vi.stubGlobal('localStorage', { getItem: () => 'he', setItem: () => {} })
    vi.resetModules()
    const i18n = await import('../lib/i18n')
    const tab = await import('./longterm/SavedScansTab')
    const out = renderToStaticMarkup(h(i18n.LangProvider, null, h('div', null,
      h(tab.ScansList, { scans, selectedId: null, confirmId: null, busy: false, onSelect: noop, onAskDelete: noop, onDelete: noop, onCancel: noop }),
      h(tab.RunRows, { run: weekly[0], rows: [...latest, noDataRow], dropped: 0 }))))
    vi.unstubAllGlobals()
    expect(out).toContain('⁦2⁩ מתוך ⁦20⁩ סריקות שמורות')
    expect(out).toContain('⁦4⁩ מניות')
    expect(out).toContain('חובה ⁦4⁩ מתוך ⁦4⁩')
    expect(out).toContain('רצוי ⁦13⁩ מתוך ⁦13⁩')
    expect(out).toContain('חובה ⁦1⁩ מתוך ⁦4⁩ · בלי נתונים: ⁦3⁩')
    expect(out).toContain('הנתונים מ־⁦2026-10-30⁩')
    expect(out).toContain('⁦+55.9%⁩')
    expect(out).toContain('מאז הריצה הקודמת: חובה ⁦0⁩, רצוי ⁦0⁩')
    expect(out).toContain('נכשל עכשיו:')
  })
})

describe('saved scans tab: on the long-term page', () => {
  it('a tab of its own, after Top 10', () => {
    expect(LT_TABS).toContain('scans')
    expect(LT_TABS.indexOf('scans')).toBe(LT_TABS.indexOf('top10') + 1)
    const page = readFileSync(new URL('../pages/LongTerm.tsx', import.meta.url), 'utf8')
    expect(page).toContain("scans: 'Saved scans'")
    expect(page).toContain("{tab === 'scans' && <SavedScansTab ctx={ctx} />}")
  })
})
