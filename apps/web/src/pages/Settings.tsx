import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useStore } from '../lib/store'
import { useT } from '../lib/i18n'
import { isDemo, resetDemo, signOut, supabase } from '../lib/data'
import { EQUITY_FORMULA_KEY, tradePnl } from '../lib/calc'
import type { Trade } from '../lib/types'
import { SettingsFields } from './Risk'
import { downloadFullBackup, type BackupClient } from '../lib/backup'
import SystemStatus from '../components/SystemStatus'
import Explain from '../components/Explain'
import { AccountDataUnavailable } from '../components/PortfolioSummary'
import { canShowAccountData } from '../lib/loadState'

export function downloadTradesCsv(trades: Trade[]) {
  const cols = ['symbol', 'company', 'direction', 'status', 'entry_price', 'stop_loss', 'take_profit', 'quantity', 'exit_price', 'best_price', 'eod_price', 'fees', 'pnl', 'opened_at', 'closed_at', 'setup', 'notes', 'created_at'] as const
  const esc = (v: unknown) => {
    if (v == null) return ''
    let s = String(v)
    if (/^[=+\-@]/.test(s) && isNaN(Number(s))) s = "'" + s // guard against spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = trades.map(t => cols.map(c => esc(c === 'pnl' ? (t.status === 'CLOSED' ? tradePnl(t)?.toFixed(2) ?? '' : '') : t[c])).join(','))
  const blob = new Blob([[cols.join(','), ...rows].join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `toledo-trading-team-trades-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Before the first successful load the store holds DEFAULT_SETTINGS (starting capital 1,000). Showing or saving those
 * would overwrite the real settings, so the page waits for the account data. */
export default function Settings({ email }: { email: string | null }) {
  if (!canShowAccountData(useStore())) return <AccountDataUnavailable />
  return <SettingsPage email={email} />
}

function SettingsPage({ email }: { email: string | null }) {
  const { settings, trades, saveSettings } = useStore()
  const { hash } = useLocation()
  // /settings#data (from "More") lands on the Data card.
  useEffect(() => {
    if (!hash) return
    document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ block: 'start' })
  }, [hash])
  const t = useT()
  const [backup, setBackup] = useState<'idle' | 'busy' | 'error'>('idle')
  const runBackup = async () => {
    if (!supabase || backup === 'busy') return
    setBackup('busy')
    try {
      await downloadFullBackup(supabase as unknown as BackupClient)
      setBackup('idle')
    } catch {
      setBackup('error')
    }
  }
  return (
    <section className="grid two-col">
      <div className="stack">
        <article className="card">
          <div className="card-head"><div><div className="card-title">{t('Account')}</div><Explain><p className="subtle">{t(EQUITY_FORMULA_KEY)}</p></Explain></div></div>
          <SettingsFields fields={[{ key: 'starting_capital', label: 'Starting capital ($)', min: 0, hint: 'The amount you started with. Record later deposits and withdrawals on My portfolio.' }]} />
          <label className="check" style={{ marginTop: 16 }}>
            <input type="checkbox" checked={settings.fractional_shares} onChange={e => saveSettings({ ...settings, fractional_shares: e.target.checked }).catch(() => {})} />
            {t('Allow fractional shares in position sizing')}
          </label>
        </article>
        <article className="card" id="data" style={{ scrollMarginTop: 16 }}>
          <div className="card-head"><div className="card-title">{t('Data')}</div></div>
          <div className="btn-row">
            <button className="btn secondary" onClick={() => downloadTradesCsv(trades)}>{t('Export trades (CSV)')}</button>
            {!isDemo && <button className="btn secondary" disabled={backup === 'busy'} onClick={runBackup}>{t(backup === 'busy' ? 'Preparing backup…' : 'Download full backup (JSON)')}</button>}
            {isDemo && <button className="btn danger" onClick={() => { if (confirm(t('Erase all demo data in this browser and restore the sample trades?'))) { resetDemo(); location.reload() } }}>{t('Reset demo data')}</button>}
          </div>
          {!isDemo && <Explain><p className="subtle">{t('The full backup holds every table of your account: trades, deposits, settings, research and long-term inputs.')}</p></Explain>}
          {backup === 'error' && <div className="risk-note">{t('The backup failed. Check the connection and try again.')}</div>}
        </article>
      </div>
      <article className="card">
        <div className="card-head"><div className="card-title">{t('Session')}</div></div>
        <dl className="kv">
          <dt>{t('Mode')}</dt><dd>{isDemo ? t('Demo · browser storage') : 'Supabase'}</dd>
          <dt>{t('Signed in as')}</dt><dd>{email ?? '—'}</dd>
          <dt>{t('Trades stored')}</dt><dd>{trades.length}</dd>
        </dl>
        <div style={{ marginTop: 16 }}>
          <div className="card-title" style={{ marginBottom: 6 }}>{t('System status')}</div>
          <SystemStatus />
        </div>
        {isDemo ? (
          <div className="risk-note">{t('Demo mode stores data only in this browser. Add your Supabase URL and anon key to apps/web/.env to sync across devices.')}</div>
        ) : (
          <div style={{ marginTop: 18 }}><button className="btn secondary" onClick={() => signOut()}>{t('Sign out')}</button></div>
        )}
      </article>
    </section>
  )
}
