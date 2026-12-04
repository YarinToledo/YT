import { describe, expect, it } from 'vitest'
import { etInstant } from './marketClock'
import {
  alertMessages, diffEvents, eodMessages, esc, FOOTER, MAX_UPDATES, MESSAGE_MAX, pctOfEntry, preopenMessages, type MessageContext, type SentAlert,
} from './planAlerts'
import { DEFAULT_PLAN_SETTINGS } from './planRisk'
import { makePlan, type DayPlanRow, type Plan } from './planTypes'

const DAY = '2026-12-02'
const S = DEFAULT_PLAN_SETTINGS
const at = (t: string) => etInstant(DAY, t)
const R: MessageContext = { riskUnit: 'pct', riskUsd: null, appUrl: 'https://app.example' }
const USD: MessageContext = { riskUnit: 'usd', riskUsd: 10, appUrl: null }

const gap = (symbol: string, entry = 13.51, over: Partial<Plan> = {}): Plan => makePlan({
  symbol, strategy: 'gap', side: 'long', entryDay: DAY, order: { type: 'STP', entry, limit: null, tif: 'DAY' },
  stop: entry - 0.52, target: entry + 1.04, targetR: 2, risk: 0.52, quality: 'A', armedAt: '09:35', exitBy: '15:55', ...over,
})
const row = (plans: Plan[], over: Partial<DayPlanRow> = {}): DayPlanRow => ({
  v: 1, symbol: plans[0]?.symbol ?? 'ABC', day: DAY, as_of: '09:40', delayed: false, halted: false, price: null, plans, ...over,
})
const sentOf = (evs: { key: string; event: string }[]): SentAlert[] => evs.map(e => ({ plan_key: e.key, event: e.event }))

describe('diffEvents', () => {
  it('sends a setup once: a rerun with the stored alerts gives no events', () => {
    const next = [row([gap('ABC')])]
    const first = diffEvents([], next, { day: DAY, now: at('09:41'), settings: S })
    expect(first.map(e => [e.key, e.event])).toEqual([['2026-12-02:gap:ABC:long:1', 'setup']])
    expect(diffEvents(next, next, { day: DAY, now: at('09:46'), settings: S, sent: sentOf(first) })).toEqual([])
  })

  it('no setup for near misses, forming plans or plans without a grade', () => {
    const next = [row([gap('ABC', 13.51, { status: 'near', quality: null }), gap('DEF', 9, { status: 'forming' }), gap('GHI', 9, { quality: null })])]
    expect(diffEvents([], next, { day: DAY, now: at('09:41'), settings: S })).toEqual([])
  })

  it('sends update:<entry> when a waiting plan moves, at most 3 times per plan', () => {
    let sent = sentOf(diffEvents([], [row([gap('ABC', 10)])], { day: DAY, now: at('09:41'), settings: S }))
    let prev = [row([gap('ABC', 10)])]
    const got: string[] = []
    for (const entry of [10.5, 11, 11.5, 12, 12.5]) {
      const next = [row([gap('ABC', entry)])]
      const evs = diffEvents(prev, next, { day: DAY, now: at('10:00'), settings: S, sent })
      got.push(...evs.map(e => e.event))
      sent = [...sent, ...sentOf(evs)]
      prev = next
    }
    expect(got).toEqual(['update:10.50', 'update:11.00', 'update:11.50'])
    expect(got.length).toBe(MAX_UPDATES)
  })

  it('a blocked setup sends only `limit`, once', () => {
    const p = gap('ABC', 13.51, { status: 'blocked' })
    const blocked = { ...p, track: { through: null, status: 'waiting' as const, stop: p.stop, target: p.target, risk: p.risk, fill: null, triggeredAt: null, exit: null, best: null, rMax: null, rNow: null, partial: null, sessionsHeld: 0, notes: [] } }
    const evs = diffEvents([], [row([blocked])], { day: DAY, now: at('10:00'), settings: { ...S, statusAlerts: true } })
    expect(evs.map(e => e.event)).toEqual(['limit'])
    expect(diffEvents([], [row([blocked])], { day: DAY, now: at('10:05'), settings: S, sent: sentOf(evs) })).toEqual([])
  })

  it('suppresses halted symbols, the last 30 minutes, Bollinger option 2 without a stop and SCM on delayed data', () => {
    const o = { day: DAY, settings: S }
    expect(diffEvents([], [row([gap('ABC')], { halted: true })], { ...o, now: at('10:00') })).toEqual([])
    expect(diffEvents([], [row([gap('ABC')])], { ...o, now: at('15:30') })).toEqual([])
    expect(diffEvents([], [row([gap('ABC')])], { ...o, now: at('15:29') })).toHaveLength(1)
    const boll2 = makePlan({ symbol: 'QQQ', strategy: 'boll2', side: 'long', entryDay: DAY, order: { type: 'LMT', entry: 400, limit: 400, tif: 'DAY' }, stop: null, target: null, risk: 4, quality: 'B' })
    expect(diffEvents([], [row([boll2])], { ...o, now: at('10:00') })).toEqual([])
    const scm = gap('SMOL', 4.75, { strategy: 'scm', key: `${DAY}:scm:SMOL:long:1` })
    expect(diffEvents([], [row([scm], { delayed: true })], { ...o, now: at('10:00') })).toEqual([])
    expect(diffEvents([], [row([scm], { delayed: true })], { ...o, settings: { ...S, muteFastWhenDelayed: false }, now: at('10:00') })).toHaveLength(1)
  })

  it('status events only with statusAlerts on, and only for plans whose setup went out', () => {
    const setup = diffEvents([], [row([gap('ABC')])], { day: DAY, now: at('09:41'), settings: S })
    const hit = gap('ABC', 13.51, { status: 'target', fill: { price: 13.51, day: DAY, time: '09:45' }, triggeredAt: '09:45', exit: { price: 14.55, day: DAY, time: '09:50', reason: 'target', r: 2 } })
    expect(diffEvents([], [row([hit])], { day: DAY, now: at('09:56'), settings: S, sent: sentOf(setup) })).toEqual([])
    const on = diffEvents([], [row([hit], { as_of: '09:55' })], { day: DAY, now: at('09:56'), settings: { ...S, statusAlerts: true }, sent: sentOf(setup) })
    expect(on.map(e => e.event)).toEqual(['target'])
    expect(diffEvents([], [row([hit])], { day: DAY, now: at('09:56'), settings: { ...S, statusAlerts: true } })).toEqual([])
  })

  it('marks events more than 10 minutes behind the data clock as late, and groups them in one catch-up section', () => {
    const late = diffEvents([], [row([gap('ABC')], { as_of: '11:00' }), row([gap('NEW', 20, { armedAt: '10:55' })], { as_of: '11:00' })], { day: DAY, now: at('11:16'), settings: S })
    expect(late.map(e => [e.symbol, e.late])).toEqual([['ABC', true], ['NEW', false]])
    const [msg] = alertMessages(late, DAY, R)
    expect(msg.indexOf('<b>NEW</b>')).toBeLessThan(msg.indexOf('השלמה'))
    expect(msg.indexOf('השלמה')).toBeLessThan(msg.indexOf('<b>ABC</b>'))
  })
})

