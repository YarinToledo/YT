import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useT } from './i18n'
import { api, type Prefs } from './data'
import { contributedCapital, riskUsage, type RiskUsage } from './calc'
import { DEFAULT_SETTINGS, type AccountSettings, type CashFlow, type Trade, type TradeInput, type WatchItem } from './types'
import { cachedPrefs, cachePrefs, legacyPrefs } from './prefs'

interface Store {
  loading: boolean
  error: string | null
  settings: AccountSettings
  trades: Trade[]
  watchlist: WatchItem[]
  usage: RiskUsage
  /** Deposits and withdrawals; empty when the migration is missing (flowsAvailable = false). */
  cashFlows: CashFlow[]
  flowsAvailable: boolean
  /** Starting capital plus net deposits. */
  capital: number
  addCashFlow(f: Omit<CashFlow, 'id'>): Promise<void>
  deleteCashFlow(id: string): Promise<void>
  prefs: Prefs
  /** Saved to the account when available (prefsSynced), always cached in this browser. */
  prefsSynced: boolean
  setPref(key: string, value: unknown): void
  toast: string | null
  notify(msg: string): void
  saveSettings(s: AccountSettings): Promise<void>
  createTrade(t: TradeInput): Promise<void>
  updateTrade(id: string, patch: Partial<TradeInput>): Promise<void>
  deleteTrade(id: string): Promise<void>
  addWatch(item: Omit<WatchItem, 'created_at'>): Promise<void>
  removeWatch(symbol: string): Promise<void>
  reload(): Promise<void>
}

const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const t = useT()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState<AccountSettings>(DEFAULT_SETTINGS)
  const [trades, setTrades] = useState<Trade[]>([])
  const [watchlist, setWatchlist] = useState<WatchItem[]>([])
  const [toast, setToast] = useState<string | null>(null)
  const [cashFlows, setCashFlows] = useState<CashFlow[]>([])
  const [flowsAvailable, setFlowsAvailable] = useState(true)
  const [prefs, setPrefs] = useState<Prefs>(cachedPrefs)
  const [prefsSynced, setPrefsSynced] = useState(false)
  const prefsRef = useRef(prefs)
  const saveTimer = useRef<number | undefined>(undefined)

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(t => (t === msg ? null : t)), 3200)
  }, [])

  const reload = useCallback(async () => {
    try {
      const [s, t, w, f] = await Promise.all([api.getSettings(), api.listTrades(), api.listWatchlist(), api.listCashFlows()])
      setSettings(s); setTrades(t); setWatchlist(w); setCashFlows(f ?? []); setFlowsAvailable(f != null); setError(null)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { reload() }, [reload])

  // Preferences: the account copy wins; a first sync uploads what this browser already had.
  useEffect(() => {
    let alive = true
    api.getPrefs().then(async remote => {
      if (!alive || remote == null) return
      let next = remote
      if (Object.keys(remote).length === 0) {
        next = { ...legacyPrefs(), ...prefsRef.current }
        if (Object.keys(next).length) await api.savePrefs(next).catch(() => {})
      }
      prefsRef.current = next; setPrefs(next); cachePrefs(next); setPrefsSynced(true)
    }).catch(() => { /* stay on the browser copy */ })
    return () => { alive = false }
  }, [])

  const setPref = useCallback((key: string, value: unknown) => {
    const next = { ...prefsRef.current }
    if (value === undefined || value === null) delete next[key]; else next[key] = value
    prefsRef.current = next; setPrefs(next); cachePrefs(next)
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => { if (prefsSynced) api.savePrefs(prefsRef.current).catch(() => {}) }, 600)
  }, [prefsSynced])

  /** Run a mutation, surface errors as a toast, and rethrow so forms can stay open. */
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn()
      await reload()
      if (ok) notify(ok)
    } catch (e) {
      notify(t('Error: {msg}', { msg: (e as Error).message }))
      throw e
    }
  }, [reload, notify, t])

  const value = useMemo<Store>(() => ({
    loading, error, settings, trades, watchlist, toast, notify, reload,
    usage: riskUsage(settings, trades, new Date(), cashFlows),
    cashFlows, flowsAvailable, capital: contributedCapital(settings, cashFlows),
    addCashFlow: f => run(() => api.addCashFlow(f), t(f.amount > 0 ? 'Deposit recorded' : 'Withdrawal recorded')),
    deleteCashFlow: id => run(() => api.deleteCashFlow(id), t('Entry deleted')),
    prefs, prefsSynced, setPref,
    saveSettings: s => run(() => api.saveSettings(s), t('Settings saved')),
    createTrade: tr => run(() => api.createTrade(tr), t(tr.status === 'OPEN' ? '{s} position opened' : '{s} saved as planned', { s: tr.symbol })),
    updateTrade: (id, p) => run(() => api.updateTrade(id, p), t('Trade updated')),
    deleteTrade: id => run(() => api.deleteTrade(id), t('Trade deleted')),
    addWatch: w => run(() => api.addWatch(w), t('{s} added to watchlist', { s: w.symbol })),
    removeWatch: s => run(() => api.removeWatch(s), t('{s} removed', { s })),
  }), [loading, error, settings, trades, watchlist, cashFlows, flowsAvailable, prefs, prefsSynced, setPref, toast, notify, reload, run, t])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}
