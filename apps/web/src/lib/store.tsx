import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { useT } from './i18n'
import { api, type Prefs } from './data'
import { contributedCapital, riskUsage, type RiskUsage } from './calc'
import { DEFAULT_SETTINGS, type AccountSettings, type CashFlow, type Trade, type TradeInput, type WatchItem } from './types'
import { dbErrorKey } from './validate'
import { cachedPrefs, cachePrefs, legacyPrefs } from './prefs'
import { INITIAL_LOAD_STATE, isFirstLoad, loadReducer, reloadGate, type LoadStatus } from './loadState'

interface Store {
  /** True only until the first load finishes (success or failure); reloads after a save do not set it. */
  loading: boolean
  /** Raw message of the last failed load, or null. Show it only behind a "details" toggle. */
  error: string | null
  /** 'loading' | 'ready' | 'error' for the latest load attempt. */
  status: LoadStatus
  /**
   * True once a load succeeded. Until then settings/trades/cashFlows are placeholders
   * (DEFAULT_SETTINGS, empty lists) and money screens must not show numbers from them.
   */
  hasData: boolean
  /** Epoch ms of the last successful load. */
  loadedAt: number | null
  /** Load the account data again (used by the "Try again" button). */
  retry(): Promise<void>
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
  const [load, dispatchLoad] = useReducer(loadReducer, INITIAL_LOAD_STATE)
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

  // Reloads can overlap (a save and a "Try again"). Only the newest one may apply its data or its failure, so a slow old
  // request can neither put older data on screen nor report "the last refresh failed" over fresh data.
  const gate = useRef(reloadGate()).current
  const reload = useCallback(async () => {
    const id = gate.begin()
    dispatchLoad({ type: 'start' })
    try {
      const [s, t, w, f] = await Promise.all([api.getSettings(), api.listTrades(), api.listWatchlist(), api.listCashFlows()])
      if (!gate.isLatest(id)) return
      setSettings(s); setTrades(t); setWatchlist(w); setCashFlows(f ?? []); setFlowsAvailable(f != null)
      dispatchLoad({ type: 'success', at: Date.now() })
    } catch (e) {
      if (!gate.isLatest(id)) return
      dispatchLoad({ type: 'failure', error: (e as Error)?.message ?? String(e) })
    }
  }, [gate])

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
      const msg = (e as Error).message
      const key = dbErrorKey(msg)
      notify(key ? t(key) : t('Error: {msg}', { msg }))
      throw e
    }
  }, [reload, notify, t])

  const value = useMemo<Store>(() => ({
    loading: isFirstLoad(load), error: load.error, status: load.status, hasData: load.hasData, loadedAt: load.loadedAt, retry: reload,
    settings, trades, watchlist, toast, notify, reload,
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
  }), [load, settings, trades, watchlist, cashFlows, flowsAvailable, prefs, prefsSynced, setPref, toast, notify, reload, run, t])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}
