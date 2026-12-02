import { describe, expect, it } from 'vitest'
import { navSection, PRIMARY } from './navSection'

describe('navSection (NAV-2)', () => {
  it('primary pages mark themselves, in the order the user chose', () => {
    expect(PRIMARY).toEqual(['/', '/plan', '/long-term', '/opportunities', '/analyze'])
    for (const p of PRIMARY) expect(navSection(p)).toBe(p)
    expect(navSection('/plan/')).toBe('/plan')
  })
  it('the old watch, scanner and hot URLs mark "Opportunities & watch"', () => {
    for (const p of ['/watch', '/scanner', '/hot']) expect(navSection(p)).toBe('/opportunities')
  })
  it('every secondary page marks "More"', () => {
    for (const p of ['/more', '/settings', '/journal', '/positions', '/analytics', '/risk', '/agents', '/research']) expect(navSection(p)).toBe('/more')
  })
})
