// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** Telegram alerts of "Today's trading plan" (day-plan spec §3 "Events" and "Suppressed"): which events a new set of
 * `day_plan` rows raises compared with the stored rows and the alerts already sent, and the Hebrew HTML messages.
 * Pure (synced to Deno, used by the `day-plan` function): no wall clock, storage or network; callers pass `now`.
 * Every message is a rule check from the course lessons, not a recommendation; statuses describe what the rule's order
 * would have done on the bars we have, not the user's fills. A = assumption. */
import { etParts, israelTime, sessionInfo, timeToMin } from './marketClock.ts'
import { planShares } from './planRisk.ts'
import { PLAN_STRATEGIES, type DayPlanRow, type Plan, type PlanSettings, type PlanStatus, type PlanStrategy } from './planTypes.ts'

/** Telegram's limit is 4096 characters; messages are built to stay under this. */
export const MESSAGE_MAX = 4000
/** `update` alerts per plan (spec §3). */
export const MAX_UPDATES = 3
/** Events seen more than this many minutes after they happened (on the data clock) go out in one catch-up section. */
export const LATE_MIN = 10
/** No new setups in the last 30 minutes of the session (spec §3 "Suppressed"). */
export const SETUP_CUTOFF_MIN = 30

export type PlanEventKind = 'setup' | 'update' | 'limit' | 'triggered' | 'stopped' | 'target' | 'eod' | 'expired'
/** Status events: sent only with `statusAlerts` on, and only for plans whose setup was alerted. */
export const STATUS_EVENTS: readonly PlanEventKind[] = ['triggered', 'stopped', 'target', 'eod', 'expired']

/** One alert. `event` is the dedupe id stored in plan_alerts with the plan key: 'setup', 'update:13.51', 'limit' or a
 * status. */
export interface PlanEvent {
  key: string
  event: string
  kind: PlanEventKind
  symbol: string
  late: boolean
  plan: Plan
  row: DayPlanRow
}

/** A plan_alerts row already stored (plan_key, event). */
export interface SentAlert { plan_key: string; event: string }

export interface DiffOptions {
  /** The ET session of the rows. */
  day: string
  now: Date | number
  settings: Pick<PlanSettings, 'statusAlerts' | 'muteFastWhenDelayed'>
  /** Alerts stored earlier (today's plan_alerts rows). */
  sent?: readonly SentAlert[]
}

const id = (key: string, event: string) => `${key}\u0000${event}`
const ACTIVE: readonly PlanStatus[] = ['waiting', 'triggered']
const price2 = (n: number) => n.toFixed(2)

/** Spec §3 "Suppressed": Bollinger option 2 before its stop exists, and SCM while the data is delayed (muted). */
function muted(p: Plan, row: DayPlanRow, s: DiffOptions['settings']): boolean {
  if (p.strategy === 'boll2' && p.stop == null) return true
  return p.strategy === 'scm' && row.delayed && s.muteFastWhenDelayed
}

/** The ET minute an event happened on `day` (null when unknown or on another day). */
function eventMin(kind: PlanEventKind, p: Plan, day: string): number | null {
  const t = kind === 'setup' ? (p.status === 'triggered' ? p.triggeredAt : p.armedAt)
    : kind === 'triggered' ? p.triggeredAt
    : kind === 'stopped' || kind === 'target' || kind === 'eod' ? (p.exit?.day === day ? p.exit.time : null)
    : null
  if (!t || (kind === 'setup' && p.entryDay !== day)) return null
  try { return timeToMin(t) } catch { return null }
}

/** Late (A): the data clock (`as_of`) was already more than LATE_MIN minutes past the event when we first saw it. */
function isLate(kind: PlanEventKind, p: Plan, row: DayPlanRow, day: string): boolean {
  const at = eventMin(kind, p, day)
  if (at == null || !row.as_of) return false
  try { return timeToMin(row.as_of) - at > LATE_MIN } catch { return false }
}

/** The events `next` raises (spec §3 "Events"): `setup` once per plan, `update:<entry>` when a waiting plan's entry
 * moves (at most MAX_UPDATES per plan), `limit` once for a setup the daily trade limit blocked, and with
 * `statusAlerts` the status changes of alerted plans. Nothing for halted symbols, no setup, update or limit in the last
 * 30 minutes of the session, none for muted plans. Events already in `sent` never repeat, so a rerun gives none. */
