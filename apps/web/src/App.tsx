import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { isDemo, supabase } from './lib/data'
import { StoreProvider } from './lib/store'
import Layout from './components/Layout'
import Overview from './pages/Overview'
import Journal from './pages/Journal'
import MarketWatch from './pages/MarketWatch'
import Risk from './pages/Risk'
import Analytics from './pages/Analytics'
import Settings from './pages/Settings'
import Login from './pages/Login'
import Analyze from './pages/Analyze'
import HotStocks from './pages/HotStocks'
import Scanner from './pages/Scanner'
import Research from './pages/Research'
import Agents from './pages/Agents'
import Opportunities from './pages/Opportunities'
import More from './pages/More'
import { useT } from './lib/i18n'

// The two plan pages carry the rule engines; load them on first visit so the main bundle stays small.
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
          {/* /positions merged into the portfolio screen; the Positions page file stays for reference. */}
          <Route path="positions" element={<Navigate to={{ pathname: '/', hash: '#holdings' }} replace />} />
          <Route path="journal" element={<Journal />} />
          <Route path="watch" element={<MarketWatch />} />
          <Route path="opportunities" element={<Opportunities />} />
          <Route path="analyze" element={<Analyze />} />
          <Route path="more" element={<More />} />
          <Route path="hot" element={<HotStocks />} />
          <Route path="scanner" element={<Scanner />} />
          <Route path="research" element={<Research />} />
          <Route path="agents" element={<Agents />} />
          <Route path="plan" element={<Lazy><TodayPlan /></Lazy>} />
          <Route path="long-term" element={<Lazy><LongTerm /></Lazy>} />
          <Route path="risk" element={<Risk />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="settings" element={<Settings email={email} />} />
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
