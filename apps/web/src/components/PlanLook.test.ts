import { readFileSync } from 'node:fs'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// Redesign ג2, today's plan (/plan): the same glass and neon as /today, the levels in mono, and the day's trade
// allowance as a bar at the top, as on the /today hero. Only inside the app shell, never on home.
const css = readFileSync(new URL('../redesign-shell.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const SCOPE = '.ttt-shell:not(.ttt-home-shell)'

/** The bodies of the rules (top level, or inside @media `media`) whose selector list holds `sel` in the scope. */
function bodies(sel: string, media: string | null = null): string {
  const out: string[] = []
  const walk = (chunk: string, m: string | null) => {
    let i = 0
    while (i < chunk.length) {
      const open = chunk.indexOf('{', i)
      if (open < 0) break
      const head = chunk.slice(i, open).trim()
      let depth = 1, j = open + 1
      while (depth && j < chunk.length) { if (chunk[j] === '{') depth++; else if (chunk[j] === '}') depth--; j++ }
      const body = chunk.slice(open + 1, j - 1)
      if (head.startsWith('@media')) walk(body, head)
      else if (m === media && head.split(',').map(s => s.trim()).includes(`${SCOPE} ${sel}`)) out.push(body)
      i = j
    }
  }
  walk(css, null)
  return out.join('\n')
}
const GLOW = /box-shadow:[^;]*0 0 \d+px #[0-9a-f]{6,8}/

describe('today\'s plan in the glass of /today (redesign ג2)', () => {
  it('the session bar, the risk tiles, the sections and the rows are glass with a lit rim', () => {
    for (const sel of ['.plan-sessionbar', '.plan-strip-item', '.plan-row']) {
      const b = bodies(sel)
      expect(b, sel).toMatch(/border:\s*1px solid #[0-9a-f]{8}/)
      expect(b, sel).toMatch(/border-radius:\s*1[4-8]px/)
      expect(b, sel).toMatch(/background:\s*linear-gradient\(/)
      expect(b, sel).toMatch(GLOW)
    }
  })
  it('every row on the same glass: no zebra stripe from the old sheet', () => {
    expect(bodies('.plan-row:nth-child(even)')).toMatch(/background:\s*linear-gradient\(/)
  })
  it('a triggered row is lit green; the "act now" section keeps a lit rim, not the old gold bar', () => {
    expect(bodies('.plan-row.triggered')).toMatch(/border-color:\s*#[0-9a-f]{6,8}/)
    expect(bodies('.plan-row.triggered')).toMatch(GLOW)
    expect(bodies('.plan-section.now')).toMatch(/border-inline-start:\s*1px solid/)
  })
  it('entry, stop and target in mono, like every number on /today', () => {
    expect(bodies('.plan-tiles b')).toMatch(/font-family:\s*var\(--font-mono\)/)
    expect(bodies('.plan-strip-item b')).toMatch(/font-family:\s*var\(--font-mono\)/)
  })
  it('on a phone the tabs wrap onto a second line, so the current tab is never cut at the edge', () => {
    const phone = bodies('.workspace-context-nav', '@media (max-width: 760px)')
    expect(phone).toMatch(/flex-wrap:\s*wrap/)
    expect(phone).not.toMatch(/overflow-x:\s*auto/)
  })
})

vi.mock('../lib/store', () => ({ useStore: () => ({ settings: { risk_per_trade_pct: 1.5, min_reward_risk: 1.5 }, usage: { openCount: 0 } }) }))
vi.mock('./PositionsTable', () => ({ openBlockReason: () => null }))

describe('the risk strip: the day\'s trades as a bar at the top of the plan', () => {
  const render = async (n: number) => {
    const { LangProvider } = await import('../lib/i18n')
    const { default: Strip } = await import('./PlanRiskStrip')
    return renderToStaticMarkup(h(LangProvider, null, h(Strip, { budget: { unit: 'pct', riskUsd: 50 } as never, tradesToday: n, planSettings: { commissionUsd: 1 } as never, onOpenSettings: () => {} })))
  }
  it('fills by the trades opened out of the lesson\'s 2, and never past the end', async () => {
    expect(await render(0)).toContain('<span class="dash-progress-bar"><i style="width:0%"></i></span>')
    expect(await render(1)).toContain('<span class="dash-progress-bar"><i style="width:50%"></i></span>')
    expect(await render(3)).toContain('<span class="dash-progress-bar"><i style="width:100%"></i></span>')
  })
})