export function diffEvents(prev: readonly DayPlanRow[], next: readonly DayPlanRow[], o: DiffOptions): PlanEvent[] {
  const sent = new Set((o.sent ?? []).map(a => id(a.plan_key, a.event)))
  const updates = new Map<string, number>()
  for (const a of o.sent ?? []) if (a.event.startsWith('update:')) updates.set(a.plan_key, (updates.get(a.plan_key) ?? 0) + 1)
  const before = new Map<string, Plan>()
  for (const r of prev) for (const p of r.plans) before.set(p.key, p)

  const info = sessionInfo(o.day)
  const et = etParts(o.now)
  const closed = info.closeMin != null && (et.day > o.day || (et.day === o.day && et.min >= info.closeMin - SETUP_CUTOFF_MIN))

  const out: PlanEvent[] = []
  for (const row of next) {
    if (row.halted) continue
    for (const p of row.plans) {
      const had = (ev: string) => sent.has(id(p.key, ev))
      const add = (kind: PlanEventKind, event: string = kind) => {
        out.push({ key: p.key, event, kind, symbol: row.symbol, late: isLate(kind, p, row, o.day), plan: p, row })
        sent.add(id(p.key, event))
      }
      const quiet = muted(p, row, o.settings)
      if (p.status === 'blocked') {
        const under = p.track?.status
        if (!quiet && !closed && !had('limit') && (p.fill != null || under === 'waiting' || under === 'triggered')) add('limit')
        continue
      }
      const setupBefore = had('setup')
      if (ACTIVE.includes(p.status) && p.quality != null && !setupBefore && !quiet && !closed) add('setup')
      if (setupBefore && p.status === 'waiting' && !quiet && !closed) {
        const old = before.get(p.key)
        const ev = `update:${price2(p.order.entry)}`
        if (old && old.status === 'waiting' && price2(old.order.entry) !== price2(p.order.entry) && (updates.get(p.key) ?? 0) < MAX_UPDATES && !had(ev)) {
          add('update', ev)
          updates.set(p.key, (updates.get(p.key) ?? 0) + 1)
        }
      }
      if (o.settings.statusAlerts && had('setup') && STATUS_EVENTS.includes(p.status as PlanEventKind) && !had(p.status)) {
        add(p.status as PlanEventKind)
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// Messages (Hebrew, Telegram HTML)
// ---------------------------------------------------------------------------------------------------------------

export const STRATEGY_HE: Readonly<Record<PlanStrategy, string>> = Object.freeze({
  scSwing: 'SC Swing', dayAfter: 'היום שאחרי', boll1: 'בולינגר אפשרות 1', boll2: 'בולינגר אפשרות 2', gap: 'גאפ', scm: 'SCM',
  scr: 'SCR', reversal: 'ריברסל', spring: 'קפיץ', ipoDay2: 'IPO יום 2', ipoSwing: 'IPO סווינג',
})

/** Escape text for Telegram's HTML parse mode. */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const FOOTER = 'בדיקת כללים מהשיעורים, לא המלצה. הסטטוסים מתארים מה הייתה עושה הפקודה של הכלל על הנתונים, לא את הביצועים שלך.'

export interface MessageContext {
  /** Share counts only for a dollar risk unit (spec §2); otherwise R and a hint to set one. */
  riskUnit: 'usd' | 'pct' | null
  riskUsd: number | null
  /** Link to the plan page (no trailing slash); omitted when null. */
  appUrl?: string | null
}

const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : n >= 1 ? n.toFixed(2) : n.toFixed(4))
const perShare = (n: number) => (n >= 0.01 ? n.toFixed(2) : n.toFixed(4))
const side = (p: Plan) => (p.side === 'long' ? '▲ לונג' : '▼ שורט')
const buy = (p: Plan) => (p.side === 'long' ? 'קנייה' : 'מכירה בשורט')
const bothTimes = (day: string, et: string) => {
  try { return `${et} ניו יורק / ${israelTime(day, et)} ישראל` } catch { return `${et} ניו יורק` }
}

/** " (−10.1%)": a level's distance from the entry as a signed percentage of the entry, or '' when not computable. */
export function pctOfEntry(level: number | null | undefined, entry: number): string {
  if (level == null || !Number.isFinite(level) || !(entry > 0)) return ''
  const x = ((level - entry) / entry) * 100
  return ` (${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(1)}%)`
}

/** "קנייה STP LMT 3.38, לימיט 3.45, GTC · סטופ 3.04 (−10.1%) · יעד 3R 4.40 (+30.2%)" */
export function orderLine(p: Plan): string {
  const o = p.order
  const entry = `${buy(p)} ${o.type} ${money(o.entry)}${o.type === 'STP LMT' && o.limit != null ? `, לימיט ${money(o.limit)}` : ''}${o.tif === 'GTC' ? ', GTC' : ''}`
  const stop = p.stop == null ? 'סטופ ייקבע בסגירת יום המילוי' : `סטופ ${money(p.stop)}${pctOfEntry(p.stop, o.entry)}`
  const target = p.target == null ? (p.targetKind === 'mid' ? 'יעד: הרצועה האמצעית' : '') : `יעד ${p.targetR != null ? `${Math.round(p.targetR * 100) / 100}R ` : ''}${money(p.target)}${pctOfEntry(p.target, o.entry)}`
  return [entry, stop, target].filter(Boolean).join(' · ')
}

/** Shares for a dollar risk unit, or the risk per share in R with a hint. */
export function sizeLine(p: Plan, ctx: MessageContext): string {
  if (!(p.risk > 0)) return ''
  if (ctx.riskUnit === 'usd' && ctx.riskUsd != null && ctx.riskUsd > 0) {
    const stop = p.order.entry - (p.side === 'long' ? 1 : -1) * p.risk
    const n = planShares(p.order.entry, stop, ctx.riskUsd)
    if (n > 0) return `כמות: ${n} מניות לסיכון $${money(ctx.riskUsd)}${p.stop == null ? ' (זמני: סטופ משוער 1% מהלימיט)' : ''}`
    return `סיכון של $${money(ctx.riskUsd)} קטן מדי למניה אחת במרחק הסטופ הזה`
  }
  return `1R = ${perShare(p.risk)} למניה · להצגת כמות מניות הגדר יחידת סיכון ב-$ בעמוד התוכנית`
}

/** The rule's market exit, side-aware as in the app (todayplan-he): longs sell, shorts buy back. */
const marketExit = (p: Pick<Plan, 'side'>) => (p.side === 'long' ? 'הכלל מוכר במחיר שוק' : 'הכלל קונה בחזרה במחיר שוק')

function exitLine(p: Plan, day: string): string {
  if (!p.exitBy || PLAN_STRATEGIES[p.strategy].horizon !== 'day') return ''
  return `אם לא נגעו לא בסטופ ולא ביעד: ${marketExit(p)} עד ${bothTimes(day, p.exitBy)}`
}

const head = (p: Plan) => `<b>${esc(p.symbol)}</b> · ${STRATEGY_HE[p.strategy]} ${side(p)}`
const indent = (lines: string[]) => lines.filter(Boolean).map(l => `   ${l}`).join('\n')

const STATUS_TEXT: Record<'triggered' | 'stopped' | 'target' | 'eod' | 'expired', string> = {
  triggered: 'הפקודה של הכלל הייתה מתמלאת', stopped: 'הפקודה של הכלל הייתה נעצרת בסטופ', target: 'הפקודה של הכלל הייתה מגיעה ליעד',
  eod: 'הפקודה של הכלל הייתה נסגרת בסוף היום', expired: 'הפקודה של הכלל פקעה בלי להתמלא',
}
/** A multi-day plan closed at its hold limit has status 'eod' with exit reason 'hold' (planTrack); the app labels it
 * apart ("Closed at the hold limit"), and so do the alerts. */
const atHoldLimit = (p: Plan) => p.status === 'eod' && p.exit?.reason === 'hold'
/** Right-to-left mark: lines that start with a Latin ticker and end in Hebrew with a parenthesis would otherwise be
 * laid out left to right by clients that pick the direction from the first strong character. */
const RLM = '\u200F'
const rText = (r: number | null | undefined) => (r == null || !Number.isFinite(r) ? '' : ` (${r >= 0 ? '+' : ''}${(Math.round(r * 100) / 100).toFixed(2)}R)`)

/** One event as a message block. */
export function eventBlock(e: PlanEvent, day: string, ctx: MessageContext): string {
  const p = e.plan
  switch (e.kind) {
    case 'setup': {
      const filled = p.status === 'triggered' && p.fill ? `הפקודה של הכלל כבר הייתה מתמלאת ב-${money(p.fill.price)}${p.triggeredAt ? ` (${bothTimes(day, p.triggeredAt)})` : ''}` : ''
      const delayed = e.row.delayed && (p.order.type === 'STP' || p.order.type === 'STP LMT') && p.status === 'waiting'
        ? 'הנתונים מתעכבים: אם המחיר ב-TWS כבר מעבר לכניסה, פקודת סטופ תתמלא מיד' : ''
      const short = p.side === 'short' ? 'שורט: בדוק ב-TWS זמינות מניות להשאלה וכלל SSR' : ''
      return `🟢 ${head(p)}${p.quality ? ` · איכות ${p.quality}` : ''}\n${indent([orderLine(p), sizeLine(p, ctx), filled, exitLine(p, day), delayed, short])}`
    }
    case 'update':
      return `✏️ ${head(p)} · רמות חדשות\n${indent([orderLine(p), sizeLine(p, ctx)])}`
    case 'limit':
      return `⛔ ${head(p)}\n${indent(['כבר נפתחו היום 2 עסקאות (המגבלה מהשיעור): לפי הכללים אין עסקה חדשה היום'])}`
    default: {
      const t = e.kind === 'triggered' && p.fill ? ` ב-${money(p.fill.price)}${p.triggeredAt ? `, ${bothTimes(day, p.triggeredAt)}` : ''}` : ''
      const x = e.kind !== 'triggered' && e.kind !== 'expired' && p.exit ? ` ב-${money(p.exit.price)}${rText(p.exit.r)}` : ''
      const what = e.kind === 'eod' && atHoldLimit(p) ? 'הפקודה של הכלל הייתה נסגרת בסוף תקופת ההחזקה' : STATUS_TEXT[e.kind]
      return `${RLM}• ${head(p)}: ${what}${t}${x}`
    }
  }
}

/** "⏳ נתוני IBKR מתעכבים · נכון ל-10:05 ניו יורק / 17:05 ישראל" when any row is delayed. */
export function delayTag(rows: readonly Pick<DayPlanRow, 'delayed' | 'as_of'>[], day: string): string {
  const d = rows.filter(r => r.delayed)
  if (!d.length) return ''
  const asOf = d.map(r => r.as_of).filter((x): x is string => !!x).sort().pop()
  return `⏳ נתוני IBKR מתעכבים${asOf ? ` · נכון ל-${bothTimes(day, asOf)}` : ''}`
}

function footer(ctx: MessageContext): string {
  return `${ctx.appUrl ? `פרטים: ${esc(ctx.appUrl)}/plan\n` : ''}${FOOTER}`
}

/** Blocks packed into messages of at most MESSAGE_MAX characters, each with the header and the footer. A block too long
 * on its own is cut at a line break. */
export function pack(header: string, blocks: readonly string[], ctx: MessageContext, sep = '\n\n'): string[] {
  const foot = `\n\n${footer(ctx)}`
  const room = MESSAGE_MAX - header.length - foot.length - 2
  const out: string[] = []
  let cur: string[] = []
  let len = 0
  const flush = () => { if (cur.length) out.push(`${header}\n\n${cur.join(sep)}${foot}`); cur = []; len = 0 }
  for (let b of blocks) {
    if (b.length > room) { const cut = b.lastIndexOf('\n', room - 2); b = `${b.slice(0, cut > 0 ? cut : room - 2)}\n…` }
    if (cur.length && len + sep.length + b.length > room) flush()
    len += (cur.length ? sep.length : 0) + b.length
    cur.push(b)
  }
  flush()
  return out
}

/** One event on one line, for runs with many events (A): order, stop, target and the size. No percentages of the entry
 * here (orderLine has them), so a burst of 40 events still fits one message. */
export function compactBlock(e: PlanEvent, ctx: MessageContext): string {
  const p = e.plan
  if (e.kind === 'limit') return `⛔ ${head(p)}: חסומה, מגבלת 2 עסקאות ביום מהשיעור`
  if (e.kind !== 'setup' && e.kind !== 'update') return eventBlock(e, '', ctx).split('\n')[0]
  const icon = e.kind === 'setup' ? '🟢' : '✏️'
  const o = p.order
  const levels = `${o.type} ${money(o.entry)}${o.type === 'STP LMT' && o.limit != null ? `/${money(o.limit)}` : ''} · סטופ ${money(p.stop)} · יעד ${money(p.target)}`
  const usd = ctx.riskUnit === 'usd' && ctx.riskUsd != null && ctx.riskUsd > 0 && p.risk > 0
    ? planShares(o.entry, o.entry - (p.side === 'long' ? 1 : -1) * p.risk, ctx.riskUsd) : null
  return `${icon} ${head(p)}: ${levels}${usd ? ` · ${usd} מניות` : ''}${p.status === 'triggered' ? ' · כבר הופעלה' : ''}`
}

/** Messages for a run's events: on-time events first, then the late ones under one catch-up heading (spec §3). When
 * the full blocks need more than one message, every event goes on one line instead, with the shared notes once in the
 * header, so a burst of 40 events still fits one message (more are split). */
export function alertMessages(events: readonly PlanEvent[], day: string, ctx: MessageContext): string[] {
  if (!events.length) return []
  const tag = delayTag(events.map(e => e.row), day)
  const header = `📋 <b>תוכנית המסחר</b> · ${day}${tag ? `\n${tag}` : ''}`
  const build = (block: (e: PlanEvent) => string, sep: string) => {
    const now = events.filter(e => !e.late).map(block)
    const late = events.filter(e => e.late).map(block)
    const heading = `⏮ <b>השלמה</b>: אירועים שקרו לפני יותר מ-${LATE_MIN} דקות לפי שעון הנתונים`
    return [...(now.length ? [now.join(sep)] : []), ...(late.length ? [`${heading}${sep}${late.join(sep)}`] : [])]
  }
  const full = pack(header, build(e => eventBlock(e, day, ctx), '\n\n').flatMap(b => b.split('\n\n')), ctx)
  if (full.length <= 1) return full
  const setups = events.filter(e => e.kind === 'setup' || e.kind === 'update')
  const notes = [
    setups.some(e => e.row.delayed && e.plan.status === 'waiting') ? 'הנתונים מתעכבים: אם המחיר ב-TWS כבר מעבר לכניסה, פקודת סטופ תתמלא מיד' : '',
    setups.some(e => e.plan.side === 'short') ? 'שורט: בדוק ב-TWS זמינות מניות להשאלה וכלל SSR' : '',
    setups.some(e => e.plan.exitBy && PLAN_STRATEGIES[e.plan.strategy].horizon === 'day') ? `תוכניות יום: אם לא נגעו לא בסטופ ולא ביעד, הכלל יוצא במחיר שוק (מוכר בלונג, קונה בחזרה בשורט) עד ${bothTimes(day, setups.find(e => e.plan.exitBy)!.plan.exitBy!)}` : '',
    setups.length && !(ctx.riskUnit === 'usd' && ctx.riskUsd) ? 'להצגת כמות מניות הגדר יחידת סיכון ב-$ בעמוד התוכנית' : '',
  ].filter(Boolean)
  const compactHeader = notes.length ? `${header}\n${notes.join('\n')}` : header
  return pack(compactHeader, build(e => compactBlock(e, ctx), '\n').flatMap(b => b.split('\n')), ctx, '\n')
}

/** The plans an evening message lists: every plan for `day` that is not a near miss and not over. */
export const listedPlans = (rows: readonly DayPlanRow[]) =>
  rows.flatMap(r => r.plans.map(p => ({ r, p }))).filter(({ p }) => p.status === 'waiting' || p.status === 'triggered' || p.status === 'forming' || p.status === 'blocked')

/** The evening plan for the next session (preopen): orders to place before the open, positions the rules hold, and
 * the rows to watch at the open. */
export function preopenMessages(rows: readonly DayPlanRow[], o: { scanDay: string; nextDay: string; ctx: MessageContext }): string[] {
  const { nextDay, ctx } = o
  const header = `🌙 <b>תוכנית המסחר ליום ${nextDay}</b> · לפי הסריקה של ${o.scanDay}`
  const items = listedPlans(rows)
  // Nothing for the next session: no message (a nightly "0 results" text was noise; the app still shows the empty plan).
  if (!items.length) return []
  const held = items.filter(({ p }) => p.status === 'triggered')
  const orders = items.filter(({ p }) => p.status === 'waiting' && p.stop != null)
  const watch = items.filter(({ p }) => p.status === 'forming' || (p.status === 'waiting' && p.stop == null))
  const blocks: string[] = []
  if (orders.length) blocks.push('<b>פקודות לפני הפתיחה</b>', ...orders.map(({ p }) => `• ${head(p)}${p.quality ? ` · איכות ${p.quality}` : ''}\n${indent([orderLine(p), sizeLine(p, ctx), exitLine(p, nextDay)])}`))
  if (held.length) blocks.push('<b>פוזיציות שהכלל מחזיק</b>', ...held.map(({ p }) => `• ${head(p)}\n${indent([`כניסה ${money(p.fill?.price)} · סטופ ${money(p.stop)}${p.target != null ? ` · יעד ${money(p.target)}` : ''}${rText(p.rNow)}`])}`))
  if (watch.length) {
    blocks.push('<b>למעקב בפתיחה</b>', ...watch.map(({ p }) => {
      const what = p.strategy === 'boll2'
        ? `לימיט ${money(p.order.entry)}: הסטופ נקבע רק בסגירת יום המילוי, ולכן אין עדיין התראת כניסה`
        : p.strategy === 'dayAfter' || p.strategy === 'boll1'
          ? `הרמות מנר 30 הדקות הראשון, אחרי ${bothTimes(nextDay, '10:00')}`
          : 'הרמות ייקבעו מהנרות של היום'
      return `• ${head(p)}\n${indent([what])}`
    }))
  }
  const conflicted = [...new Set(items.filter(({ p }) => p.notes.some(n => n.key.startsWith('Conflict: '))).map(({ p }) => p.symbol))]
  if (conflicted.length) blocks.push(`⚠️ תוכניות לונג ושורט סותרות על ${conflicted.join(', ')}: אפשר להחזיק רק צד אחד`)
  const blocked = items.filter(({ p }) => p.status === 'blocked')
  if (blocked.length) blocks.push(`⛔ ${blocked.length} תוכניות חסומות: כבר נפתחו 2 עסקאות ביום המסחר`)
  return pack(header, blocks, ctx)
}

const RESULT_HE: Partial<Record<PlanStatus, string>> = {
  triggered: 'הופעלה', stopped: 'נעצרה בסטופ', target: 'הגיעה ליעד', eod: 'נסגרה בסוף היום', expired: 'פקעה בלי להתמלא', blocked: 'חסומה (מגבלת 2 עסקאות)',
}

/** A plan's result in the summary. A plan still waiting at the close is a multi-day order still working (GTC, option 2
 * limit), or a same-day plan whose row this eod call did not evaluate (A: no final bars for it). */
function resultHe(p: Plan): string {
  if (atHoldLimit(p)) return 'נסגרה בסוף תקופת ההחזקה'
  if (p.status === 'waiting') return PLAN_STRATEGIES[p.strategy].horizon === 'multi' ? 'פקודה פתוחה, עדיין לא התמלאה' : 'לא עודכנה בסוף היום (אין נתונים אחרונים)'
  return RESULT_HE[p.status] ?? p.status
}

/** The end-of-day summary: what each rule's order would have done today. Labelled "not your fills". */
export function eodMessages(rows: readonly DayPlanRow[], day: string, ctx: MessageContext): string[] {
  const header = `📒 <b>סיכום יום ${day}</b>\nמה הייתה עושה הפקודה של כל כלל, לא הביצועים שלך`
  const plans = rows.flatMap(r => r.plans).filter(p => p.status !== 'near' && p.status !== 'forming' && (p.entryDay === day || p.fill != null || p.status === 'triggered'))
  if (!plans.length) return []
  const lines = plans.map(p => {
    const r = p.exit ? rText(p.exit.r) : p.status === 'triggered' ? rText(p.rNow) : ''
    return `${RLM}• ${head(p)}: ${resultHe(p)}${r}`
  })
  // Orders still waiting at the close are not over: they are listed but not counted.
  const counted = plans.filter(p => p.status !== 'waiting')
  const filled = counted.filter(p => p.fill != null && p.status !== 'blocked').length
  const open = plans.length - counted.length
  const tally = `${filled} מתוך ${counted.length} פקודות היו מתמלאות.${open ? ` ${open} עדיין בלי תוצאה סופית.` : ''}`
  return pack(header, [lines.join('\n'), tally], ctx)
}

/** The `test` mode message. */
export const TEST_MESSAGE = `✅ <b>TOLEDO TRADING TEAM</b>: פונקציית תוכנית המסחר מחוברת לטלגרם. התראות התוכנית יגיעו לכאן.\n\n${FOOTER}`
