/** Who the app shows, from the live session and the user of the last live session (App.tsx AuthGate). Pure, so the
 * expired-session rule can be tested without a browser. */
export interface SignedUser { id: string; email: string | null }
interface SessionLike { user: { id: string; email?: string | null } }

/** The user to keep after an auth change: the session's user; on no session, the previous user unless the user
 * signed out on purpose (an expired session keeps the app mounted with its unsaved input). */
export function nextUser(prev: SignedUser | null, session: SessionLike | null, signedOutOnPurpose: boolean): SignedUser | null {
  if (session) return { id: session.user.id, email: session.user.email ?? null }
  return signedOutOnPurpose ? null : prev
}

export type AuthScreen =
  | { kind: 'loading' }
  | { kind: 'login' }
  /** The app for `user`; `expired`: the session ended, so a sign-in dialog covers the still-mounted app. */
  | { kind: 'app'; user: SignedUser; expired: boolean }

export function authScreen(session: SessionLike | null | undefined, user: SignedUser | null): AuthScreen {
  if (session === undefined) return { kind: 'loading' }
  if (session) return { kind: 'app', user: { id: session.user.id, email: session.user.email ?? null }, expired: false }
  return user ? { kind: 'app', user, expired: true } : { kind: 'login' }
}
