import { useState, type FormEvent } from 'react'
import { useStore } from '../lib/store'
import { canShowAccountData } from '../lib/loadState'
import { AccountDataUnavailable } from './PortfolioSummary'
import { useLang, useT } from '../lib/i18n'
import { money, signedMoney, tone } from '../lib/format'
import { parseNum, roundToScale } from '../lib/validate'
import { availableCash, checkWithdrawal } from '../lib/portfolio'
import { missingExitTrades } from '../lib/calc'

const today = () => new Date().toLocaleDateString('en-CA')

/** Deposits and withdrawals after the starting capital. They change equity, risk limits and cash, not P&L. */
/** Amounts here come from the account settings and equity, which are placeholders until the account data loads. */
export const CASH_KEYS = Object.freeze({
  available: 'Available cash {v} (capital minus the cost of open holdings): the most you can withdraw.',
  negative: 'Available cash is negative ({v}): open holdings cost more than the recorded capital. Check the recorded deposits, withdrawals and trades.',
  unknown: 'Available cash is not known while short sales are open, so a withdrawal is capped at the account equity ({v}).',
  /** Hebrew in portfolio-he.ts (with the other missing-exit texts). */
  assumes: 'Available cash assumes {n} closed trades without an exit price closed at break-even. Add their exit prices for the real figure.',
})
export default function CashFlowsCard() {
  if (!canShowAccountData(useStore())) return <AccountDataUnavailable />
  return <CashFlows />
}

function CashFlows() {
  const t = useT()
  const { lang } = useLang()
  const { cashFlows, flowsAvailable, addCashFlow, deleteCashFlow, settings, capital, usage, trades } = useStore()
  // The same cash figure the portfolio screen shows (portfolioSnapshot), so a withdrawal never takes money that is in
  // open holdings. Existing entries can always be deleted, even when that leaves the cash below zero.
  const cash = availableCash(trades, capital)
  // Closed trades without an exit price count as break-even in cash and equity (formula unchanged): say so.
  const missingExits = missingExitTrades(trades).length
  const [kind, setKind] = useState<'in' | 'out'>('in')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const dateLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(lang === 'he' ? 'he-IL' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' })

  async function submit(e: FormEvent) {
    e.preventDefault()
    // Rounded to cents first, as cash_flows.amount (numeric(14,2), amount <> 0) stores it: 0.004 would become 0.
    const raw = parseNum(amount)
    const v = raw == null ? null : roundToScale(raw, 2)
    if (v == null || !(v > 0) || v > 1e9) { setError(t('Enter a positive amount.')); return }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) { setError(t('Choose a date that is not in the future.')); return }
    if (kind === 'out') {
      const c = checkWithdrawal(v, cash, usage.equity)
      if (!c.ok) { setError(t(c.key, { v: money(c.vars.v) })); return }
    }
    setError(null); setBusy(true)
    try {
      await addCashFlow({ flow_date: date, amount: kind === 'in' ? v : -v, note: note.trim().slice(0, 200) || null })
      setAmount(''); setNote('')
    } catch { /* the store shows the error */ } finally { setBusy(false) }
  }
  async function remove(id: string) {
    if (!window.confirm(t('Delete this entry?'))) return
    try { await deleteCashFlow(id) } catch { /* the store shows the error */ }
  }

  return (
    <details className="card cash-flows">
      <summary className="card-head">
        <div><h2 className="card-title">{t('Deposits and withdrawals')}</h2>
          <p className="subtle">{t('Starting capital {s} · net deposits {d} · contributed {c}', { s: money(settings.starting_capital), d: signedMoney(capital - settings.starting_capital), c: money(capital) })}</p>
          {/* Shown on the closed card too: a negative cash balance needs attention whether or not the form is open. */}
          {cash != null && cash < 0 && <p className="risk-note danger" role="alert"><span aria-hidden="true">! </span>{t(CASH_KEYS.negative, { v: money(cash) })}</p>}</div>
      </summary>
      {!flowsAvailable ? (
        <p className="risk-note">{t('Run the cash_flows_prefs migration in Supabase to record deposits and withdrawals.')}</p>
      ) : (
        <>
          <form className="cash-form" onSubmit={submit}>
            <div className="field"><label htmlFor="cf-kind">{t('Type')}</label>
              <select id="cf-kind" value={kind} onChange={e => setKind(e.target.value as 'in' | 'out')}><option value="in">{t('Deposit')}</option><option value="out">{t('Withdrawal')}</option></select></div>
            <div className="field"><label htmlFor="cf-amount">{t('Amount ($)')}</label>
              <input id="cf-amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="500" /></div>
            <div className="field"><label htmlFor="cf-date">{t('Date')}</label>
              <input id="cf-date" type="date" value={date} max={today()} onChange={e => setDate(e.target.value)} /></div>
            <div className="field"><label htmlFor="cf-note">{t('Note')}</label>
              <input id="cf-note" value={note} maxLength={200} onChange={e => setNote(e.target.value)} placeholder={t('Optional')} /></div>
            <button className="btn" disabled={busy}>{t(kind === 'in' ? 'Record deposit' : 'Record withdrawal')}</button>
          </form>
          {kind === 'out' && !(cash != null && cash < 0) && <p className="hint">{cash == null ? t(CASH_KEYS.unknown, { v: money(usage.equity) }) : t(CASH_KEYS.available, { v: money(cash) })}</p>}
          {missingExits > 0 && <p className="hint warn"><span aria-hidden="true">! </span>{t(CASH_KEYS.assumes, { n: missingExits })}</p>}
          {error && <p className="risk-note danger" role="alert">{error}</p>}
          {cashFlows.length === 0 ? <div className="empty">{t('No deposits or withdrawals recorded.')}</div> : (
            <div className="table-scroll"><table>
              <thead><tr><th>{t('Date')}</th><th>{t('Type')}</th><th className="num">{t('Amount')}</th><th>{t('Note')}</th><th /></tr></thead>
              <tbody>{[...cashFlows].reverse().map(f => <tr key={f.id}>
                <td>{dateLabel(f.flow_date)}</td><td>{t(f.amount > 0 ? 'Deposit' : 'Withdrawal')}</td>
                <td className={`num ${tone(f.amount)}`}>{signedMoney(f.amount)}</td><td>{f.note ?? ''}</td>
                <td><button className="btn secondary sm" onClick={() => remove(f.id)}>{t('Delete')}</button></td>
              </tr>)}</tbody>
            </table></div>
          )}
          <p className="hint">{t('Deposits and withdrawals change equity, cash and risk limits on their date. They are not profit or loss.')}</p>
        </>
      )}
    </details>
  )
}
