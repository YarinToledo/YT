import { describe, expect, it } from 'vitest'
import { demoInputs, demoMetrics } from './ltDemo'
import { LT_CRITERIA_V1, LT_CRITERIA_V2, upgradeV1, type LtCriteria } from './ltCriteria'
import { buildDigest, DIGEST_FOOTER, DIGEST_MAX, digestDrop, digestTrim, nextDigestLast, top10Reminder } from './ltDigest'
import { screenAll } from './ltRules'
import { marketDrop, trimCheck } from './ltTrack'
import type { DigestInput, ScreenRow } from './ltTypes'
import { MARKET_DROP_WINDOW_DAYS } from './ltTypes'
import { addDays } from './ltApi'

const TODAY = '2026-12-21'
const rows = (): ScreenRow[] => screenAll(Object.values(demoMetrics(TODAY)), LT_CRITERIA_V2, demoInputs(TODAY), { today: TODAY, sessionAge: () => 0 })
const base = (patch: Partial<DigestInput> = {}): DigestInput => {
  const r = rows()
  return {
    etDay: TODAY, israelTime: '21:00', rows: r, held: [r[0].s, r[r.length - 1].s, 'NOPE'], last: null,
    top10: top10Reminder(TODAY), freshness: { universe: 1520, facts: 1490, priceDay: '2026-12-18', metricsRanAt: '2026-12-19T02:00:00.000Z' },
    link: 'https://app.example/long-term', ...patch,
  }
}
const withV2 = (patch: (c: LtCriteria) => void): LtCriteria => { const c = structuredClone(LT_CRITERIA_V2); patch(c); return c }

/** English and Hebrew verbs of buying, selling, adding and trimming, in any common form or with a one-letter prefix. */
const ADVICE_EN = /\b(buy|buys|buying|sell|sells|selling|purchase|add|adding|trim|trimming|accumulate|exit now)\b/i
const ADVICE_HE = new Set(['קנה', 'קנו', 'לקנות', 'קונים', 'תקנה', 'קנייה', 'קניה', 'מכור', 'מכרו', 'למכור', 'מוכרים', 'תמכור', 'מכירה',
  'הוסף', 'הוסיפו', 'להוסיף', 'קצץ', 'קצצו', 'לקצץ', 'קיצוץ', 'לממש', 'מממשים', 'צמצם', 'לצמצם'])
function adviceWords(text: string): string[] {
  const found: string[] = []
  if (ADVICE_EN.test(text.replace(/<[^>]+>/g, ' '))) found.push(String(text.match(ADVICE_EN)?.[0]))
  for (const w of text.replace(/<[^>]+>/g, ' ').split(/[^֐-׿]+/)) {
    if (!w) continue
    if (ADVICE_HE.has(w) || (w.length > 3 && 'וּהלשבכמ'.includes(w[0]) && ADVICE_HE.has(w.slice(1)))) found.push(w)
  }
  return found
}

