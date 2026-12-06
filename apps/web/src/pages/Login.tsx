import { useState } from 'react'
import { LangToggle, useT } from '../lib/i18n'
import { supabase } from '../lib/data'
import TradingWordmark from '../components/living/TradingWordmark'

/** expired: the session ended on its own; shown as a dialog over the app, which keeps any unsaved input. */
export default function Login({ expired = false }: { expired?: boolean }) {
  const t = useT()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setErr(null)
    const { error } = await supabase!.auth.signInWithPassword({ email: email.trim(), password })
    if (error) setErr(error.message)
    setBusy(false)
  }

  if (expired) return (
    <div className="session-expired" role="dialog" aria-modal="true" aria-labelledby="login-title">
      <form className="card login" onSubmit={submit}>
        <h1 id="login-title">{t('Sign in again')}</h1>
        <p className="subtle">{t('Your sign-in session expired. Sign in to continue: what you typed on the page is kept.')}</p>
        <div className="field"><label htmlFor="login-email">{t('Email')}</label><input id="login-email" type="email" autoComplete="email" required autoFocus value={email} onChange={e => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="login-password">{t('Password')}</label><input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></div>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn" disabled={busy}>{t(busy ? 'Signing in…' : 'Sign in')}</button>
      </form>
    </div>
  )

  return (
    <div className="center-screen login-screen ttt-login">
      <div className="login-art">
        <TradingWordmark eager />
      </div>
      <form className="card login" onSubmit={submit}>
        <div className="login-language"><LangToggle /></div>
        <h1>{t('Sign in')}</h1>
        <div className="field"><label htmlFor="login-email">{t('Email')}</label><input id="login-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></div>
        <div className="field"><label htmlFor="login-password">{t('Password')}</label><input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></div>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn" disabled={busy}>{t(busy ? 'Signing in…' : 'Sign in')}</button>
        <p className="subtle" style={{ marginTop: 16 }}>{t('Single-user app. Create your login in Supabase → Authentication → Users.')}</p>
      </form>
    </div>
  )
}