describe('messages', () => {
  const evs = (rows: DayPlanRow[]) => diffEvents([], rows, { day: DAY, now: at('10:21'), settings: S })

  it('escapes HTML and carries the footer and the delay tag', () => {
    expect(esc('A<b>&"')).toBe('A&lt;b&gt;&amp;&quot;')
    const [msg] = alertMessages(evs([row([gap('A&B')], { delayed: true, as_of: '10:05' })]), DAY, R)
    expect(msg).toContain('<b>A&amp;B</b>')
    expect(msg).not.toContain('A&B<')
    expect(msg).toContain(FOOTER)
    expect(msg).toContain('לא המלצה')
    expect(msg).toContain('נתוני IBKR מתעכבים · נכון ל-10:05 ניו יורק / 17:05 ישראל')
    expect(msg).toContain('פקודת סטופ תתמלא מיד')
    expect(msg).toContain('https://app.example/plan')
  })

  it('shows share counts only for a dollar risk unit; otherwise R and a hint', () => {
    const e = evs([row([gap('ABC')])])
    expect(alertMessages(e, DAY, USD)[0]).toContain('כמות: 19 מניות לסיכון $10.00')
    const pct = alertMessages(e, DAY, R)[0]
    expect(pct).not.toContain('מניות לסיכון')
    expect(pct).toContain('1R = 0.52 למניה')
    expect(pct).toContain('יחידת סיכון ב-$')
    expect(pct).toContain('קנייה STP 13.51 · סטופ 12.99 (−3.8%) · יעד 2R 14.55 (+7.7%)')
    expect(pct).toContain('אם לא נגעו לא בסטופ ולא ביעד: הכלל מוכר במחיר שוק עד 15:55 ניו יורק / 22:55 ישראל')
  })

  it('40 events fit under 4,000 characters per message, every one of them sent, each message with the footer', () => {
    const rows = Array.from({ length: 40 }, (_, i) => row([gap(`S${String(i).padStart(3, '0')}X`, 10 + i, { side: i % 2 ? 'short' : 'long' })], { delayed: true }))
    const e = evs(rows)
    expect(e).toHaveLength(40)
    const msgs = alertMessages(e, DAY, USD)
    for (const m of msgs) {
      expect(m.length).toBeLessThanOrEqual(MESSAGE_MAX)
      expect(m).toContain(FOOTER)
    }
    for (const r of rows) expect(msgs.join('\n')).toContain(`<b>${r.symbol}</b>`)
    expect(msgs).toHaveLength(1)                     // one line per event once the full blocks need more than one message
  })

  it('the evening plan lists orders, held positions and watch rows; an empty one says zero is normal', () => {
    const next = '2026-12-03'
    const sc = makePlan({ symbol: 'SCSW', strategy: 'scSwing', side: 'long', entryDay: next, lastEntryDay: null, order: { type: 'STP LMT', entry: 3.38, limit: 3.45, tif: 'GTC' }, stop: 3.04, target: 4.4, targetR: 3, risk: 0.34, quality: 'A' })
    const da = makePlan({ symbol: 'DAFT', strategy: 'dayAfter', side: 'long', entryDay: next, status: 'forming', order: { type: 'STP', entry: 0, limit: null, tif: 'DAY' }, stop: null, target: null, risk: 0 })
    const [m] = preopenMessages([{ ...row([sc]), day: next }, { ...row([da]), day: next }], { scanDay: DAY, nextDay: next, ctx: R })
    expect(m).toContain('קנייה STP LMT 3.38, לימיט 3.45, GTC · סטופ 3.04 (−10.1%) · יעד 3R 4.40 (+30.2%)')
    expect(m).toContain('למעקב בפתיחה')
    expect(m).toContain('10:00 ניו יורק / 17:00 ישראל')
    expect(m).toContain(FOOTER)
    expect(preopenMessages([], { scanDay: DAY, nextDay: next, ctx: R })).toEqual([])
    expect(eodMessages([], next, R)).toEqual([])
  })

  it('shows the stop and target distance as percentages of the entry (APUS-like wide inside bar)', () => {
    const next = '2026-12-03'
    const ap = makePlan({ symbol: 'APUS', strategy: 'scSwing', side: 'long', entryDay: next, lastEntryDay: null, order: { type: 'STP LMT', entry: 4.59, limit: 4.68, tif: 'GTC' }, stop: 2.94, target: 9.54, targetR: 3, risk: 1.65, quality: 'B' })
    const [m] = preopenMessages([{ ...row([ap]), day: next }], { scanDay: DAY, nextDay: next, ctx: R })
    expect(m).toContain('סטופ 2.94 (−35.9%) · יעד 3R 9.54 (+107.8%)')
    const [a] = alertMessages([{ key: ap.key, event: 'setup', kind: 'setup', symbol: 'APUS', late: false, plan: ap, row: row([ap]) }], next, R)
    expect(a).toContain('סטופ 2.94 (−35.9%) · יעד 3R 9.54 (+107.8%)')
    expect(pctOfEntry(13, 10)).toBe(' (+30.0%)')
    expect(pctOfEntry(null, 10)).toBe('')
    expect(pctOfEntry(9, 0)).toBe('')
  })

  it('the end-of-day summary says it is not your fills', () => {
    const hit = gap('ABC', 13.51, { status: 'target', fill: { price: 13.51, day: DAY, time: '09:45' }, exit: { price: 14.55, day: DAY, time: '09:50', reason: 'target', r: 2 } })
    const [m] = eodMessages([row([hit])], DAY, R)
    expect(m).toContain('לא הביצועים שלך')
    expect(m).toContain('יעד (+2.00R)')
    expect(m).toContain('1 מתוך 1')
  })

  it('the summary labels orders still working at the close and hold-limit exits, and does not count open orders', () => {
    const sc = makePlan({ symbol: 'SWG', strategy: 'scSwing', side: 'long', entryDay: DAY, order: { type: 'STP LMT', entry: 20, limit: 20.4, tif: 'GTC' }, stop: 19, target: 23, targetR: 3, risk: 1, quality: 'A' })
    const held = makePlan({ ...sc, symbol: 'HLD', key: undefined, entryDay: '2026-11-25', status: 'eod', fill: { price: 20, day: '2026-11-25', time: null }, exit: { price: 21, day: DAY, time: '15:55', reason: 'hold', r: 1 } })
    const same = gap('STALE')
    const [m] = eodMessages([row([sc]), row([held]), row([same])], DAY, R)
    expect(m).not.toMatch(/: waiting/)
    expect(m).toContain('<b>SWG</b> · SC Swing ▲ לונג: פקודה פתוחה, עדיין לא התמלאה')
    expect(m).toContain('<b>HLD</b> · SC Swing ▲ לונג: נסגרה בסוף תקופת ההחזקה (+1.00R)')
    expect(m).toContain('<b>STALE</b> · גאפ ▲ לונג: לא עודכנה בסוף היום')
    expect(m).toContain('1 מתוך 1 פקודות היו מתמלאות. 2 עדיין בלי תוצאה סופית.')
    const holdEvent = diffEvents([], [row([held])], { day: DAY, now: at('16:10'), settings: { ...S, statusAlerts: true }, sent: [{ plan_key: held.key, event: 'setup' }] })
    expect(alertMessages(holdEvent, DAY, R)[0]).toContain('הייתה נסגרת בסוף תקופת ההחזקה')
  })

  it('status lines start with a right-to-left mark and give the fill time in New York and Israel', () => {
    const filled = gap('ABC', 13.5, { status: 'triggered', fill: { price: 13.5, day: DAY, time: '10:05' }, triggeredAt: '10:05' })
    const e = diffEvents([], [row([filled], { as_of: '10:05' })], { day: DAY, now: at('10:06'), settings: { ...S, statusAlerts: true }, sent: [{ plan_key: filled.key, event: 'setup' }] })
    const [m] = alertMessages(e, DAY, R)
    expect(m).toContain('\u200F• <b>ABC</b> · גאפ ▲ לונג: הפקודה של הכלל הייתה מתמלאת ב-13.50, 10:05 ניו יורק / 17:05 ישראל')
    const setup = alertMessages(diffEvents([], [row([filled], { as_of: '10:05' })], { day: DAY, now: at('10:06'), settings: S }), DAY, R)[0]
    expect(setup).toContain('כבר הייתה מתמלאת ב-13.50 (10:05 ניו יורק / 17:05 ישראל)')
  })

  it('uses the app’s words: short sale, delayed data, the side-aware market exit', () => {
    const [m] = alertMessages(evs([row([gap('SHT', 10, { side: 'short', stop: 10.52, target: 8.96 })], { delayed: true, as_of: '10:05' })]), DAY, R)
    expect(m).toContain('מכירה בשורט STP 10.00')
    expect(m).toContain('הכלל קונה בחזרה במחיר שוק עד 15:55')
    expect(m).toContain('נתוני IBKR מתעכבים')
    expect(m).not.toContain('מושהים')
  })

  it('a limit alert in compact mode still says the daily trade limit blocked it', () => {
    const rows = Array.from({ length: 20 }, (_, i) => row([gap(`G${String(i).padStart(2, '0')}`, 10 + i)]))
    const p = gap('BLK', 30, { status: 'blocked' })
    const blocked = { ...p, track: { through: null, status: 'waiting' as const, stop: p.stop, target: p.target, risk: p.risk, fill: null, triggeredAt: null, exit: null, best: null, rMax: null, rNow: null, partial: null, sessionsHeld: 0, notes: [] } }
    const e = diffEvents([], [...rows, row([blocked])], { day: DAY, now: at('10:21'), settings: S })
    const msgs = alertMessages(e, DAY, R)
    expect(msgs).toHaveLength(1)
    expect(msgs[0]).toContain('⛔ <b>BLK</b> · גאפ ▲ לונג: חסומה, מגבלת 2 עסקאות ביום מהשיעור')
  })

  it('more events than one message holds are split, every message under the limit with the footer', () => {
    const rows = Array.from({ length: 120 }, (_, i) => row([gap(`T${String(i).padStart(3, '0')}`, 10 + i)]))
    const e = diffEvents([], rows, { day: DAY, now: at('10:21'), settings: S })
    const msgs = alertMessages(e, DAY, R)
    expect(msgs.length).toBeGreaterThan(1)
    for (const m of msgs) { expect(m.length).toBeLessThanOrEqual(MESSAGE_MAX); expect(m).toContain(FOOTER) }
    for (const r of rows) expect(msgs.join('\n')).toContain(`<b>${r.symbol}</b>`)
  })
})