describe('ltDigest.buildDigest (spec §3.14)', () => {
  it('<4000 chars, footer present, link and dates shown', () => {
    const text = buildDigest(base())
    expect(text.length).toBeLessThan(DIGEST_MAX)
    expect(text.endsWith(DIGEST_FOOTER)).toBe(true)
    expect(text).toContain('https://app.example/long-term')
    expect(text).toContain(TODAY)
    expect(text).toContain('21:00')
  })

  it('stays under 4000 chars with a very long screen and keeps the footer', () => {
    const r = rows()
    const many: ScreenRow[] = Array.from({ length: 1500 }, (_, i) => ({ ...r[0], s: `S${String(i).padStart(4, '0')}`, status: 'pass' }))
    const held = many.slice(0, 400).map(x => x.s)
    const last = { day: '2026-12-12', passes: Array.from({ length: 300 }, (_, i) => `Z${i}`), status: Object.fromEntries(held.map(s => [s, 'fail' as const])) }
    const text = buildDigest(base({ rows: many, held, last }))
    expect(text.length).toBeLessThan(DIGEST_MAX)
    expect(text.endsWith(DIGEST_FOOTER)).toBe(true)
  })

  it('uses the same ltRules rows as the browser: passes counted, held names with failing gates listed', () => {
    const i = base()
    const text = buildDigest(i)
    const passes = i.rows.filter(r => r.status === 'pass').length
    expect(text).toContain(`עומדות בכללים: ‎${passes}‎`)
    const failing = i.rows.find(r => r.s === i.held[1])!
    if (failing.rules.some(x => x.mode === 'gate' && x.st === 'fail')) expect(text).toContain(`<b>${failing.s}</b>`)
    expect(text).toContain('<b>NOPE</b>: אין נתונים')
  })

  it('new and dropped passes against digest_last, and held status changes', () => {
    const i = base()
    const pass = i.rows.filter(r => r.status === 'pass').map(r => r.s)
    const held = i.held[0]
    const last = { day: '2026-12-12', passes: ['GONE', ...pass.slice(1)], status: { [held]: i.rows[0].status === 'pass' ? 'fail' as const : 'pass' as const } }
    const text = buildDigest({ ...i, last })
    expect(text).toContain('יצאו מהרשימה: GONE')
    if (pass[0]) expect(text).toContain(`חדשות ברשימה: ${pass[0]}`)
    expect(text).toContain(`<b>${held}</b>: `)
    expect(text).toContain('←')
  })

  it('no buy/sell verbs in any string, including every item-13 line', () => {
    const c = withV2(x => { x.review.trim.minGainPct = 50 })
    const i = base({
      last: { day: '2026-12-12', passes: ['GONE'], status: {} },
      options: [
        { s: 'MU', label: 'CALL 130 2028-06-16', pnlPct: -52, daysToExpiry: 400, itm: false },
        { s: 'AMZN', label: 'CALL 130 2027-01-15', pnlPct: 12, daysToExpiry: 25, itm: true },
      ],
      marketDrop: { index: 'QQQ', dropPct: 23, steps: 2, stepsLast: 1, stepPct: 10 },
      trim: [{ s: 'NVDA', gainPct: 140, pe: 56.26 }],
    })
    const text = buildDigest(i, c)
    expect(text).toContain('האם השתנה משהו מהותי בחברה?')
    expect(text).toContain('lesson5-options@1:51:54–1:52:30')
    expect(text).toContain('ימים לפקיעה, בתוך הכסף')
    expect(text).toContain('נחצתה מדרגה ‎2‎')
    expect(text).toContain('<b>NVDA</b>: P/E')
    expect(text).toContain('Top 10')
    expect(adviceWords(text)).toEqual([])
    expect(adviceWords(buildDigest(base()))).toEqual([])
    // the checker itself finds advice verbs
    expect(adviceWords('כדאי לקנות עכשיו')).toEqual(['לקנות'])
    expect(adviceWords('time to sell')).toEqual(['sell'])
  })

  it('item 13 lines only when their condition is met and the rule is on', () => {
    const i = base({
      options: [{ s: 'GCT', label: 'CALL', pnlPct: -21.6, daysToExpiry: 201, itm: true }],
      marketDrop: { index: 'QQQ', dropPct: 23, steps: 2, stepsLast: 2, stepPct: 10 },
    })
    const text = buildDigest(i)
    expect(text).not.toContain('אופציות')
    expect(text).not.toContain('ירידת שוק')
    // a stored version-1 row keeps its meaning: the new review rules are off
    const v1 = upgradeV1(LT_CRITERIA_V1)
    const off = buildDigest({ ...i, marketDrop: { ...i.marketDrop!, stepsLast: 0 }, trim: [{ s: 'NVDA', gainPct: 140, pe: 56 }] }, v1)
    expect(off).not.toContain('ירידת שוק')
    expect(off).not.toContain('NVDA')
  })
})

