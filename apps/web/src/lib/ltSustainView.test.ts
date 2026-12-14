import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LangProvider, translate } from './i18n'
import { LT_CRITERIA_V2 } from './ltCriteria'
import { demoInputs, demoMetrics } from './ltDemo'
import { screenAll } from './ltRules'
import { SUSTAIN_KEYS, sustainNotes, sustainProp } from './ltSustainView'
import type { LtSustain } from './ltTypes'
import SustainNote from '../components/longterm/SustainNote'

const gs = (o: Partial<LtSustain>): LtSustain => ({ v: 1, roe: 0.2, roeBasis: 'start', payout: 0.4, gSust: 0.12, gSustBB: 0.08, gSustMax: null, div: 'reported', divBasis: 'ttm', fyEnd: null, why: null, ...o })
const keys = (s: LtSustain, y: string | null = null) => sustainNotes(s, y).map(n => n.key)

describe('sustainNotes: why the number is what it is (damodaran-additions-spec §א)', () => {
  it('a dividend reported as 0 in FY0 after a paying year: "stopped in FY{y} (reported 0)", with the year', () => {
    const n = sustainNotes(gs({ div: 'stopped', divBasis: 'fy0', payout: 0, gSust: 0.2 }), '2025')
    expect(n).toContainEqual({ key: 'The dividend stopped in FY{y} (reported 0).', vars: { y: '2025' } })
  })
  it('the same without a known year says "the latest fiscal year", and never invents one', () => {
    expect(keys(gs({ div: 'stopped', divBasis: 'fy0', payout: 0 }))).toContain('The dividend stopped in the latest fiscal year (reported 0).')
  })
  it('no dividend line in the last two years but an older one paid: "paid before", 0 assumed (not "stopped?", not "reported 0")', () => {
    const k = keys(gs({ div: 'stopped', divBasis: null, payout: 0 }))
    expect(k).toContain('No dividend in the last two years (paid before); 0 assumed.')
    expect(translate('he', 'No dividend in the last two years (paid before); 0 assumed.')).toBe('לא שולם דיבידנד בשנתיים האחרונות (שולם בעבר); הונח 0.')
    expect(k.join()).not.toContain('stopped?')
    expect(k.join()).not.toContain('reported 0')
  })
  it('no dividend in FY0 and FY−1, an older year paid: with the year, "no dividend since FY{y−1} at least", never "stopped in FY"', () => {
    const n = sustainNotes(gs({ div: 'stopped', divBasis: null, payout: 0 }), '2025')
    expect(n).toContainEqual({ key: 'No dividend since FY{y} at least (paid before); 0 assumed.', vars: { y: '2024' } })
    expect(n.map(x => x.key).join()).not.toContain('stopped in')
  })
  it('the TTM reported 0 after a paying year: "stopped (reported 0)", with no year even when one is known', () => {
    const n = sustainNotes(gs({ div: 'stopped', divBasis: 'ttm', payout: 0 }), '2025')
    expect(n).toEqual([{ key: 'The dividend stopped (reported 0).' }])
  })
  it('divBasis fy0 with a paid dividend: "by FY{y}", the TTM has no full dividend line', () => {
    expect(sustainNotes(gs({ divBasis: 'fy0' }), '2025')).toContainEqual({ key: 'By FY{y}: the TTM has no full dividend line.', vars: { y: '2025' } })
    expect(keys(gs({ divBasis: 'fy0' }))).toContain('By the latest fiscal year: the TTM has no full dividend line.')
  })
  it('missing equity, non-positive earnings or equity, missing dividend: each says why there is no number', () => {
    expect(keys(gs({ why: 'missing_equity', roe: null, payout: null, gSust: null, gSustBB: null }))).toContain('Missing equity data for the period: not computed.')
    expect(keys(gs({ why: 'non_positive', roe: null, payout: null, gSust: null, gSustBB: null }))).toContain('Not defined: earnings or equity are not positive.')
    expect(keys(gs({ why: 'missing_div', div: 'missing', payout: null, gSust: null, gSustBB: null }))).toContain('The dividend for the latest year is missing.')
  })
  it('every reported value is 0: "reported 0 dividend"', () => {
    expect(keys(gs({ div: 'reported_zero', payout: 0, gSust: 0.2 }))).toContain('Reported 0 dividend.')
  })
  it('no dividend tag at all: not assumed 0, the check uses ROE as an upper bound', () => {
    expect(keys(gs({ div: 'missing', why: 'no_div_tag', payout: null, gSust: null, gSustBB: null, gSustMax: 0.2 })))
      .toContain('Dividend unknown (no tag in the SEC filings): checked against an upper bound, ROE.')
  })
  it('ROE on end-of-period equity is marked', () => {
    expect(keys(gs({ roeBasis: 'end' }))).toContain('ROE on end-of-period equity.')
  })
  it('a plain TTM row needs no note', () => {
    expect(sustainNotes(gs({}), null)).toEqual([])
  })
})

