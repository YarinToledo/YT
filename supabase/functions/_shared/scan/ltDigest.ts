// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** The weekly long-term Telegram digest (final spec v1 §3.14, invest3-merged §7 item 13).
 * Pure (synced to Deno, used by the long-term function's `digest` mode): the caller passes the ET day, the Israel time
 * and the rows it screened with ltRules (the same code as the browser). No clock, storage or network.
 * Every line is a rule check from the course lessons with its citation, never advice: no buy/sell/add/trim verbs and no
 * targets of our own. A = assumption. */
import type { LtCriteria } from './ltCriteria.ts'
import { LT_CRITERIA_V2 } from './ltCriteria.ts'
import type { DigestInput, DigestLast, ScreenRow, ScreenStatus } from './ltTypes.ts'
import { MARKET_DROP_WINDOW_DAYS } from './ltTypes.ts'
import { firstSessionOfYear } from './marketClock.ts'

/** Telegram allows 4096 characters; the digest stays under this (spec §3.14). */
export const DIGEST_MAX = 4000
export const DIGEST_FOOTER = 'בדיקת כללים מהשיעורים, לא המלצה'
/** The Top-10 reminder starts this many days before the first session of the year (spec §3.14). */
export const TOP10_REMIND_DAYS = 14
/** Names listed per section before "+N more". */
export const DIGEST_LIST_MAX = 15

export const STATUS_HE: Record<ScreenStatus, string> = { pass: 'עומדת בכללים', near: 'חסר צעד אחד', data: 'חסרים נתונים', fail: 'לא עומדת בכללים' }
/** Short Hebrew names of the gate rules (ltRules ids); others show the id. */
const RULE_HE: Record<string, string> = {
  cap: 'שווי שוק', capPreferred: 'שווי שוק מועדף', profit: 'רווחיות', prof: 'ציון רווחיות', growth: 'ציון צמיחה', val: 'ציון תמחור',
  sector: 'מול הסקטור', netMargin: 'שולי רווח נקי', ltg: 'צמיחה ארוכת טווח', peg: 'PEG', fwd: 'P/E עתידי', fwdPath: 'מסלול P/E עתידי',
  peVsSector: 'P/E מול הסקטור', gaapGap: 'פער GAAP', debt: 'חוב', ocfNi: 'תזרים מול רווח', current: 'יחס שוטף', quick: 'יחס מהיר',
  trend: 'מגמה', value: 'שווי הוגן', secondWay: 'הדרך השנייה', analysts: 'אנליסטים', coverage: 'כיסוי אנליסטים', articles: 'כתבות',
  thesis: 'תזה וסיכונים', riskFlags: 'סיכונים', chart: 'גרף',
}
const SRC = {
  digest: 'lt spec §3.14',
  loss: 'lesson5-options@1:51:54–1:52:30',
  expiry: 'lesson5-options@0:21:38–0:21:49; lesson5-options@1:36:39–1:36:46',
  drop: 'invest-workshop-2@1:54:15–1:54:34',
  trim: 'invest-workshop-2@1:48:52–1:50:12',
  top10: 'top10@04:06–04:37',
} as const

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** Numbers keep their sign and order inside Hebrew text. */
const ltr = (s: string) => `‎${s}‎`
const pct = (x: number, d = 1) => ltr(`${x > 0 ? '+' : ''}${x.toFixed(d)}%`)
const cite = (src: string) => `<i>(${esc(src)})</i>`
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const dayNum = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000

/** "A, B, C +4" with at most DIGEST_LIST_MAX names. */
function names(list: string[]): string {
  const shown = list.slice(0, DIGEST_LIST_MAX).map(esc).join(', ')
  return list.length > DIGEST_LIST_MAX ? `${shown} ${ltr(`+${list.length - DIGEST_LIST_MAX}`)}` : shown
}

const failedGates = (r: ScreenRow) => r.rules.filter(x => x.mode === 'gate' && x.st === 'fail').map(x => RULE_HE[x.id] ?? x.id)

// ---- Inputs the caller derives (same formulas as the app's ltTrack and ltOptions) ----

/** Days to the next first session of a year when it is TOP10_REMIND_DAYS or fewer away (2027-01-04 from 2026-12-21). */
export function top10Reminder(etDay: string, days = TOP10_REMIND_DAYS): DigestInput['top10'] {
  if (!DAY_RE.test(etDay)) return null
  const year = Number(etDay.slice(0, 4))
  for (const y of [year, year + 1]) {
    const first = firstSessionOfYear(y)
    const left = Math.round(dayNum(first) - dayNum(etDay))
    if (left >= 0) return left <= days ? { firstSession: first, daysLeft: left } : null
  }
  return null
}

/** The index's drop from its highest close and the steps of stepPctMin crossed (ltTrack.marketDrop, the app's Review
 * card), over the same MARKET_DROP_WINDOW_DAYS the card loads. stepsLast is what the previous digest saw (null: first
 * digest). Null when the rule is off or no close is known. */
export function digestDrop(closes: Readonly<Record<string, number>>, a: LtCriteria['review']['addOnDrop'], today: string, stepsLast: number | null): DigestInput['marketDrop'] {
  if (a.mode === 'off') return null
  let high = 0, last = 0
  const from = dayNum(today) - MARKET_DROP_WINDOW_DAYS
  for (const day of Object.keys(closes).filter(d => DAY_RE.test(d) && d <= today && dayNum(d) >= from).sort()) {
    const c = closes[day]
    if (!(Number.isFinite(c) && c > 0)) continue
    if (c > high) high = c
    last = c
  }
  if (!(high > 0 && last > 0)) return null
  const dropPct = Math.max(0, (1 - last / high) * 100)
  const steps = a.stepPctMin > 0 ? Math.floor(dropPct / a.stepPctMin + 1e-9) : 0
  return { index: a.index, dropPct, steps, stepsLast: stepsLast ?? steps, stepPct: a.stepPctMin }
}

/** Held names that meet both parts of the lesson's condition: an open gain (≥ minGainPct when one is set) and P/E above
 * peAbove (ltTrack.trimCheck). With no gain number taught (minGainPct null) the gain part is not decided, so nothing is
 * listed. */
export function digestTrim(held: { s: string; cost: number; value: number | null; pe: number | null }[], t: LtCriteria['review']['trim']): NonNullable<DigestInput['trim']> {
  if (t.mode === 'off' || t.peAbove == null || t.minGainPct == null) return []
  const out: NonNullable<DigestInput['trim']> = []
  for (const h of held) {
    if (!(h.cost > 0) || h.value == null || !Number.isFinite(h.value) || h.pe == null || !Number.isFinite(h.pe)) continue
    const gainPct = (h.value / h.cost - 1) * 100
    if (gainPct > 0 && gainPct >= t.minGainPct && h.pe > t.peAbove) out.push({ s: h.s, gainPct, pe: h.pe })
  }
  return out
}

/** What this digest saw, stored as lt_reference 'digest_last': passes, and the status of passes, near misses and held
 * names (the price plan's tier 1 reads pass/near). */
export function nextDigestLast(i: Pick<DigestInput, 'etDay' | 'rows' | 'held'>): DigestLast {
  const held = new Set(i.held)
  const status: Record<string, ScreenStatus> = {}
  for (const r of i.rows) if (r.status === 'pass' || r.status === 'near' || held.has(r.s)) status[r.s] = r.status
  return { day: i.etDay, passes: i.rows.filter(r => r.status === 'pass').map(r => r.s).sort(), status }
}

// ---- The message ----

function heldLines(i: DigestInput): string[] {
  const bySymbol = new Map(i.rows.map(r => [r.s, r]))
  const out: string[] = []
  for (const s of [...i.held].sort()) {
    const r = bySymbol.get(s)
    if (!r) { out.push(`• <b>${esc(s)}</b>: אין נתונים במסך`); continue }
    const before = i.last?.status[s]
    const gates = failedGates(r)
    const changed = before != null && before !== r.status
    if (!changed && gates.length === 0 && i.last) continue
    const status = changed ? `${STATUS_HE[before!]} ← ${STATUS_HE[r.status]}` : STATUS_HE[r.status]
    out.push(`• <b>${esc(s)}</b>: ${status}${gates.length ? ` · תנאי סף שלא מתקיים: ${esc(gates.join(', '))}` : ''}`)
  }
  return out
}

function optionLines(i: DigestInput, x: LtCriteria['options']['exit']): string[] {
  if (x.mode === 'off' || !i.options?.length) return []
  const out: string[] = []
  for (const o of i.options) {
    const label = `<b>${esc(o.s)}</b> ${esc(o.label)}`
    if (o.pnlPct != null && o.pnlPct <= -x.lossAlertPct + 1e-9) {
      out.push(`• ${label}: ${pct(o.pnlPct)} (סף השיעור ${ltr(`−${x.lossAlertPct}%`)}). שאלת השיעור: האם השתנה משהו מהותי בחברה? ${cite(SRC.loss)}`)
    }
    if (x.expiryReminderDays != null && o.itm === true && o.daysToExpiry >= 0 && o.daysToExpiry <= x.expiryReminderDays) {
      out.push(`• ${label}: ${ltr(String(o.daysToExpiry))} ימים לפקיעה, בתוך הכסף. שתי האפשרויות מהשיעור מוצגות באפליקציה ${cite(SRC.expiry)}`)
    }
  }
  return out
}

function section(title: string, lines: string[]): string[] {
  return lines.length ? ['', `<b>${title}</b>`, ...lines] : []
}

/** Hebrew HTML under DIGEST_MAX characters: the ET date and Israel time; held names whose status changed or that fail a
 * gate; new and dropped passes against digest_last; item 13's option, market-drop and P/E-and-gain lines; the Top-10
 * reminder; data freshness; the /long-term link; the footer. Long sections are cut before the footer, never the footer. */
export function buildDigest(i: DigestInput, c: LtCriteria = LT_CRITERIA_V2): string {
  const passes = i.rows.filter(r => r.status === 'pass').map(r => r.s)
  const prev = new Set(i.last?.passes ?? [])
  const now = new Set(passes)
  const added = passes.filter(s => !prev.has(s)).sort()
  const dropped = [...prev].filter(s => !now.has(s)).sort()
  const near = i.rows.filter(r => r.status === 'near').length

  const head = [
    `📊 <b>TOLEDO TRADING TEAM · סיכום שבועי לטווח ארוך</b>`,
    `${ltr(esc(i.etDay))} (ניו יורק) · נשלח ${ltr(esc(i.israelTime))} שעון ישראל`,
  ]
  const held = i.held.length ? heldLines(i) : []
  const screen = [
    `עומדות בכללים: ${ltr(String(passes.length))}${i.last ? ` (בסיכום הקודם: ${ltr(String(prev.size))})` : ''} · חסר צעד אחד: ${ltr(String(near))}`,
    ...(i.last && added.length ? [`חדשות ברשימה: ${names(added)}`] : []),
    ...(i.last && dropped.length ? [`יצאו מהרשימה: ${names(dropped)}`] : []),
    ...(!i.last && passes.length ? [`ברשימה: ${names([...passes].sort())}`] : []),
  ]
  const options = optionLines(i, c.options.exit)
  const d = c.review.addOnDrop.mode === 'off' ? null : i.marketDrop
  // null (not undefined) from digestDrop with the rule on: no closes of the index, so the check is not decided.
  const dropUnknown = c.review.addOnDrop.mode !== 'off' && i.marketDrop === null
  const drop = d && d.steps > d.stepsLast
    ? [`${esc(d.index)} ${pct(-d.dropPct)} מהשיא; נחצתה מדרגה ${ltr(String(d.steps))} של ${ltr(`${d.stepPct}%`)} (מדרגות השיעור ${ltr(`${c.review.addOnDrop.stepPctMin}–${c.review.addOnDrop.stepPctMax}%`)}) ${cite(SRC.drop)}`]
    : dropUnknown ? [`${esc(c.review.addOnDrop.index)}: אין שערי סגירה, בדיקת ירידת השוק לא הוכרעה ${cite(SRC.drop)}`] : []
  const trim = c.review.trim.mode === 'off' ? [] : (i.trim ?? []).map(t =>
    `• <b>${esc(t.s)}</b>: P/E ${ltr(t.pe.toFixed(1))} מעל ${ltr(String(c.review.trim.peAbove))} ורווח פתוח ${pct(t.gainPct)}: שני חלקי התנאי מהשיעור מתקיימים ${cite(SRC.trim)}`)
  const top10 = i.top10
    ? [`סקירת Top 10 השנתית ב-${ltr(esc(i.top10.firstSession))} (${i.top10.daysLeft === 0 ? 'היום' : `עוד ${ltr(String(i.top10.daysLeft))} ימים`}) ${cite(SRC.top10)}`]
    : []
  const f = i.freshness
  const fresh = [
    `ביקום: ${ltr(String(f.universe))} · עם דוחות: ${ltr(String(f.facts))} · מחיר אחרון: ${f.priceDay ? ltr(esc(f.priceDay)) : 'אין'}${f.metricsRanAt ? ` · חישוב: ${ltr(esc(f.metricsRanAt.slice(0, 10)))}` : ''}`,
  ]
  const tail = ['', `פרטים: ${esc(i.link)}`, DIGEST_FOOTER]

  const body = [
    ...section('מניות מוחזקות', i.held.length && held.length === 0 ? ['אין שינוי סטטוס ואין תנאי סף שלא מתקיים.'] : held),
    ...section('המסך', screen),
    ...section('אופציות', options),
    ...section('ירידת שוק', drop),
    ...section('P/E ורווח במניות מוחזקות', trim),
    ...section('Top 10', top10),
    ...section('עדכניות הנתונים', fresh),
  ]
  const fixed = head.join('\n').length + tail.join('\n').length + 2
  const kept: string[] = []
  let len = fixed
  for (const line of body) {
    if (len + line.length + 1 > DIGEST_MAX - 2) { kept.push('…'); break }
    kept.push(line)
    len += line.length + 1
  }
  return [...head, ...kept, ...tail].join('\n')
}
