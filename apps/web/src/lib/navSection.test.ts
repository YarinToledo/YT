import { describe, expect, it } from 'vitest'
import { isPortfolioView, navSection, PORTFOLIO, PRIMARY, workspacePage } from './navSection'

describe('focused workspace navigation', () => {
  it('keeps the same six destinations in every main navigation', () => {
    expect(PRIMARY.map(link => link.to)).toEqual(['/', '/plan', '/journal', '/analyze', PORTFOLIO, '/more'])
  })

  it('keeps direct tool links under their workflow', () => {
    for (const path of ['/plan/', '/opportunities', '/watch', '/scanner', '/hot', '/risk']) {
      expect(navSection(path)).toBe('/plan')
    }
    for (const path of ['/analyze', '/research', '/agents']) expect(navSection(path)).toBe('/analyze')
    for (const path of ['/positions', '/long-term', '/analytics']) expect(navSection(path)).toBe(PORTFOLIO)
    for (const path of ['/settings', '/more']) expect(navSection(path)).toBe('/more')
    expect(navSection('/journal')).toBe('/journal')
    expect(workspacePage('/scanner/')).toBe('/opportunities')
  })

  it('distinguishes the dashboard from portfolio and trade handoffs', () => {
    expect(navSection('/')).toBe('/')
    expect(navSection('/', '#workspace')).toBe('/')
    expect(navSection('/', '#portfolio-detail')).toBe(PORTFOLIO)
    expect(navSection('/', '#holdings')).toBe(PORTFOLIO)
    expect(navSection('/', '#open-positions')).toBe(PORTFOLIO)
    expect(navSection('/', '', '?symbol=PLTR')).toBe(PORTFOLIO)
    expect(navSection('/', '', '?buy=PLTR&price=184')).toBe(PORTFOLIO)
    expect(isPortfolioView('', '?other=PLTR')).toBe(false)
  })
})