describe('sustainProp: the fiscal year from gs.fyEnd (#65)', () => {
  it('FY0 ending 2025-12-31 is FY2025; a 52/53-week year ending 2026-01-03 is FY2025 too', () => {
    expect(sustainProp(gs({ div: 'stopped', divBasis: 'fy0', fyEnd: '2025-12-31' }))).toEqual({ gs: expect.anything(), fyYear: '2025' })
    expect(sustainProp(gs({ divBasis: 'fy0', fyEnd: '2026-01-03' }))?.fyYear).toBe('2025')
  })
  it('no fyEnd: no year; no gs: nothing', () => {
    expect(sustainProp(gs({}))?.fyYear).toBeNull()
    expect(sustainProp(undefined)).toBeNull()
  })
  it('the stopped-on-FY0 text gets the year end to end', () => {
    const p = sustainProp(gs({ div: 'stopped', divBasis: 'fy0', payout: 0, fyEnd: '2025-12-31' }))!
    expect(sustainNotes(p.gs, p.fyYear)).toContainEqual({ key: 'The dividend stopped in FY{y} (reported 0).', vars: { y: '2025' } })
  })
  it('missing equity reads as a gap in the data, in Hebrew too', () => {
    expect(translate('he', 'Missing equity data for the period: not computed.')).toBe('חסר נתון הון לתקופה: לא חושב.')
  })
})

describe('SustainNote', () => {
  const html = (s: LtSustain, g: number | null, y: string | null = null) =>
    renderToStaticMarkup(createElement(LangProvider, null, createElement(SustainNote, { gs: s, g, fyYear: y }))).replace(/[⁦-⁩]/g, '')
  it('shows gSust = (1 − payout) × ROE and the buyback line', () => {
    const h = html(gs({}), 0.1)
    expect(h).toContain('12.0% = (1 − 40.0%) × 20.0%')
    expect(h).toContain('8.0%')
    expect(h).not.toContain('lt-sust-warn')
  })
  it('g above gSust + 2 points: the warning; 13.9% is still within', () => {
    expect(html(gs({}), 0.15)).toContain('lt-sust-warn')
    expect(html(gs({}), 0.139)).not.toContain('lt-sust-warn')
  })
  it('no dividend tag: the bound line, and the warning only above ROE + 2 points', () => {
    const s = gs({ div: 'missing', why: 'no_div_tag', payout: null, gSust: null, gSustBB: null, gSustMax: 0.2 })
    expect(html(s, 0.21)).toContain('at most 20.0% (upper bound: ROE)')
    expect(html(s, 0.21)).not.toContain('lt-sust-warn')
    expect(html(s, 0.23)).toContain('lt-sust-warn')
    expect(html(s, 0.23)).toContain('upper bound')
  })
  it('JPM (qa): no dividend tag, gSustMax 18.32%, g 25%: the bound line and the warning', () => {
    const h = html(gs({ div: 'missing', why: 'no_div_tag', roe: 0.1832, payout: null, gSust: null, gSustBB: null, gSustMax: 0.1832 }), 0.25)
    expect(h).toContain('at most 18.3% (upper bound: ROE)')
    expect(h).toContain('Dividend unknown (no tag in the SEC filings)')
    expect(h).toContain('lt-sust-warn')
  })
  it('stopped in FY0 shows the year', () => {
    expect(html(gs({ div: 'stopped', divBasis: 'fy0', payout: 0, gSust: 0.2, gSustBB: 0.2 }), 0.1, '2025')).toContain('The dividend stopped in FY2025 (reported 0).')
  })
  it('missing equity: no number, the reason instead', () => {
    const h = html(gs({ why: 'missing_equity', roe: null, payout: null, gSust: null, gSustBB: null }), 0.3)
    expect(h).toContain('Missing equity data for the period: not computed.')
    expect(h).not.toContain('lt-sust-warn')
  })
  it('no gs (rows stored before #56): nothing', () => {
    expect(renderToStaticMarkup(createElement(LangProvider, null, createElement(SustainNote, { gs: null, g: 0.1, fyYear: null })))).toBe('')
  })
  it('every text has Hebrew', () => {
    const v = { y: '2025', g: '1%', s: '1%', p: '1%', r: '1%', b: '1%' }
    for (const k of SUSTAIN_KEYS) expect(translate('he', k, v), k).not.toBe(translate('en', k, v))
  })
})

describe('information only: the rule screen matches main', () => {
  it('RuleResult[] for every demo stock (snapshot written on origin/main 218fcbe before this change)', () => {
    const today = '2026-12-21'
    expect(screenAll(Object.values(demoMetrics(today)), LT_CRITERIA_V2, demoInputs(today), { today }).map(r => [r.s, r.rules])).toMatchSnapshot()
  })
})
