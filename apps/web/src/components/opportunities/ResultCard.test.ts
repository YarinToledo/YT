/** Rendered markup of the result card and the scan empty states (UX review §7 step 3). */
import { createElement as h, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => { (globalThis as Record<string, unknown>).localStorage = { getItem: () => 'en', setItem: () => {}, removeItem: () => {} } })

const { LangProvider } = await import('../../lib/i18n')
const { freshness, checksStatus } = await import('../../lib/resultView')
const { default: ResultCard } = await import('./ResultCard')
const { default: EmptyStateScan } = await import('./EmptyStateScan')

const render = (el: ReactElement) => renderToStaticMarkup(h(MemoryRouter, null, h(LangProvider, null, el)))
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/[⁦-⁩]/g, '').replace(/\s+/g, ' ')
const now = Date.UTC(2026, 11, 2, 21, 30)
const base = { symbol: 'ABC', name: 'Abc Corp', status: checksStatus([{ pass: true }]), reason: 'Gap up', sentAt: null, freshness: freshness('2026-12-02', now) }

describe('ResultCard', () => {
  it('shows the computed scenario only with valid levels, worded as a scenario', () => {
    const withLevels = text(render(h(ResultCard, { ...base, scenario: { entry: 10, stop: 9, target: 13 }, rr: 3 })))
    expect(withLevels).toContain('Scenario computed by the strategy rules')
    expect(withLevels).toContain('Not an order and not a recommendation')
    expect(withLevels).toContain('$10.00')
    const without = text(render(h(ResultCard, { ...base, scenario: null, noScenario: 'Levels are set on the day.' })))
    expect(without).not.toContain('Scenario computed')
    expect(without).toContain('Levels are set on the day.')
  })
  it('says the send time is unknown instead of showing a time', () => {
    const out = text(render(h(ResultCard, { ...base, scenario: null })))
    expect(out).toContain('Send time unknown')
    expect(out).toContain('Data of session 02.12.2026')
    expect(out).toContain('Latest closed session')
    const unknown = text(render(h(ResultCard, { ...base, scenario: null, freshness: freshness(null, now) })))
    expect(unknown).toContain('Data time unknown')
  })
  it("labels today's unfinished bar as such, never as the latest closed session (review S3-5)", () => {
    const during = Date.UTC(2026, 11, 2, 16, 0) // 11:00 ET
    const html = render(h(ResultCard, { ...base, scenario: null, freshness: freshness('2026-12-02', during) }))
    expect(html).toContain('res-fresh open')
    expect(text(html)).toContain('! Includes today’s unfinished session')
    expect(text(html)).not.toContain('Latest closed session')
  })
  it('keeps the rest under Details', () => {
    const html = render(h(ResultCard, { ...base, scenario: null, details: h('p', null, 'checks here') }))
    expect(html).toMatch(/<details class="res-details"><summary>Details<\/summary>.*checks here/)
  })
})

describe('EmptyStateScan', () => {
  it('three different messages, and the CLI hint only inside the technical disclosure', () => {
    const f = freshness('2026-12-01', now)
    const notRun = render(h(EmptyStateScan, { kind: 'not-run', freshness: f, notRunText: 'Arrives after the close.', technical: h('code', null, 'python worker.py --daily-scan') }))
    expect(text(notRun)).toContain('The scan has not run yet')
    expect(notRun).toMatch(/<details class="res-tech"><summary>Technical details<\/summary>.*python worker\.py/)
    expect(text(render(h(EmptyStateScan, { kind: 'stale', freshness: f })))).toContain('one newer session has closed since')
    expect(text(render(h(EmptyStateScan, { kind: 'no-matches', freshness: f })))).toContain('Zero matches is a normal result')
    expect(text(render(h(EmptyStateScan, { kind: 'missing', freshness: f, missing: { n: 2, m: 9 } })))).toContain('2 of 9 symbols came back without price history')
  })
})

describe('wording in the owned files', () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
  it.each(['../../pages/Scanner.tsx', '../../pages/HotStocks.tsx', '../StrategyScanCard.tsx'])('%s has no grade, score or best-first wording and no CLI in a t() message', rel => {
    const src = read(rel)
    expect(src).not.toMatch(/t\('[^']*(python|worker\.py)[^']*'/)
    expect(src).not.toMatch(/'Score'|best first|'Enter long'|Grade/)
  })
})
