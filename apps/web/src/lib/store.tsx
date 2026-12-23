import {follow5,remember5,previous5,compareUsage,type Cached5,type Brief5} from './live5'
import {readBackend5,type Summary51,type Closing5} from './backend5'
import { accountRead } from './accountRead'
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { useT } from './i18n'
import { api, isDemo, type Prefs } from './data'
import { contributedCapital, riskUsage, type RiskUsage } from './calc'
import { DEFAULT_SETTINGS, type AccountSettings, type CashFlow, type Trade, type TradeInput, type WatchItem } from './types'
import { dbErrorKey } from './validate'
import { cachedPrefs, cachePrefs, legacyPrefs } from './prefs'
import { INITIAL_LOAD_STATE, isFirstLoad, loadReducer, reloadGate, type LoadStatus } from './loadState'

interface Store {
  deferred6:boolean
  live5:boolean
  risk5:'server'|'local'|'mismatch'
  summary51?:Summary51
  briefs5:Brief5[]
  cached5:Cached5|null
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
  backendClosing: Closing5 | null | undefined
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

export function StoreProvider({ children,userId="" }: { children: ReactNode; userId?:string }) {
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
  const dirtyPrefs = useRef(false)
  const savingPrefs = useRef(Promise.resolve())
  const saveTimer = useRef<number | undefined>(undefined)

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast(t => (t === msg ? null : t)), 3200)
  }, [])

  // Reloads can overlap (a save and a "Try again"). Only the newest one may apply its data or its failure, so a slow old
  // request can neither put older data on screen nor report "the last refresh failed" over fresh data.
  const gate = useRef(reloadGate()).current
  const revision = useRef<string|null>(null)
  const [backendClosing,setBackendClosing]=useState<Closing5|null>()
  const [risk,setRisk]=useState<RiskUsage>()
  const [summary51,setSummary51]=useState<Summary51>()
  const [briefs5,setBriefs]=useState<Brief5[]>([])
  const [deferred6,setDeferred6]=useState(false)
  const [live5,setLive]=useState(false)
  const cached5=useMemo(()=>previous5(userId),[userId])
  const previous = useRef('')
  const pending = useRef(false)
  const refresh = useCallback(async (background=false) => {
    if (background && pending.current) return
    pending.current = true
    const id = gate.begin()
    if (!background) dispatchLoad({ type: 'start' })
    try {
      const batch = await readBackend5(background ? revision.current : null)
      if (!gate.isLatest(id) || batch?.same) return
      const [s, t, w, f] = batch ? [batch.settings,batch.trades,batch.watch,batch.flows] : await accountRead(signal => Promise.all([
        api.getSettings(signal), api.listTrades(signal), api.listWatchlist(signal), api.listCashFlows(signal),
      ]))
      if (!gate.isLatest(id)) return
      revision.current=batch?.revision??null
      setBackendClosing(batch?.closing)
      setSummary51(batch?.summary51)
      setRisk(batch?.risk)
      setBriefs(batch?.briefs??[])
      remember5(userId,batch?.closing)
      const signature = batch ? batch.revision : JSON.stringify([s,t,w,f])
      if (background && previous.current === signature) return
      previous.current = signature
      // Keep memoized account calculations intact on market-only changes.
      setSettings(prev=>stable6(prev,s)); setTrades(prev=>stable6(prev,t))
      setWatchlist(prev=>stable6(prev,w)); setCashFlows(prev=>stable6(prev,f ?? [])); setFlowsAvailable(f != null)
      dispatchLoad({ type: 'success', at: Date.now() })
    } catch (e) {
      if (!gate.isLatest(id)) return
      revision.current=null
      previous.current = ''
      dispatchLoad({ type: 'failure', error: (e as Error)?.message ?? String(e) })
    } finally {
      if (gate.isLatest(id)) pending.current = false
    }
  }, [gate,userId])
  const reload = useCallback(() => refresh(), [refresh])
  useEffect(() => {
    if (isDemo) return
    let alive = true
    let last = 0
    const sync = () => {
      if (document.hidden || Date.now()-last < 3000 || document.querySelector('input:focus, textarea:focus, select:focus, dialog[open], [contenteditable]:focus')) return
      last = Date.now()
      void refresh(true)
      const before = prefsRef.current
      if (prefsSynced && !dirtyPrefs.current) {
        void api.getPrefs().then(remote => {
          if (!alive || !remote || dirtyPrefs.current || prefsRef.current !== before || JSON.stringify(remote) === JSON.stringify(before)) return
          prefsRef.current = remote
          setPrefs(remote)
          cachePrefs(remote)
        }).catch(() => { /* keep the last confirmed preference set */ })
      }
    }
    const timer = window.setInterval(sync, 20000)
    window.addEventListener('focus',sync)
    window.addEventListener('online',sync)
    document.addEventListener('visibilitychange',sync)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('focus',sync)
      window.removeEventListener('online',sync)
      document.removeEventListener('visibilitychange',sync)
    }
  }, [refresh,prefsSynced])

  useEffect(() => {
    if(!userId)return
    let active=true, timer=0, deferred=false
    function schedule(){
      if(!active)return
      window.clearTimeout(timer)
      timer=window.setTimeout(()=>{
        if(!active)return
        if(document.hidden||document.querySelector('input:focus,textarea:focus,select:focus,dialog[open],[contenteditable]:focus')){
          deferred=true;setDeferred6(true);setLive(false);return
        }
        if(pending.current){schedule();return}
        deferred=false;setDeferred6(false);setLive(connected)
        void refresh(true)
      },90)
    }
    let connected=false
    const resume=()=>{if(deferred)schedule()}
    const events=['focusout','close','visibilitychange']
    for(const e of events)document.addEventListener(e,resume,true)
    const stop=follow5(userId,schedule,ok=>{connected=ok;setLive(ok&&!deferred)})
    return ()=>{active=false;window.clearTimeout(timer);stop();for(const e of events)document.removeEventListener(e,resume,true)}
  },[refresh,userId])
  useEffect(() => { if(userId||isDemo)void reload() }, [reload,userId])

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
    dirtyPrefs.current = true
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      if (!prefsSynced) return
      savingPrefs.current = savingPrefs.current.then(async () => {
        if (prefsRef.current !== next) return
        await api.savePrefs(next)
        if (prefsRef.current === next) dirtyPrefs.current = false
      }).catch(() => notify('שמירת ההעדפות בענן נכשלה. השינויים נשמרו במכשיר בלבד.'))
    }, 600)
  }, [prefsSynced,notify])
  useEffect(() => () => window.clearTimeout(saveTimer.current), [])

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

  const localRisk=useMemo(()=>riskUsage(settings,trades,new Date(),cashFlows),[settings,trades,cashFlows])
  const matched=compareUsage(localRisk,risk)
  const value = useMemo<Store>(() => ({
    deferred6,live5,risk5:matched?'server':risk?'mismatch':'local',briefs5,cached5,summary51:load.error?undefined:summary51,
    backendClosing, loading: isFirstLoad(load), error: load.error, status: load.status, hasData: load.hasData, loadedAt: load.loadedAt, retry: reload,
    settings, trades, watchlist, toast, notify, reload,
    usage: matched&&risk?risk:localRisk,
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
  }), [deferred6,live5,risk,matched,localRisk,summary51,briefs5,cached5,backendClosing, load, settings, trades, watchlist, cashFlows, flowsAvailable, prefs, prefsSynced, setPref, toast, notify, reload, run, t])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore() {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}

function stable6<T>(prev:T,next:T):T {return JSON.stringify(prev)===JSON.stringify(next)?prev:next}
