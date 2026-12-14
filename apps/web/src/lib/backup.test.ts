import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { BACKUP_TABLES, BACKUP_VERSION, backupFileName, buildBackup, fetchAllRows, type BackupClient } from './backup'

type Row = Record<string, unknown>
type PageResult = { data: Row[] | null; error: { message: string } | null }

// A fake supabase client over in-memory tables; records each range call.
function fakeClient(tables: Record<string, Row[]>, failOn?: string) {
  const calls: { table: string; order: string[]; from: number; to: number }[] = []
  const client: BackupClient = {
    from(table) {
      return {
        select() {
          const state = { order: [] as string[], from: 0, to: 0 }
          const q = {
            order(col: string) { state.order.push(col); return q },
            range(from: number, to: number) { state.from = from; state.to = to; return q },
            then: ((onFulfilled, onRejected) => {
              calls.push({ table, ...state })
              const res: PageResult = table === failOn
                ? { data: null, error: { message: 'boom' } }
                : { data: (tables[table] ?? []).slice(state.from, state.to + 1), error: null }
              return Promise.resolve(res).then(onFulfilled, onRejected)
            }) as PromiseLike<PageResult>['then'],
          }
          return q
        },
      }
    },
  }
  return { client, calls }
}

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i }))

describe('fetchAllRows', () => {
  it('pages past the page size until a short page', async () => {
    const { client, calls } = fakeClient({ trades: rows(2500) })
    const out = await fetchAllRows(client, 'trades', ['id'])
    expect(out).toHaveLength(2500)
    expect(calls.map(c => [c.from, c.to])).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
    expect(calls[0].order).toEqual(['id'])
  })

  it('asks one more page when the count is an exact multiple', async () => {
    const { client, calls } = fakeClient({ trades: rows(4) })
    expect(await fetchAllRows(client, 'trades', ['id'], 2)).toHaveLength(4)
    expect(calls).toHaveLength(3)
  })

  it('throws with the table name on an error', async () => {
    const { client } = fakeClient({}, 'trades')
    await expect(fetchAllRows(client, 'trades', ['id'])).rejects.toThrow('trades: boom')
  })
})

describe('buildBackup', () => {
  it('reads every user-owned table into one versioned object', async () => {
    const { client, calls } = fakeClient({ trades: rows(3), cash_flows: rows(1) })
    const now = new Date('2026-12-02T10:00:00Z')
    const b = await buildBackup(client, now)
    expect(b.version).toBe(BACKUP_VERSION)
    expect(b.exportedAt).toBe('2026-12-02T10:00:00.000Z')
    expect(Object.keys(b.tables).sort()).toEqual(Object.keys(BACKUP_TABLES).sort())
    expect(b.tables.trades).toHaveLength(3)
    expect(b.tables.lt_inputs).toEqual([])
    expect(calls.find(c => c.table === 'watchlist')?.order).toEqual(['user_id', 'symbol'])
    expect(Object.keys(b.tables)).not.toContain('market_signals')
  })

  it('names the file by date', () => {
    expect(backupFileName(new Date('2026-12-02T10:00:00Z'))).toBe('toledo-trading-team-backup-2026-12-02.json')
  })
})

describe('every user table is in the backup', () => {
  // Tables with a user_id column, from supabase/migrations in order (a later drop removes one; a later
  // "add column user_id" adds one). The backend has its own check of the same rule on the server side.
  const dir = new URL('../../../../supabase/migrations/', import.meta.url)
  const userTables = new Set<string>()
  for (const f of readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(new URL(f, dir), 'utf8')
    for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/gi)) if (/\buser_id\b/.test(m[2])) userTables.add(m[1])
    for (const m of sql.matchAll(/alter table (?:if exists )?(?:public\.)?(\w+)\s+add column (?:if not exists )?user_id\b/gi)) userTables.add(m[1])
    for (const m of sql.matchAll(/drop table (?:if exists )?(?:public\.)?(\w+)/gi)) userTables.delete(m[1])
  }
  it('finds the user tables in the migrations (sanity: the parser sees the known ones)', () => {
    for (const t of ['trades', 'watchlist', 'account_settings', 'lt_inputs']) expect(userTables.has(t), t).toBe(true)
  })
  it('BACKUP_TABLES lists exactly the tables that have a user_id', () => {
    expect(Object.keys(BACKUP_TABLES).sort()).toEqual([...userTables].sort())
  })
  it('research_theses pages in its primary-key order', () => {
    expect(BACKUP_TABLES.research_theses).toEqual(['user_id', 'ticker', 'id'])
  })
})
