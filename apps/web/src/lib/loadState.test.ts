import { describe, expect, it } from 'vitest'
import { INITIAL_LOAD_STATE, canShowAccountData, isFirstLoad, loadErrorReason, loadReducer, reloadGate, type LoadState } from './loadState'

describe('loadReducer', () => {
  it('starts loading with no account data', () => {
    expect(INITIAL_LOAD_STATE.status).toBe('loading')
    expect(canShowAccountData(INITIAL_LOAD_STATE)).toBe(false)
    expect(isFirstLoad(INITIAL_LOAD_STATE)).toBe(true)
  })

  it('a first failure is an error with nothing to show (no placeholder $1,000)', () => {
    const s = loadReducer(INITIAL_LOAD_STATE, { type: 'failure', error: 'Failed to fetch' })
    expect(s.status).toBe('error')
    expect(s.error).toBe('Failed to fetch')
    expect(canShowAccountData(s)).toBe(false)
    expect(isFirstLoad(s)).toBe(false)
  })

  it('retry after a failure goes back to loading, still without data', () => {
    const failed = loadReducer(INITIAL_LOAD_STATE, { type: 'failure', error: 'x' })
    const retry = loadReducer(failed, { type: 'start' })
    expect(retry.status).toBe('loading')
    expect(canShowAccountData(retry)).toBe(false)
    expect(isFirstLoad(retry)).toBe(true)
  })

  it('success makes the data showable and clears the error', () => {
    const failed = loadReducer(INITIAL_LOAD_STATE, { type: 'failure', error: 'x' })
    const ok = loadReducer(loadReducer(failed, { type: 'start' }), { type: 'success', at: 42 })
    expect(ok).toEqual<LoadState>({ status: 'ready', error: null, hasData: true, loadedAt: 42 })
    expect(canShowAccountData(ok)).toBe(true)
  })

  it('a reload after success keeps the loaded data visible (no flicker after a save)', () => {
    const ok = loadReducer(INITIAL_LOAD_STATE, { type: 'success', at: 1 })
    const reloading = loadReducer(ok, { type: 'start' })
    expect(isFirstLoad(reloading)).toBe(false)
    expect(canShowAccountData(reloading)).toBe(true)
  })

  it('a failed reload after success keeps the last data and its time, and reports the error', () => {
    const ok = loadReducer(INITIAL_LOAD_STATE, { type: 'success', at: 7 })
    const failed = loadReducer(loadReducer(ok, { type: 'start' }), { type: 'failure', error: 'boom' })
    expect(failed.status).toBe('error')
    expect(failed.loadedAt).toBe(7)
    expect(canShowAccountData(failed)).toBe(true)
  })

  it('an empty error message still records a failure', () => {
    expect(loadReducer(INITIAL_LOAD_STATE, { type: 'failure', error: '' }).error).toBe('Unknown error')
  })
})

describe('loadErrorReason', () => {
  it.each([
    ['TypeError: Failed to fetch', 'No connection to the data server. Check the internet connection.'],
    ['Load failed', 'No connection to the data server. Check the internet connection.'],
    ['The operation timed out', 'The data server did not respond in time.'],
    ['JWT expired', 'The sign-in session has expired. Sign in again.'],
    ['permission denied for table trades', 'The account has no permission to read the data.'],
    ['relation "public.cash_flows" does not exist', 'The database structure is not up to date.'],
    ['something odd', 'The data server returned an error while loading.'],
    [null, 'The data server returned an error while loading.'],
  ])('%s', (msg, reason) => {
    expect(loadErrorReason(msg)).toBe(reason)
  })
})

describe('reloadGate (LS-3)', () => {
  it('only the newest of overlapping reloads may apply its result', () => {
    const g = reloadGate()
    const first = g.begin()
    const second = g.begin()
    expect(g.isLatest(second)).toBe(true)
    expect(g.isLatest(first)).toBe(false)  // a slow earlier failure is ignored after a later success
  })
})
