import { isPortfolioView } from './lib/navSection'
import {remember5} from './lib/live5'
import Pulse from "./pulse/Pulse"
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { isDemo, supabase, takeSigningOut } from './lib/data'
import { StoreProvider } from './lib/store'
import Layout from './components/Layout'
import UpdateWatcher from './components/UpdateWatcher'
import Login from './pages/Login'
import { useT } from './lib/i18n'
import { authScreen, nextUser, type SignedUser } from './lib/authState'

// The two plan pages carry the rule engines; load them on first visit so the main bundle stays small.
// Every page but the start page (My portfolio) and Login loads on first visit, keeping the first download small.
const Overview = lazy(() => import('./pages/Overview'))
const Journal = lazy(() => import('./pages/Journal'))

const Risk = lazy(() => import('./pages/Risk'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Settings = lazy(() => import('./pages/Settings'))
const Analyze = lazy(() => import('./pages/Analyze'))
const Agent = lazy(() => import('./pages/Agent'))
const Research = lazy(() => import('./pages/Research'))
const Agents = lazy(() => import('./pages/Agents'))
const Opportunities = lazy(() => import('./pages/Opportunities'))
const More = lazy(() => import('./pages/More'))
const Today = lazy(() => import('./pages/Today'))
const ForwardTest = lazy(() => import('./pages/ForwardTest'))
const TodayPlan = lazy(() => import('./pages/TodayPlan'))
const LongTerm = lazy(() => import('./pages/LongTerm'))
const Alerts = lazy(() => import('./pages/Alerts'))
const Mini = lazy(() => import('./pages/Mini'))

function Lazy({ children }: { children: ReactNode }) {
  const t = useT()
  return <Suspense fallback={<div className="subtle">{t('Loading…')}</div>}>{children}</Suspense>
}

function JournalRoom(){
 const {state}=useLocation()
 const results=useLocation().pathname==='/analytics'
 const nav=useNavigate()
 return <>
   <div className="switch6" dir="rtl" role="group" aria-label="יומן וביצועים">
    <button aria-pressed={!results} onClick={()=>nav('/journal')}>עסקאות</button>
    <button aria-pressed={results} onClick={()=>nav('/analytics')}>ביצועים</button>
   </div>
   <div hidden={results}><Lazy><Journal initialTicker={state?.review6} /></Lazy></div>
   {results&&<Lazy><Analytics /></Lazy>}
 </>
}

function Shell({ email, expired = false, userId="" }: { email: string | null, expired?: boolean, userId?:string }) {
  const [original, setOriginal] = useState(false)
  const { search, hash } = useLocation()
  // Pulse owns the bare home route. Only mount Overview for portfolio links or the original interface.
  const showOverview = original || expired || isPortfolioView(hash, search)
  return (
    <StoreProvider userId={expired?"":userId}>
      {!expired && <Pulse original={original} setOriginal={setOriginal} />}
      <Routes>
        {/* The JARVIS floating window (docs/team/jarvis-interface.md §11): read-only, no navigation or header. */}
        <Route path="mini" element={<Lazy><Mini /></Lazy>} />
        <Route path="dashboard" element={<></>} />
        {!showOverview && <Route index element={<></>} />}
        <Route element={<Layout email={email} />}>
          {showOverview && <Route index element={<Lazy><Overview /></Lazy>} />}
          {/* /positions merged into the portfolio screen ("More in the portfolio", opened by #open-positions). */}
          <Route path="positions" element={<Navigate to={{ pathname: '/', hash: '#open-positions' }} replace />} />
          <Route element={<JournalRoom/>}><Route path="journal" element={null}/><Route path="analytics" element={null}/></Route>
          <Route path="forward-test" element={<Lazy><ForwardTest /></Lazy>} />
          <Route path="watch" element={<Navigate to="/opportunities?tab=watch" replace />} />
          <Route path="opportunities" element={<Lazy><Opportunities /></Lazy>} />
          <Route path="analyze" element={<Lazy><Analyze /></Lazy>} />
          <Route path="more" element={<Lazy><More /></Lazy>} />
          <Route path="hot" element={<Navigate to="/opportunities?src=scan" replace />} />
          {/* The strategy scanner is the "scan" source of /opportunities. */}
          <Route path="scanner" element={<Navigate to="/opportunities?src=scan" replace />} />
          <Route path="research-agent" element={!expired && userId ? <Lazy><Agent key={userId}/></Lazy> : <Navigate to="/research" replace/>} />
          <Route path="research"  element={<Lazy><Research /></Lazy>} />
          <Route path="agents" element={original?<Lazy><Agents /></Lazy>:<></>} />
          <Route path="today" element={<Lazy><Today /></Lazy>} />
          <Route path="plan" element={<Lazy><TodayPlan /></Lazy>} />
          <Route path="long-term" element={<Lazy><LongTerm /></Lazy>} />
          <Route path="risk" element={<Lazy><Risk /></Lazy>} />

          <Route path="alerts" element={<Lazy><Alerts /></Lazy>} />
          <Route path="settings" element={<Lazy><Settings email={email} /></Lazy>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </StoreProvider>
  )
}

function AuthGate() {
  const t = useT()
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  // The user of the last live session: kept when the session expires, cleared by a sign-out the user asked for.
  const [user, setUser] = useState<SignedUser | null>(null)
  useEffect(() => {
    const apply = (s: Session | null) => {
      if(!s)remember5("")
      setSession(s)
      const purposely = !s && takeSigningOut()
      setUser(prev => nextUser(prev, s, purposely))
    }
    supabase!.auth.getSession().then(({ data }) => apply(data.session))
    const { data } = supabase!.auth.onAuthStateChange((_e, s) => apply(s))
    return () => data.subscription.unsubscribe()
  }, [])
  const screen = authScreen(session, user)
  if (screen.kind === 'loading') return <div className="center-screen subtle">{t('Loading…')}</div>
  if (screen.kind === 'login') return <Login />
  return (
    <>
      {/* inert while the sign-in dialog is open: nothing behind it can be reached or saved without a session. */}
      <div className="auth-shell" {...(screen.expired ? { inert: '', 'aria-hidden': true } : {})}>
        {/* key: remount the store when the user changes so no data leaks between sessions */}
        <Shell userId={screen.user.id} key={screen.user.id} expired={screen.expired} email={screen.user.email} />
      </div>
      {screen.expired && <Login expired />}
    </>
  )
}

export default function App() {
  return <BrowserRouter>{isDemo ? <Shell email={null} /> : <AuthGate />}<UpdateWatcher /></BrowserRouter>
}
