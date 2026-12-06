import { describe, expect, it } from 'vitest'
import { authScreen, nextUser } from './authState'

const s = (id: string) => ({ user: { id, email: `${id}@x.test` } })
const u = (id: string) => ({ id, email: `${id}@x.test` })

describe('an expired session keeps the app and its unsaved input (QA-8)', () => {
  it('shows a sign-in dialog over the still-mounted app when the session ends on its own', () => {
    const kept = nextUser(u('a'), null, false)
    expect(kept).toEqual(u('a'))
    expect(authScreen(null, kept)).toEqual({ kind: 'app', user: u('a'), expired: true })
  })
  it('goes to the full sign-in screen after a sign-out the user asked for', () => {
    const kept = nextUser(u('a'), null, true)
    expect(kept).toBeNull()
    expect(authScreen(null, kept)).toEqual({ kind: 'login' })
  })
  it('signing back in as the same user keeps the same app (same key, no remount)', () => {
    expect(authScreen(s('a'), u('a'))).toEqual({ kind: 'app', user: u('a'), expired: false })
  })
  it('signing in as a different user switches to that user (a new key remounts the store)', () => {
    const next = nextUser(u('a'), s('b'), false)
    expect(next).toEqual(u('b'))
    expect(authScreen(s('b'), next)).toMatchObject({ kind: 'app', user: { id: 'b' } })
  })
  it('a first visit with no session is the sign-in screen, and nothing is known while loading', () => {
    expect(authScreen(null, null)).toEqual({ kind: 'login' })
    expect(authScreen(undefined, null)).toEqual({ kind: 'loading' })
  })
})
