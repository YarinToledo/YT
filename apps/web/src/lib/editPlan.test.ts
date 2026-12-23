import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Trade } from './types'

const query = vi.hoisted(() => ({
  from: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  maybeSingle: vi.fn(),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => query }))

describe('editing a saved plan from a second device', () => {
  let editPlan: typeof import('./data').editPlan
  const plan = { id: 'test-only', updated_at: '2026-01-10T10:10:00.000Z', status: 'PLANNED' } as Trade
  beforeAll(async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://test.invalid')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock')
    editPlan = (await import('./data')).editPlan
  })
  beforeEach(() => { vi.clearAllMocks() })
  afterAll(() => { vi.unstubAllEnvs() })

  it('checks identity, exact revision and planned status in the same write', async () => {
    const next = { ...plan, quantity: '12', updated_at: '2026-01-10T10:11:00.000Z' }
    query.maybeSingle.mockResolvedValueOnce({ data: next })
    const result = await editPlan(plan, { quantity: 12 })
    expect(query.from).toHaveBeenCalledWith('trades')
    expect(query.update).toHaveBeenCalledWith({ quantity: 12 })
    expect(query.eq.mock.calls).toEqual([['id',plan.id],['updated_at',plan.updated_at],['status','PLANNED']])
    expect(result.updated_at).toBe(next.updated_at)
    expect(result.quantity).toBe(12)
  })
  it.each(['CANCELLED','CLOSED','OPEN'] as const)('refuses a %s record', async status => {
    await expect(editPlan({ ...plan, status }, { quantity: 7 })).rejects.toThrow('stale')
    expect(query.update).not.toHaveBeenCalled()
  })
  it('does not write when the original revision is missing', async () => {
    await expect(editPlan({ ...plan, updated_at: undefined }, { quantity: 4 })).rejects.toThrow('stale')
    expect(query.update).not.toHaveBeenCalled()
  })
  it('does not fall back to an unconditional update after a conflict or deletion', async () => {
    query.maybeSingle.mockResolvedValueOnce({ data: null })
    await expect(editPlan(plan, { quantity: 8 })).rejects.toThrow('stale')
    expect(query.update).toHaveBeenCalledTimes(1)
  })
  it('propagates a server failure without an automatic retry', async () => {
    query.maybeSingle.mockResolvedValueOnce({ error: new Error('offline') })
    await expect(editPlan(plan, { quantity: 9 })).rejects.toThrow('offline')
    expect(query.update).toHaveBeenCalledTimes(1)
  })
})
