import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { BACKUP_TABLES } from './backup'

/** qa backup-restore runbook §5.2: every table the migrations give a user_id is in the backups. research_theses was in
 * neither. Both lists are checked: the Mac dump (scripts/backup/backup-db.sh TABLES) and the in-app JSON backup
 * (BACKUP_TABLES, owned by site). */
const repo = new URL('../../../../', import.meta.url)
const migrations = new URL('supabase/migrations/', repo)

function userTables(): string[] {
  const out = new Set<string>()
  for (const f of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
    const sql = readFileSync(new URL(f, migrations), 'utf8').replace(/--[^\n]*/g, '')
    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?\s*\(([\s\S]*?)\n\s*\);/gi)) {
      if (/\buser_id\b/i.test(m[2])) out.add(m[1].toLowerCase())
    }
    for (const m of sql.matchAll(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?"?(\w+)"?\s+add\s+column\s+(?:if\s+not\s+exists\s+)?user_id\b/gi)) out.add(m[1].toLowerCase())
  }
  return [...out].sort()
}

function scriptTables(): string[] {
  const sh = readFileSync(new URL('scripts/backup/backup-db.sh', repo), 'utf8')
  const m = sh.match(/^TABLES=\(([\s\S]*?)^\)/m)
  if (!m) throw new Error('TABLES=( … ) not found in backup-db.sh')
  return m[1].split(/\s+/).filter(Boolean).sort()
}

/** Tables site still has to add to BACKUP_TABLES. Remove a name here in the PR that adds it (this test then fails
 * if the two drift apart in either direction). */
const JSON_BACKUP_PENDING_SITE = ['research_theses']

describe('backups cover every user table (qa runbook §5.2)', () => {
  it('reads the user tables from the migrations', () => {
    const t = userTables()
    for (const name of ['account_settings', 'trades', 'cash_flows', 'lt_inputs', 'research_theses']) expect(t, name).toContain(name)
    for (const name of ['market_signals', 'lt_facts', 'worker_watchdog']) expect(t, name).not.toContain(name)
  })
  it('the Mac dump (backup-db.sh) has every user table', () => {
    const inScript = new Set(scriptTables())
    expect(userTables().filter(t => !inScript.has(t))).toEqual([])
  })
  it('the Mac dump also keeps the day-plan tables', () => {
    expect(scriptTables()).toEqual(expect.arrayContaining(['market_signals', 'plan_alerts']))
  })
  it('the JSON backup (BACKUP_TABLES) has every user table, apart from the ones pending for site', () => {
    const missing = userTables().filter(t => !(t in BACKUP_TABLES))
    expect(missing).toEqual(JSON_BACKUP_PENDING_SITE)
  })
})
