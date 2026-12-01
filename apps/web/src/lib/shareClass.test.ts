import { describe, expect, it } from 'vitest'
import { appToIb, appToSec, companyKey, ibToApp, isSymbol, sameCompany, secToApp, toAppSymbol, wikiToApp } from './shareClass'
import { companyKey as top10Key, parseTop10 } from './top10'

describe('share classes and ticker spellings', () => {
  it('GOOG→GOOGL', () => {
    expect(companyKey('GOOG')).toBe('GOOGL')
    expect(companyKey('GOOGL')).toBe('GOOGL')
    expect(sameCompany('GOOG', 'googl')).toBe(true)
    expect(companyKey('AAPL')).toBe('AAPL')
  })

  it('BRK.B ↔ BRK-B ↔ "BRK B"', () => {
    expect(appToSec('BRK.B')).toBe('BRK-B')
    expect(secToApp('BRK-B')).toBe('BRK.B')
    expect(appToIb('BRK.B')).toBe('BRK B')
    expect(ibToApp('BRK B')).toBe('BRK.B')
    expect(wikiToApp(' brk.b[1] ')).toBe('BRK.B')
    expect(companyKey('BRK-B')).toBe('BRK.B')
    expect(companyKey('BRK B')).toBe('BRK.B')
    expect(companyKey('BRK.A')).toBe('BRK.B')
    expect(companyKey('BRK-A')).toBe('BRK.B')
    expect(appToSec('AAPL')).toBe('AAPL')
    expect(appToIb('BF.B')).toBe('BF B')
  })

  it('merges the other dual-class names and validates symbols', () => {
    expect(companyKey('FOX')).toBe('FOXA')
    expect(companyKey('NWS')).toBe('NWSA')
    expect(companyKey('BF-A')).toBe('BF.B')
    expect(toAppSymbol('lbrd/a')).toBe('LBRD.A')
    expect(isSymbol('BRK.B')).toBe(true)
    expect(isSymbol('brk.b')).toBe(false)
    expect(isSymbol('TOOLONGSYMBOL1')).toBe(false)
  })

  it('top10 re-exports the same companyKey', () => {
    expect(top10Key).toBe(companyKey)
    expect(parseTop10('GOOGL GOOG BRK.B BRK-A').symbols).toEqual(['GOOGL', 'BRK.B'])
  })
})
