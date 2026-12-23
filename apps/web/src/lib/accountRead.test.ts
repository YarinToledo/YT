import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountRead } from './accountRead'
import { loadErrorReason } from './loadState'

describe('account refresh deadline', () => {
  afterEach(() => vi.useRealTimers())
  it('aborts a stuck read without replaying it and allows the next refresh', async () => {
    vi.useFakeTimers()
    const abort = vi.fn()
    const read = vi.fn((signal: AbortSignal) => new Promise<string>(resolve => {
      signal.addEventListener('abort', abort)
      setTimeout(() => resolve('stale'), 19000)
    }))
    const result = accountRead(read).catch(e => loadErrorReason(e.message))
    await vi.advanceTimersByTimeAsync(15000)
    expect(await result).toBe('The data server did not respond in time.')
    expect(read).toHaveBeenCalledTimes(1)
    expect(abort).toHaveBeenCalledTimes(1)
    await expect(accountRead(async () => 'fresh')).resolves.toBe('fresh')
    await vi.advanceTimersByTimeAsync(5000)
    expect(await result).not.toBe('stale')
  })
  it('preserves a real error and clears its timer', async () => {
    vi.useFakeTimers()
    await expect(accountRead(async () => { throw Error('offline') })).rejects.toThrow('offline')
    expect(vi.getTimerCount()).toBe(0)
  })
})
