import { useT } from '../lib/i18n'
import { CHECKLIST_RULES, CHECKLIST_VERSION, EMOTIONS, MISTAKES, checklistScore, toggleTag, type Checklist, type ReviewOption } from '../lib/tradeReview'

export interface ReviewValue { mistakes: string[]; emotions: string[]; checklist: Checklist | null }

function Chips({ legend, options, value, onChange }: { legend: string; options: readonly ReviewOption[]; value: string[]; onChange(v: string[]): void }) {
  const t = useT()
  return (
    <fieldset className="review-group">
      <legend>{legend}</legend>
      <div className="review-chips">
        {options.map(o => {
          const on = value.includes(o.id)
          return <button key={o.id} type="button" className={`review-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => onChange(toggleTag(value, o.id, options))}>{t(o.label)}</button>
        })}
      </div>
    </fieldset>
  )
}

/** Mistakes, emotions and the rules checklist of one trade, in the trade dialog. The checklist is empty (null) until the
 * first rule is ticked; from then every rule is answered, an unticked one as "not met". */
export default function TradeReviewFields({ value, onChange, open }: { value: ReviewValue; onChange(v: ReviewValue): void; open: boolean }) {
  const t = useT()
  const score = checklistScore(value.checklist)
  const tick = (id: string, on: boolean) => {
    const items = Object.fromEntries(CHECKLIST_RULES.map(r => [r.id, value.checklist?.items[r.id] ?? false]))
    items[id] = on
    onChange({ ...value, checklist: { v: CHECKLIST_VERSION, items } })
  }
  const count = value.mistakes.length + value.emotions.length + (value.checklist ? 1 : 0)
  return (
    <details className="field full review" open={open}>
      <summary>{t('Trade review')}{count > 0 && <span className="review-count"> · {value.checklist ? t('{m} of {n} rules met', { m: score.met, n: score.total }) : t('Checklist not filled')}{value.mistakes.length > 0 && <> · {value.mistakes.length === 1 ? t('1 mistake') : t('{n} mistakes', { n: value.mistakes.length })}</>}</span>}</summary>
      <fieldset className="review-group">
        <legend>{t('Rules checklist')}</legend>
        <ul className="review-rules">
          {CHECKLIST_RULES.map(r => (
            <li key={r.id}><label><input type="checkbox" checked={value.checklist?.items[r.id] === true} onChange={e => tick(r.id, e.target.checked)} /> {t(r.label)}</label></li>
          ))}
        </ul>
        <div className="hint">
          {value.checklist ? <>{t('{m} of {n} rules met', { m: score.met, n: score.total })} · <button type="button" className="link-btn" onClick={() => onChange({ ...value, checklist: null })}>{t('Clear checklist')}</button></>
            : t('Not filled yet. Once you tick a rule, an unticked rule counts as not met.')}
        </div>
      </fieldset>
      <Chips legend={t('Mistakes')} options={MISTAKES} value={value.mistakes} onChange={mistakes => onChange({ ...value, mistakes })} />
      <Chips legend={t('Emotions')} options={EMOTIONS} value={value.emotions} onChange={emotions => onChange({ ...value, emotions })} />
    </details>
  )
}
