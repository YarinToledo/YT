import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** scripts/backup/backup-db.sh run under bash with a fake pg_dump and osascript first on PATH: no database, no
 * network, no notification. Covers the qa backup runbook §0 fixes: retry on DNS/connection errors only, the daily
 * run that skips while a dump is under 7 days old, the alert once the newest is over 8 days, timestamps in the log. */
const SCRIPT = fileURLToPath(new URL('../../../../scripts/backup/backup-db.sh', import.meta.url))
const DAY = 86_400_000
let dirs: string[] = []
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = [] })

/** pg_dump answers in turn from `script` (one line per call: ok | dns | auth | conn); the last line repeats. */
function setup(script: string[], dumps: { name: string; ageDays: number }[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'tp-backup-')); dirs.push(root)
  const bin = join(root, 'bin'), out = join(root, 'dumps'), env = join(root, '.env')
  mkdirSync(bin); mkdirSync(out)
  writeFileSync(join(root, 'answers'), script.join('\n') + '\n')
  writeFileSync(join(bin, 'pg_dump'), `#!/usr/bin/env bash
n=$(( $(cat "${root}/calls" 2>/dev/null || echo 0) + 1 )); echo $n > "${root}/calls"
printf '%s\\n' "$*" > "${root}/args"
a=$(sed -n "\${n}p" "${root}/answers"); [ -n "$a" ] || a=$(tail -n 1 "${root}/answers")
case "$a" in
  ok) echo "COPY public.trades (id) FROM stdin;"; echo "1"; echo "\\\\." ;;
  dns) echo 'pg_dump: error: could not translate host name "db.example.supabase.com" to address: nodename nor servname provided' >&2; exit 1 ;;
  conn) echo 'pg_dump: error: connection to server at "1.2.3.4", port 5432 failed: could not connect to server: Connection refused' >&2; exit 1 ;;
  auth) echo 'pg_dump: error: connection to server failed: FATAL:  password authentication failed for user "postgres"' >&2; exit 1 ;;
  pct) echo 'pg_dump: error: invalid percent-encoded token: "secret-pw%zz"' >&2; exit 1 ;;
  urldns) echo 'pg_dump: error: could not translate host name "postgresql://postgres:secret-pw@db.example.supabase.com" to address' >&2; exit 1 ;;
  empty) exit 0 ;;
esac
`)
  writeFileSync(join(bin, 'osascript'), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${root}/notified"\n`)
  chmodSync(join(bin, 'pg_dump'), 0o755); chmodSync(join(bin, 'osascript'), 0o755)
  writeFileSync(env, 'SUPABASE_DB_URL=postgresql://postgres:secret-pw@db.example.supabase.com:5432/postgres\n')
  for (const d of dumps) {
    const f = join(out, d.name)
    writeFileSync(f, '')
    const t = (Date.now() - d.ageDays * DAY) / 1000
    utimesSync(f, t, t)
  }
  const run = (extra: Record<string, string> = {}) => {
    const r = spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env.PATH}`, HOME: root, BACKUP_ENV_FILE: env, BACKUP_DIR: out, BACKUP_RETRY_DELAYS: '0 0 0 0 0', BACKUP_LOG: join(root, 'backup.log'), ...extra },
    })
    return { code: r.status, log: r.stdout + r.stderr }
  }
  const read = (f: string) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '')
  const mode = (f: string) => statSync(join(root, f)).mode & 0o777
  return { root, mode, run, calls: () => Number(read('calls') || 0), args: () => read('args'), notified: () => read('notified'), dumps: () => readdirSync(out).sort() }
}
/** The script names a dump by the local date (`date +%F`). */
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()

describe('backup-db.sh', () => {
  it('retries a DNS or connection error and keeps the dump once it works', () => {
    const s = setup(['dns', 'conn', 'ok'])
    const r = s.run()
    expect(r.code).toBe(0)
    expect(s.calls()).toBe(3)
    expect(s.dumps()).toContain(`${today}.sql.gz`)
    expect(r.log).toMatch(/attempt 1 of 6 failed \(network\)/)
    expect(s.notified()).toBe('')
  })
  it('does not retry an authentication error', () => {
    const s = setup(['auth'])
    const r = s.run()
    expect(r.code).toBe(1)
    expect(s.calls()).toBe(1)
    expect(r.log).toMatch(/not a network error/)
  })
  it('gives up after 6 attempts and alerts when no dump is newer than 8 days', () => {
    const s = setup(['dns'], [{ name: '2026-01-01.sql.gz', ageDays: 9 }])
    const r = s.run()
    expect(r.code).toBe(1)
    expect(s.calls()).toBe(6)
    expect(s.notified()).toMatch(/display notification/)
    expect(s.notified()).not.toMatch(/secret-pw|supabase\.com/) // the connection string never reaches the alert
    expect(r.log).not.toContain('secret-pw')
  })
  it('a failure with a dump under 8 days old does not alert', () => {
    const s = setup(['dns'], [{ name: '2026-01-01.sql.gz', ageDays: 7.5 }])
    expect(s.run().code).toBe(1)
    expect(s.notified()).toBe('')
  })
  it('skips while the newest dump is under 7 days old, without calling pg_dump', () => {
    const s = setup(['ok'], [{ name: '2026-01-01.sql.gz', ageDays: 3 }])
    const r = s.run()
    expect(r.code).toBe(0)
    expect(s.calls()).toBe(0)
    expect(r.log).toMatch(/under 7 days old; skipping/)
  })
  it('runs again once the newest dump is 7 days old, and BACKUP_FORCE=1 runs regardless', () => {
    const old = setup(['ok'], [{ name: '2026-01-01.sql.gz', ageDays: 7.2 }])
    expect(old.run().code).toBe(0)
    expect(old.calls()).toBe(1)
    const forced = setup(['ok'], [{ name: '2026-01-01.sql.gz', ageDays: 1 }])
    expect(forced.run({ BACKUP_FORCE: '1' }).code).toBe(0)
    expect(forced.calls()).toBe(1)
  })
  it('stamps the start and the end of every run in the log', () => {
    const r = setup(['ok']).run()
    const stamped = r.log.split('\n').filter(l => /^\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(l))
    expect(stamped.some(l => /start/.test(l))).toBe(true)
    expect(stamped.some(l => /end \(exit 0\)/.test(l))).toBe(true)
  })
  it('dumps research_theses', () => {
    const s = setup(['ok'])
    s.run()
    expect(s.args()).toContain('--table public.research_theses')
  })
})

describe('com.tradepilot.backup.plist', () => {
  it('runs every day at 10:00 (no Weekday key), and the script skips when the dump is fresh', () => {
    const plist = readFileSync(new URL('../../../../scripts/backup/com.tradepilot.backup.plist', import.meta.url), 'utf8')
    const interval = plist.match(/<key>StartCalendarInterval<\/key>\s*<dict>([\s\S]*?)<\/dict>/)?.[1] ?? ''
    expect(interval).not.toContain('Weekday')
    expect(interval).toMatch(/<key>Hour<\/key>\s*<integer>10<\/integer>/)
    expect(interval).toMatch(/<key>Minute<\/key>\s*<integer>0<\/integer>/)
  })
})

describe('backup-db.sh keeps the password out of the log (qa follow-up to #79)', () => {
  it('never copies pg_dump\'s message: a percent-encoding error that echoes the password is logged as its class only', () => {
    const s = setup(['pct'])
    const r = s.run()
    expect(r.code).toBe(1)
    expect(s.calls()).toBe(1) // not a network error: no retry
    expect(r.log).toMatch(/pg_dump failed \(other\)/)
    expect(r.log).not.toContain('secret-pw')
  })
  it('a network error that names the connection string is retried and logged as its class only', () => {
    const s = setup(['urldns', 'ok'])
    const r = s.run()
    expect(r.code).toBe(0)
    expect(s.calls()).toBe(2)
    expect(r.log).toMatch(/pg_dump failed \(network\)/)
    expect(r.log).not.toMatch(/secret-pw|postgresql:\/\//)
  })
  it('an authentication error is logged as auth', () => {
    const r = setup(['auth']).run()
    expect(r.log).toMatch(/pg_dump failed \(auth\)/)
    expect(r.log).not.toMatch(/FATAL|postgres"/)
  })
  it('makes the log file and the dumps private (600)', () => {
    const s = setup(['ok'])
    writeFileSync(join(s.root, 'backup.log'), 'older line\n')
    chmodSync(join(s.root, 'backup.log'), 0o644)
    expect(s.run().code).toBe(0)
    expect(s.mode('backup.log')).toBe(0o600)
    expect(s.mode(`dumps/${today}.sql.gz`)).toBe(0o600)
  })
})

describe('backup-db.sh refuses an empty dump (qa follow-up to #79)', () => {
  it('pg_dump exiting 0 with no output keeps nothing and fails', () => {
    const s = setup(['empty'], [{ name: '2026-01-01.sql.gz', ageDays: 9 }])
    const r = s.run()
    expect(r.code).toBe(1)
    expect(s.dumps()).toEqual(['2026-01-01.sql.gz'])
    expect(r.log).toMatch(/empty or corrupt/)
  })
})
