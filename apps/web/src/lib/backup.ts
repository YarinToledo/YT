// Full backup of the signed-in user's own rows as one JSON file (Settings → Data).
// RLS limits every select to rows with user_id = auth.uid(); PostgREST caps a response at 1,000 rows, so each
// table is paged with a stable order. Shared market data (market_signals, lt_prices, ...) is not the user's and
// is left out; scripts/backup/backup-db.sh covers the database side.

export const BACKUP_VERSION = 1
export const BACKUP_PAGE = 1000

// Table → a unique column (or columns) to page by. Keep in step with the user-owned tables in supabase/migrations.
export const BACKUP_TABLES: Record<string, string[]> = {
  account_settings: ['user_id'],
  trades: ['id'],
  decision_records: ['id'],
  account_changes_v5: ['user_id'],
  watchlist: ['user_id', 'symbol'],
  cash_flows: ['id'],
  research_drafts: ['user_id'],
  research_policies: ['id'],
  research_decisions: ['id'],
  research_reviews: ['id'],
  research_theses: ['user_id', 'ticker', 'id'],
  lt_criteria: ['id'],
  lt_inputs: ['id'],
  lt_sector_medians: ['id'],
  lt_saved_scans: ['id'],
  lt_scan_runs: ['scan_id', 'id'],
}

type Row = Record<string, unknown>
type PageResult = { data: Row[] | null; error: { message: string } | null }
// The slice of the supabase client this module uses (a fake in tests).
interface Query extends PromiseLike<PageResult> {
  order(column: string, opts: { ascending: boolean }): Query
  range(from: number, to: number): Query
}
export interface BackupClient {
  from(table: string): { select(columns: string): Query }
}

export interface Backup {
  version: number
  exportedAt: string
  tables: Record<string, Row[]>
}

export async function fetchAllRows(client: BackupClient, table: string, orderBy: string[], page = BACKUP_PAGE): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += page) {
    let q = client.from(table).select('*')
    for (const col of orderBy) q = q.order(col, { ascending: true })
    const { data, error } = await q.range(from, from + page - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    const batch = data ?? []
    rows.push(...batch)
    if (batch.length < page) return rows
  }
}

export async function buildBackup(client: BackupClient, now: Date = new Date()): Promise<Backup> {
  const tables: Record<string, Row[]> = {}
  for (const [name, orderBy] of Object.entries(BACKUP_TABLES)) tables[name] = await fetchAllRows(client, name, orderBy)
  return { version: BACKUP_VERSION, exportedAt: now.toISOString(), tables }
}

export function backupFileName(now: Date = new Date()): string {
  return `toledo-trading-team-backup-${now.toISOString().slice(0, 10)}.json`
}

export async function downloadFullBackup(client: BackupClient): Promise<Backup> {
  const now = new Date()
  const backup = await buildBackup(client, now)
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = backupFileName(now)
  a.click()
  URL.revokeObjectURL(a.href)
  return backup
}
