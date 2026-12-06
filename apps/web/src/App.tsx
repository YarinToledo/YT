import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { isDemo, supabase } from './lib/data'
import { StoreProvider } from './lib/store'
import Layout from './components/Layout'
import Overview from './pages/Overview'
import Login from './pages/Login'
import { useT } from './lib/i18n'

// The two plan pages carry the rule engines; load them on first visit so the main bundle stays small.
// Every page but the start page (My portfolio) and Login loads on first visit, keeping the first download small.
const Journal = lazy(() => import('./pages/Journal'))
const MarketWatch = lazy(() => import('./pages/MarketWatch'))
const Risk = lazy(() => import('./pages/Risk'))
const Analytics = lazy(() => import('./pages/Analytics'))
const Settings = lazy(() => import('./pages/Settings'))
const Analyze = lazy(() => import('./pages/Analyze'))
const HotStocks = lazy(() => import('./pages/HotStocks'))
const Scanner = lazy(() => import('./pages/Scanner'))
const Research = lazy(() => import('./pages/Research'))
const Agents = lazy(() => import('./pages/Agents'))
const Opportunities = lazy(() => import('./pages/Opportunities'))
const More = lazy(() => import('./pages/More'))
const TodayPlan = lazy(() => import('./pages/TodayPlan'))
const LongTerm = lazy(() => import('./pages/LongTerm'))

function Lazy({ children }: { children: ReactNode }) {
  const t = useT()
  return <Suspense fallback={<div className="subtle">{t('Loading…')}</div>}>{children}</Suspense>
}

function Shell({ email }: { email: string | null }) {
  return (
    <StoreProvider>
      <Routes>
        <Route element={<Layout email={email} />}>
          <Route index element={<Overview />} />
          {/* /positions merged into the portfolio screen ("More in the portfolio", opened by #open-positions). */}
          <Route path="positions" element={<Navigate to={{ pathname: '/', hash: '#open-positions' }} replace />} />
          <Route path="journal" element={<Lazy><Journal /></Lazy>} />
          <Route path="watch" element={<Lazy><MarketWatch /></Lazy>} />
          <Route path="opportunities" element={<Lazy><Opportunities /></Lazy>} />
          <Route path="analyze" element={<Lazy><Analyze /></Lazy>} />
          <Route path="more" element={<Lazy><More /></Lazy>} />
          <Route path="hot" element={<Lazy><HotStocks /></Lazy>} />
          <Route path="scanner" element={<Lazy><Scanner /></Lazy>} />
          <Route path="research" element={<Lazy><Research /></Lazy>} />
          <Route path="agents" element={<Lazy><Agents /></Lazy>} />
          <Route path="plan" element={<Lazy><TodayPlan /></Lazy>} />
          <Route path="long-term" element={<Lazy><LongTerm /></Lazy>} />
          <Route path="risk" element={<Lazy><Risk /></Lazy>} />
          <Route path="analytics" element={<Lazy><Analytics /></Lazy>} />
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
  useEffect(() => {
    supabase!.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase!.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <div className="center-screen subtle">{t('Loading…')}</div>
  if (!session) return <Login />
  // key: remount the store when the user changes so no data leaks between sessions
  return <Shell key={session.user.id} email={session.user.email ?? null} />
}

export default function App() {
  return <BrowserRouter>{isDemo ? <Shell email={null} /> : <AuthGate />}</BrowserRouter>
}
