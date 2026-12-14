import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { LangProvider } from '../../lib/i18n'
import { demoMetrics, demoScreen } from '../../lib/ltDemo'
import { RuleEvidence } from './StockTab'

const TODAY = '2026-12-21'
const metrics = demoMetrics(TODAY)
const rows = demoScreen(TODAY)

/** Each rule's result class (pass / fail / na / unknown) as rendered, in order. */
const results = (html: string) => [...html.matchAll(/class="lt-rule (\w+)"/g)].map(x => x[1])
const render = (s: string, withLc: boolean) => {
  const row = rows.find(r => r.s === s)!
  return renderToStaticMarkup(createElement(LangProvider, null, createElement(RuleEvidence, { row, draft: false, lc: withLc ? metrics[s].lc : undefined })))
}

describe('the life-cycle notes never change a rule result', () => {
  it.each(['TIDALC', 'ORBITL', 'CEDARH', 'PINNAC', 'SOLACE', 'MERIDP'])('%s: same results with and without the stage', s => {
    const a = render(s, false), b = render(s, true)
    expect(results(b)).toEqual(results(a))
    expect(results(a).length).toBeGreaterThan(0)
  })
  it('a staged company gets validity notes; financials and unknown get none', () => {
    expect(render('PINNAC', true)).toContain('lt-validity')
    expect(render('MERIDP', true)).not.toContain('lt-validity')
    expect(render('SOLACE', true)).not.toContain('lt-validity')
  })
})