describe('digest inputs (same formulas as the app)', () => {
  it('top-10 reminder from 14 days before the first session of the year', () => {
    expect(top10Reminder('2026-12-21')).toEqual({ firstSession: '2027-01-04', daysLeft: 14 })
    expect(top10Reminder('2026-12-20')).toBeNull()
    expect(top10Reminder('2027-01-02')).toEqual({ firstSession: '2027-01-04', daysLeft: 2 })
    expect(top10Reminder('2027-01-04')).toEqual({ firstSession: '2027-01-04', daysLeft: 0 })
    expect(top10Reminder('2027-03-01')).toBeNull()
  })

  it('drop steps at −23% match ltTrack.marketDrop: 2 at 10%', () => {
    const closes = { '2026-11-02': 100, '2026-11-20': 90, '2026-12-18': 77 }
    const a = LT_CRITERIA_V2.review.addOnDrop
    const d = digestDrop(closes, a, '2026-12-21', 1)!
    const t = marketDrop({ QQQ: closes }, a, '2026-12-21')!
    expect(d.steps).toBe(t.stepsAtMin)
    expect(d.steps).toBe(2)
    expect(d.dropPct).toBeCloseTo(t.dropPct, 9)
    expect(d.stepsLast).toBe(1)
    expect(digestDrop(closes, a, '2026-12-21', null)!.stepsLast).toBe(2)
    expect(digestDrop({ '2026-12-18': 77, '2026-12-22': 50 }, a, '2026-12-21', 0)!.dropPct).toBe(0)
    expect(digestDrop(closes, { ...a, mode: 'off' }, '2026-12-21', 0)).toBeNull()
    expect(digestDrop({}, a, '2026-12-21', 0)).toBeNull()
  })

  it('drop: the high comes from the same 5-year window as the Review card', () => {
    const a = LT_CRITERIA_V2.review.addOnDrop
    const closes = { '2020-06-01': 200, '2026-01-02': 100, '2026-12-18': 85 }
    const d = digestDrop(closes, a, '2026-12-21', 0)!
    const t = marketDrop({ QQQ: Object.fromEntries(Object.entries(closes).filter(([day]) => day >= addDays('2026-12-21', -MARKET_DROP_WINDOW_DAYS))) }, a, '2026-12-21')!
    expect(d.dropPct).toBeCloseTo(15, 9)
    expect(d.dropPct).toBeCloseTo(t.dropPct, 9)
    expect(d.steps).toBe(1)
  })

  it('drop with the rule on and no closes of the index: an unknown line, never silence', () => {
    const c = withV2(x => { x.review.addOnDrop.index = 'VOO' })
    const text = buildDigest(base({ marketDrop: null }), c)
    expect(text).toContain('VOO: אין שערי סגירה, בדיקת ירידת השוק לא הוכרעה')
    expect(buildDigest(base({ marketDrop: null }), upgradeV1(LT_CRITERIA_V1))).not.toContain('אין שערי סגירה')
    expect(buildDigest(base(), c)).not.toContain('אין שערי סגירה')
  })

  it('trim list matches ltTrack.trimCheck both = true, and stays empty with no gain number taught', () => {
    const held = [
      { s: 'NVDA', cost: 1000, value: 2400, pe: 56.26 },
      { s: 'META', cost: 1000, value: 2400, pe: 29 },
      { s: 'LOSS', cost: 1000, value: 900, pe: 80 },
      { s: 'NOPE', cost: 1000, value: null, pe: 80 },
    ]
    const t = { ...LT_CRITERIA_V2.review.trim, minGainPct: 50 }
    const got = digestTrim(held, t).map(x => x.s)
    expect(got).toEqual(held.filter(h => trimCheck(h, t)?.both === true).map(h => h.s))
    expect(got).toEqual(['NVDA'])
    expect(digestTrim(held, LT_CRITERIA_V2.review.trim)).toEqual([])
    expect(held.every(h => trimCheck(h, LT_CRITERIA_V2.review.trim)?.both !== true)).toBe(true)
  })

  it('digest_last keeps passes and the status of passes, near misses and held names', () => {
    const i = base()
    const last = nextDigestLast(i)
    expect(last.day).toBe(TODAY)
    expect(last.passes).toEqual(i.rows.filter(r => r.status === 'pass').map(r => r.s).sort())
    for (const r of i.rows) {
      if (r.status === 'pass' || r.status === 'near' || i.held.includes(r.s)) expect(last.status[r.s]).toBe(r.status)
      else expect(last.status[r.s]).toBeUndefined()
    }
  })
})
