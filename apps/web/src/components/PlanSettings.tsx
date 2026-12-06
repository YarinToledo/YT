import { useState } from 'react'
import { useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { usePref } from '../lib/prefs'
import { DEFAULT_PLAN_SETTINGS, parsePlanSettings, SUGGESTED_RISK_USD } from '../lib/planRisk'
import type { PlanSettings as Settings, PlanStrategy, PlanTargets } from '../lib/planTypes'
import Modal from './Modal'
import { strategyName, Tx, usdTxt } from './PlanRow'

/** Plan settings live in `account_settings.prefs.plan` (no migration); the risk unit stays in prefs.riskUnit/riskUsd,
 * shared with the Trade Planner (TradePlanner.tsx:28-29). Everything is clamped by `parsePlanSettings`. */
export const PLAN_PREF = 'plan'
export const anyPref = (v: unknown): v is unknown => v !== undefined
const isUnit = (v: unknown): v is 'pct' | 'usd' => v === 'pct' || v === 'usd'
const isStr = (v: unknown): v is string => typeof v === 'string'

/** The plan settings held in prefs (defaults when missing or malformed). */
export function usePlanSettings(): Settings {
  const [raw] = usePref<unknown>(PLAN_PREF, null, anyPref)
  return parsePlanSettings(raw)
}

const TARGET_KEYS: readonly (keyof PlanTargets)[] = ['scSwing', 'dayAfter', 'boll1', 'boll2', 'gap', 'scm', 'scr', 'reversal', 'spring', 'ipoDay2', 'ipoSwing']

interface Draft {
  unit: 'pct' | 'usd'
  usd: string
  minRR: string
  targets: Record<keyof PlanTargets, string>      // boll2: 'mid' or a number
  dayAfterStop: Settings['dayAfterStop']
  stpLmtPct: string                               // percent units in the form
  bollK: string
  b2Index: string
  b2Stock: string
  commission: string
  statusAlerts: boolean
  mute: boolean
}

const pctStr = (x: number) => String(Math.round(x * 10000) / 100)
function toDraft(s: Settings, unit: 'pct' | 'usd', usd: string): Draft {
  const targets = {} as Record<keyof PlanTargets, string>
  for (const k of TARGET_KEYS) targets[k] = String(s.targets[k])
  return {
    unit, usd, minRR: String(s.minRR), targets, dayAfterStop: s.dayAfterStop, stpLmtPct: pctStr(s.stpLmtPct), bollK: String(s.bollK),
    b2Index: pctStr(s.boll2Pct.index), b2Stock: pctStr(s.boll2Pct.stock), commission: String(s.commissionUsd),
    statusAlerts: s.statusAlerts, mute: s.muteFastWhenDelayed,
  }
}
const num = (s: string): number | undefined => { const x = s.trim(); if (!x) return undefined; const n = Number(x); return Number.isFinite(n) ? n : undefined }
const pct = (s: string): number | undefined => { const n = num(s); return n == null ? undefined : n / 100 }

/** The settings a draft saves (clamped to the course ranges by parsePlanSettings). */
function fromDraft(d: Draft): Settings {
  const targets: Record<string, unknown> = {}
  for (const k of TARGET_KEYS) targets[k] = k === 'boll2' && d.targets.boll2.trim() === 'mid' ? 'mid' : num(d.targets[k])
  return parsePlanSettings({
    v: 1, minRR: num(d.minRR), targets, dayAfterStop: d.dayAfterStop, stpLmtPct: pct(d.stpLmtPct), bollK: num(d.bollK),
    boll2Pct: { index: pct(d.b2Index), stock: pct(d.b2Stock) }, commissionUsd: num(d.commission),
    statusAlerts: d.statusAlerts, muteFastWhenDelayed: d.mute,
  })
}

/** Plan settings dialog (spec §2 "Prefs"; opened from the risk strip). Targets are R multiples, never below the plan's
 * minimum (≥ 1.5R, risk-full@15:03-15:24). */
export default function PlanSettings({ onClose }: { onClose(): void }) {
  const t = useT()
  const { settings, usage } = useStore()
  const [raw, setRaw] = usePref<unknown>(PLAN_PREF, null, anyPref)
  const [riskUnit, setRiskUnit] = usePref<'pct' | 'usd'>('riskUnit', 'pct', isUnit)
  const [riskUsd, setRiskUsd] = usePref<string>('riskUsd', '', isStr)
  const [d, setD] = useState<Draft>(() => toDraft(parsePlanSettings(raw), riskUnit, riskUsd))
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }))
  const setTarget = (k: keyof PlanTargets, v: string) => setD(x => ({ ...x, targets: { ...x.targets, [k]: v } }))
  const fromPct = usage.tradingCapital > 0 ? (usage.tradingCapital * settings.risk_per_trade_pct) / 100 : null
  const preview = fromDraft(d)
  const usdOk = d.unit === 'pct' || ((num(d.usd) ?? 0) > 0)

  function save() {
    setRaw(fromDraft(d))
    setRiskUnit(d.unit)
    setRiskUsd(d.unit === 'usd' && d.usd.trim() ? d.usd.trim() : riskUsd || null)
    onClose()
  }
  function switchUnit(u: 'pct' | 'usd') {
    // First switch to dollars: start from what the percent means in dollars (as the Trade Planner does).
    setD(x => ({ ...x, unit: u, usd: u === 'usd' && !x.usd && fromPct != null ? String(Math.round(fromPct)) : x.usd }))
  }
  const field = (label: string, value: string, onChange: (v: string) => void, hint: string, id: string) => (
    <div className="field" key={id}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" inputMode="decimal" dir="ltr" value={value} onChange={e => onChange(e.target.value)} />
      <div className="hint">{hint}</div>
    </div>
  )
  const stratLabel = (k: PlanStrategy) => t('{s} target (R)', { s: t(strategyName(k)) })

  return (
    <Modal title={t('Plan settings')} subtitle={t('Saved to your account; the Trade Planner uses the same risk unit.')} onClose={onClose}>
      <div className="plan-settings">
        <div className="plan-sub">{t('Risk unit')}</div>
        <div className="field">
          <div className="input-unit">
            {d.unit === 'usd'
              ? <input type="text" inputMode="decimal" dir="ltr" value={d.usd} onChange={e => set('usd', e.target.value)} aria-label={t('Risk per trade ($)')} />
              : <input type="text" dir="ltr" value={`${settings.risk_per_trade_pct}%`} readOnly aria-label={t('Risk per trade (%)')} />}
            <div className="unit-toggle" role="group" aria-label={t('Risk unit')}>
              <button type="button" aria-pressed={d.unit === 'pct'} className={d.unit === 'pct' ? 'active' : ''} onClick={() => switchUnit('pct')}>%</button>
              <button type="button" aria-pressed={d.unit === 'usd'} className={d.unit === 'usd' ? 'active' : ''} onClick={() => switchUnit('usd')}>$</button>
            </div>
          </div>
          <div className="hint">{d.unit === 'usd'
            ? <Tx k="The course suggests starting with a {usd} risk unit (risk-full@00:15-00:21)." v={{ usd: usdTxt(SUGGESTED_RISK_USD) }} />
            : t('Percent of the account from the Risk page; switch to $ for a fixed risk unit.')}</div>
          {!usdOk && <div className="form-result error">{t('Risk amount must be more than $0.')}</div>}
        </div>

        <div className="plan-sub">{t('Targets')}</div>
        <div className="form-grid">
          {field(t('Plan minimum reward:risk (R)'), d.minRR, v => set('minRR', v), t('At least {min}R (risk-full@15:03-15:24); every target is raised to it', { min: 1.5 }), 'ps-minrr')}
          {TARGET_KEYS.filter(k => k !== 'boll2').map(k => field(stratLabel(k), d.targets[k], v => setTarget(k, v),
            t('Course default {r}R · saved as {s}R', { r: String(DEFAULT_PLAN_SETTINGS.targets[k]), s: String(preview.targets[k]) }), `ps-t-${k}`))}
          <div className="field">
            <label htmlFor="ps-t-boll2">{stratLabel('boll2')}</label>
            <select id="ps-t-boll2" value={d.targets.boll2.trim() === 'mid' ? 'mid' : 'r'} onChange={e => setTarget('boll2', e.target.value === 'mid' ? 'mid' : String(Math.max(preview.minRR, 2)))}>
              <option value="mid">{t('The middle band (course)')}</option>
              <option value="r">{t('A fixed R multiple')}</option>
            </select>
            {d.targets.boll2.trim() !== 'mid' && <input type="text" inputMode="decimal" dir="ltr" value={d.targets.boll2} onChange={e => setTarget('boll2', e.target.value)} aria-label={stratLabel('boll2')} />}
            <div className="hint">{t('The lesson exits at the middle band, or at 2R from the actual stop (bollinger@19:14-19:38)')}</div>
          </div>
        </div>

        <div className="plan-sub">{t('Rules')}</div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="ps-da">{t('Day After stop')}</label>
            <select id="ps-da" value={d.dayAfterStop} onChange={e => set('dayAfterStop', e.target.value === 'twoThirds' ? 'twoThirds' : 'full')}>
              <option value="full">{t('The first 30-minute candle’s low (course)')}</option>
              <option value="twoThirds">{t('Two-thirds of the candle (same R, closer target)')}</option>
            </select>
            <div className="hint">{t('The lesson’s variant keeps the R multiple on a smaller risk (day-after@06:13-07:19)')}</div>
          </div>
          {field(t('SC Swing stop-limit cap (%)'), d.stpLmtPct, v => set('stpLmtPct', v), t('0.5–5% above the trigger (lesson example 3.37 → 3.45)'), 'ps-stplmt')}
          {field(t('Bollinger band width (K)'), d.bollK, v => set('bollK', v), t('2–3; the lesson uses 2.1 (bollinger@14:44-14:52)'), 'ps-k')}
          {field(t('Bollinger option 2 offset, index ETFs (%)'), d.b2Index, v => set('b2Index', v), t('1–3%; the lesson uses 1% for SPY and QQQ'), 'ps-b2i')}
          {field(t('Bollinger option 2 offset, stocks (%)'), d.b2Stock, v => set('b2Stock', v), t('1–3%; the lesson uses 2% for stocks'), 'ps-b2s')}
          {field(t('Commission per side ($)'), d.commission, v => set('commission', v), t('The lesson’s broker charges about $2.50 a side'), 'ps-comm')}
        </div>

        <div className="plan-sub">{t('Telegram alerts')}</div>
        <label className="check plan-check-toggle"><input type="checkbox" checked={d.statusAlerts} onChange={e => set('statusAlerts', e.target.checked)} /> {t('Also send status changes (triggered, stopped, target, end of day, expired)')}</label>
        <label className="check plan-check-toggle"><input type="checkbox" checked={d.mute} onChange={e => set('mute', e.target.checked)} /> {t('Mute SCM alerts while the data is delayed')}</label>

        <div className="form-actions plan-settings-actions">
          <button type="button" className="btn secondary plan-btn" onClick={() => setD(toDraft(DEFAULT_PLAN_SETTINGS, d.unit, d.usd))}>{t('Course defaults')}</button>
          <button type="button" className="btn secondary plan-btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="button" className="btn plan-btn" disabled={!usdOk} onClick={save}>{t('Save')}</button>
        </div>
      </div>
    </Modal>
  )
}
