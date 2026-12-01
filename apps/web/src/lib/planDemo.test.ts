import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildDemoDay, DEMO_LABEL, DEMO_NAME, demoRows } from './planDemo'
import { toSections, type SectionId } from './sessionData'

const DAY = '2026-12-02'
const tag = (s: { plan: { symbol: string; strategy: string; side: string; status: string } }) => `${s.plan.symbol} ${s.plan.strategy} ${s.plan.side} ${s.plan.status}`

afterEach(() => { vi.unstubAllGlobals() })

describe('fictional demo day', () => {
  it('is labelled fictional and uses made-up DEMO symbols only', () => {
    const d = buildDemoDay(DAY)
    expect(d.fictional).toBe(true)
    expect(DEMO_LABEL).toMatch(/^Fictional demo day/)
    expect(d.rows.length).toBeGreaterThan(5)
    for (const r of d.rows) {
      expect(r.symbol).toMatch(/^DEMO[A-Z]$/)
      expect([r.name, r.sources]).toEqual([DEMO_NAME, ['DEMO']])
    }
    expect(d.result.plans.every(p => p.symbol.startsWith('DEMO'))).toBe(true)
  })

  it('fills every section of the page through the real engine', () => {
    const d = buildDemoDay(DAY)
    expect([d.day, d.asOf, d.result.phase, d.result.delayed]).toEqual([DAY, '13:40', 'open', true])
    const secs = toSections(d.result.rows, { day: d.day })
    const by = Object.fromEntries(secs.map(s => [s.id, s.items.map(tag)])) as Record<SectionId, string[]>
    for (const s of secs) expect(s.items.length, s.id).toBeGreaterThan(0)
    expect(by.now).toEqual(expect.arrayContaining(['DEMOS spring long triggered', 'DEMOB boll1 short waiting', 'DEMOR reversal long waiting']))
    expect(by.preopen).toEqual(expect.arrayContaining(['DEMOW scSwing long waiting', 'DEMOL boll2 long waiting']))
    expect(by.open).toContain('DEMOD dayAfter long waiting')
    expect(by.live).toContain('DEMOT spring short waiting')
    expect(by.closed).toEqual(expect.arrayContaining(['DEMOG gap long target', 'DEMOH gap short stopped', 'DEMOC scr long expired']))
    expect(by.near).toContain('DEMON gap long near')
  })

  it('shows the rule orders the page explains: SC Swing GTC, the Bollinger limit, the gap levels', () => {
    const plans = buildDemoDay(DAY).result.plans
    const sc = plans.find(p => p.strategy === 'scSwing')!
    expect([sc.order.type, sc.order.tif, sc.order.entry]).toEqual(['STP LMT', 'GTC', 5.31])
    const lim = plans.find(p => p.strategy === 'boll2' && p.side === 'long')!
    expect([lim.order.type, lim.stop]).toEqual(['LMT', null])
    const g = plans.find(p => p.symbol === 'DEMOG' && p.strategy === 'gap')!
    expect([g.order.entry, g.stop, g.target, g.exit?.reason, g.exit?.r]).toEqual([43.01, 42.49, 44.05, 'target', 2])
    const h = plans.find(p => p.symbol === 'DEMOH' && p.strategy === 'gap')!
    expect([h.side, h.order.entry, h.stop, h.exit?.reason]).toEqual(['short', 55.89, 56.51, 'stop'])
  })

  it('is deterministic', () => {
    expect(JSON.stringify(buildDemoDay(DAY))).toBe(JSON.stringify(buildDemoDay(DAY)))
  })

  it('never touches the network: no fetch, and it imports only pure lib modules', () => {
    const fetch = vi.fn(() => { throw new Error('network') })
    vi.stubGlobal('fetch', fetch)
    buildDemoDay(DAY)
    expect(fetch).not.toHaveBeenCalled()
    const src = readFileSync(new URL('./planDemo.ts', import.meta.url), 'utf8')
    const imports = [...src.matchAll(/from '([^']+)'/g)].map(m => m[1])
    expect(imports.every(m => /^\.\/(indicators|intraday|marketClock|planEngine|planRisk|planTypes)$/.test(m))).toBe(true)
    expect(src).not.toMatch(/Date\.now\(\)|new Date\(\)|localStorage|supabase/)
  })

  it('works on a half day (clock 12:40) and moves a closed day to the next session', () => {
    const half = buildDemoDay('2026-11-27')
    expect([half.day, half.asOf, half.result.session.early]).toEqual(['2026-11-27', '12:40', true])
    expect(half.result.plans.some(p => p.symbol === 'DEMOG' && p.status === 'target')).toBe(true)
    const xmas = buildDemoDay('2026-12-25')
    expect([xmas.day, xmas.asOf]).toEqual(['2026-12-28', '13:40'])
    expect(xmas.result.plans.length).toBeGreaterThan(5)
  })

  it('applies the daily trade limit like the live engine', () => {
    const d = buildDemoDay(DAY, { tradesToday: 2 })
    const waiting = d.result.plans.filter(p => p.status === 'waiting' && p.entryDay === DAY && p.strategy !== 'scSwing' && p.strategy !== 'boll2')
    expect(waiting).toEqual([])
    expect(d.result.plans.some(p => p.status === 'blocked')).toBe(true)
  })

  it('rows hold only bars up to the demo clock, plus the forming bar', () => {
    const rows = demoRows(DAY)
    for (const r of rows) {
      expect(r.m5[r.m5.length - 1].time).toBe('13:35')
      expect(r.m5Live?.time ?? '13:40').toBe('13:40')
    }
  })
})
