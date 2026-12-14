import ScrollableTable from './living/ScrollableTable'
import { pct, rMult, signedMoney, tone } from '../lib/format'
import { useT } from '../lib/i18n'
import { EMOTIONS, MISTAKES, checklistRows, cleanRow, tagRows, type TagRow } from '../lib/tradeReview'
import type { Trade } from '../lib/types'

function Rows({ title, rows, empty }: { title: string; rows: TagRow[]; empty: string }) {
  const t = useT()
  return (
    <section className="card journal-panel">
      <h2>{title}</h2>
      {rows.length === 0 ? <p>{empty}</p> : (
        <ScrollableTable label={title}>
          <table className="journal-summary-table">
            <thead><tr><th>{t('Tag')}</th><th>{t('Trades')}</th><th>{t('Win rate')}</th><th>{t('Avg R')}</th><th>{t('Net P&L')}</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td>{t(r.label)}</td>
                  <td>{r.trades}</td>
                  <td><bdi>{pct(r.winRate, 0)}</bdi></td>
                  <td className={tone(r.avgR ?? 0)}><bdi>{rMult(r.avgR)}</bdi></td>
                  <td className={tone(r.net)}><bdi>{signedMoney(r.net)}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
      )}
    </section>
  )
}

/** What mistakes and emotions cost, and whether trades that met every rule did better. Closed trades with a known
 * result, in the journal's current selection. */
export default function JournalReview({ trades }: { trades: Trade[] }) {
  const t = useT()
  const mistakes = tagRows(trades, 'mistakes', MISTAKES)
  const clean = cleanRow(trades)
  const emotions = tagRows(trades, 'emotions', EMOTIONS)
  const rules = checklistRows(trades)
  const ruleRows = [rules.all, rules.some].filter(r => r.trades > 0)
  return (
    <div className="journal-grid">
      <Rows title={t('What mistakes cost')} rows={clean.trades ? [...mistakes, clean] : mistakes} empty={t('No closed trade has a mistake tagged yet. Tag mistakes when you close or edit a trade.')} />
      <Rows title={t('Results by emotion')} rows={emotions} empty={t('No closed trade has an emotion tagged yet.')} />
      <section className="card journal-panel">
        <h2>{t('Rules checklist')}</h2>
        <p>{t('{n} of {m} closed trades have a full checklist.', { n: rules.reviewed, m: rules.closed })}</p>
        {ruleRows.length > 0 && (
          <ScrollableTable label={t('Rules checklist')}>
            <table className="journal-summary-table">
              <thead><tr><th>{t('Checklist')}</th><th>{t('Trades')}</th><th>{t('Win rate')}</th><th>{t('Avg R')}</th><th>{t('Net P&L')}</th></tr></thead>
              <tbody>
                {ruleRows.map(r => (
                  <tr key={r.id}>
                    <td>{t(r.label)}</td><td>{r.trades}</td><td><bdi>{pct(r.winRate, 0)}</bdi></td>
                    <td className={tone(r.avgR ?? 0)}><bdi>{rMult(r.avgR)}</bdi></td><td className={tone(r.net)}><bdi>{signedMoney(r.net)}</bdi></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
        )}
        <p className="journal-caution">{t('A check of your own records against the lesson rules, not a recommendation. Few trades say little.')}</p>
      </section>
    </div>
  )
}

/** Small tags under a journal row's notes. */
export function ReviewTags({ trade }: { trade: Trade }) {
  const t = useT()
  const label = (opts: typeof MISTAKES, id: string) => t(opts.find(o => o.id === id)?.label ?? id)
  if (!trade.mistakes?.length && !trade.emotions?.length) return null
  return (
    <span className="review-tags">
      {trade.mistakes?.map(id => <span key={`m-${id}`} className="review-tag mistake">{label(MISTAKES, id)}</span>)}
      {trade.emotions?.map(id => <span key={`e-${id}`} className="review-tag">{label(EMOTIONS, id)}</span>)}
    </span>
  )
}
