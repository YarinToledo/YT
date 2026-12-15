import { afterEach, describe, expect, it } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** scripts/deploy: which Edge Functions a push to main changed (their own files and every _shared file they import,
 * directly or through other shared files), whether it carries a migration, and the smoke table the deploy workflow
 * checks after each deploy. No network, no Supabase: plain files in a temp tree, and the repo's own tree read-only. */
const SCRIPT = fileURLToPath(new URL('../../../../scripts/deploy/changed-functions.mjs', import.meta.url))
const SMOKE = fileURLToPath(new URL('../../../../scripts/deploy/smoke.json', import.meta.url))
const REPO = fileURLToPath(new URL('../../../../', import.meta.url))
type Mod = {
  listFunctions(fnRoot: string): string[]
  functionFiles(fnRoot: string, name: string): Set<string>
  selectFunctions(repoRoot: string, changed: string[]): { functions: string[]; migrations: string[] }
}
const load = async () => (await import(/* @vite-ignore */ SCRIPT)) as Mod

let dirs: string[] = []
afterEach(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); dirs = [] })

/** A repo tree: path (from the repo root) → contents. */
function tree(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'tp-deploy-')); dirs.push(root)
  for (const [p, body] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), body) }
  return root
}

const F = 'supabase/functions'
const base = {
  [`${F}/alpha/index.ts`]: `import { a } from '../_shared/a.ts'\nimport type {\n  T,\n} from './local.ts'\nDeno.serve(() => new Response(a))`,
  [`${F}/alpha/local.ts`]: `export type T = 1`,
  [`${F}/alpha/index.test.ts`]: `import './index.ts'`,
  [`${F}/beta/index.ts`]: `import { c } from '../_shared/c.ts'\nimport x from 'npm:zod'\nDeno.serve(() => new Response(c))`,
  [`${F}/_shared/a.ts`]: `export { b } from './scan/b.ts'\nexport const a = 'a'`,
  [`${F}/_shared/scan/b.ts`]: `export const b = 'b'`,
  [`${F}/_shared/c.ts`]: `export const c = 'c'`,
  [`${F}/_shared/unused.ts`]: `export const u = 1`,
  [`${F}/notafunction/readme.md`]: `no index`,
  [`${F}/_template/index.ts`]: `Deno.serve(() => new Response('template'))`,
}

describe('changed-functions', () => {
  it('lists function folders with an index.ts, not _shared', async () => {
    const m = await load()
    expect(m.listFunctions(join(tree(base), F))).toEqual(['alpha', 'beta'])
  })

  it('follows relative imports through shared files, skips npm/https imports', async () => {
    const m = await load()
    const files = [...m.functionFiles(join(tree(base), F), 'alpha')].sort()
    expect(files).toEqual(['_shared/a.ts', '_shared/scan/b.ts', 'alpha/index.ts', 'alpha/local.ts'])
  })

  it('a function’s own file selects only that function', async () => {
    const m = await load()
    expect(m.selectFunctions(tree(base), [`${F}/alpha/local.ts`]).functions).toEqual(['alpha'])
  })

  it('a file deleted from a function’s own folder (no longer on disk) still selects that function', async () => {
    const m = await load()
    expect(m.selectFunctions(tree(base), [`${F}/beta/deno.json`]).functions).toEqual(['beta'])
  })

  it('a shared file imported two steps away selects the function that reaches it', async () => {
    const m = await load()
    expect(m.selectFunctions(tree(base), [`${F}/_shared/scan/b.ts`]).functions).toEqual(['alpha'])
    expect(m.selectFunctions(tree(base), [`${F}/_shared/c.ts`]).functions).toEqual(['beta'])
    expect(m.selectFunctions(tree(base), [`${F}/_shared/unused.ts`]).functions).toEqual([])
  })

  it('tests, snapshots and files outside functions select nothing', async () => {
    const m = await load()
    const r = m.selectFunctions(tree(base), [`${F}/alpha/index.test.ts`, `${F}/alpha/__snapshots__/run.test.ts.snap`, 'apps/web/src/App.tsx', 'README.md'])
    expect(r).toEqual({ functions: [], migrations: [] })
  })

  it('reports migrations in the push', async () => {
    const m = await load()
    const r = m.selectFunctions(tree(base), ['supabase/migrations/20261216000000_x.sql', `${F}/beta/index.ts`])
    expect(r).toEqual({ functions: ['beta'], migrations: ['supabase/migrations/20261216000000_x.sql'] })
  })

  it('on the real tree, a change to _shared/scan/ltTypes.ts deploys market-data and long-term', async () => {
    const m = await load()
    const r = m.selectFunctions(REPO, [`${F}/_shared/scan/ltTypes.ts`]).functions
    expect(r).toContain('market-data')
    expect(r).toContain('long-term')
    expect(r).not.toContain('ingest')
  })
})

describe('plan.mjs: base is the last full deploy, not the push before', () => {
  const PLAN = fileURLToPath(new URL('../../../../scripts/deploy/plan.mjs', import.meta.url))
  type PlanMod = { lastFullDeploy(runs: unknown): string; FULL_DEPLOY_TITLES: string[] }
  const loadPlan = async () => (await import(/* @vite-ignore */ PLAN)) as PlanMod
  function git(cwd: string, ...args: string[]) {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
    if (r.status !== 0) throw new Error(r.stderr)
    return r.stdout.trim()
  }
  /** v1 (deployed in full) → v2 changes beta (its run cancelled in the queue) → v3 changes alpha. */
  function history(opts: { migrationInV2?: boolean } = {}) {
    const root = tree(base)
    git(root, 'init', '-q'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'v1')
    const v1 = git(root, 'rev-parse', 'HEAD')
    writeFileSync(join(root, F, '_shared/c.ts'), 'export const c = 2')
    if (opts.migrationInV2) { mkdirSync(join(root, 'supabase/migrations'), { recursive: true }); writeFileSync(join(root, 'supabase/migrations/20261216000000_x.sql'), 'select 1;') }
    git(root, 'add', '.'); git(root, 'commit', '-qm', 'v2')
    const v2 = git(root, 'rev-parse', 'HEAD')
    writeFileSync(join(root, F, 'alpha/local.ts'), 'export type T = 2')
    git(root, 'commit', '-qam', 'v3')
    return { root, v1, v2, v3: git(root, 'rev-parse', 'HEAD') }
  }
  const runsFile = (root: string, runs: unknown) => { const f = join(root, 'runs.json'); writeFileSync(f, JSON.stringify(runs)); return f }
  const plan = (root: string, ...args: string[]) => {
    const r = spawnSync('node', [PLAN, ...args], { cwd: root, encoding: 'utf8' })
    return { code: r.status, out: r.stdout ? JSON.parse(r.stdout) : null, err: r.stderr }
  }

  it('the last full deploy is the newest successful push, "changed" or "all" run; named runs and junk do not count', async () => {
    const m = await loadPlan()
    const sha = (c: string) => c.repeat(40)
    expect(m.lastFullDeploy([
      { headSha: sha('a'), displayTitle: 'Deploy named functions (manual)' },
      { headSha: 'not-a-sha', displayTitle: 'Deploy changed functions' },
      { headSha: sha('b'), displayTitle: 'Deploy all functions (manual)' },
      { headSha: sha('c'), displayTitle: 'Deploy changed functions' },
    ])).toBe(sha('b'))
    expect(m.lastFullDeploy([{ headSha: sha('d'), displayTitle: 'Deploy changed functions (manual)' }])).toBe(sha('d'))
    expect(m.lastFullDeploy([])).toBe('')
    expect(m.lastFullDeploy(null)).toBe('')
  })

  it('the workflow run-name produces exactly the full-deploy titles plan.mjs looks for', async () => {
    const m = await loadPlan()
    const yml = readFileSync(fileURLToPath(new URL('../../../../.github/workflows/deploy-functions.yml', import.meta.url)), 'utf8')
    for (const t of m.FULL_DEPLOY_TITLES) expect(yml).toContain(`'${t}'`)
    expect(yml).toContain("'Deploy named functions (manual)'")
    expect(m.FULL_DEPLOY_TITLES).not.toContain('Deploy named functions (manual)')
  })

  it('a push diffs from the last full deploy: a cancelled run’s changes (beta) deploy with this one (alpha); rollback goes there', () => {
    const h = history()
    const r = plan(h.root, 'push', h.v3, runsFile(h.root, [{ headSha: h.v1, displayTitle: 'Deploy changed functions' }]))
    expect(r.code).toBe(0)
    expect(r.out).toEqual({ functions: ['alpha', 'beta'], rollbackTo: h.v1, base: h.v1, migrations: [] })
  })

  it('a push is refused while a migration since the last full deploy is outstanding, even from an earlier push', () => {
    const h = history({ migrationInV2: true })
    const r = plan(h.root, 'push', h.v3, runsFile(h.root, [{ headSha: h.v1, displayTitle: 'Deploy changed functions' }]))
    expect(r.code).toBe(3)
    expect(r.err).toMatch(/20261216000000_x\.sql.*Nothing deployed.*"changed"/s)
  })

  it('a manual "changed" run deploys past the migration (Yarin ran it) and still rolls back to the last full deploy', () => {
    const h = history({ migrationInV2: true })
    const r = plan(h.root, 'changed', h.v3, runsFile(h.root, [{ headSha: h.v1, displayTitle: 'Deploy changed functions' }]))
    expect(r.code).toBe(0)
    expect(r.out.functions).toEqual(['alpha', 'beta'])
    expect(r.out.rollbackTo).toBe(h.v1)
  })

  it('a manual "changed" run with a migration and no function to deploy fails, so the base does not move past it', () => {
    const root = tree(base)
    git(root, 'init', '-q'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'v1')
    const v1 = git(root, 'rev-parse', 'HEAD')
    mkdirSync(join(root, 'supabase/migrations'), { recursive: true })
    writeFileSync(join(root, 'supabase/migrations/20261216000000_x.sql'), 'select 1;')
    git(root, 'add', '.'); git(root, 'commit', '-qm', 'migration only')
    const v2 = git(root, 'rev-parse', 'HEAD')
    const r = plan(root, 'changed', v2, runsFile(root, [{ headSha: v1, displayTitle: 'Deploy changed functions' }]))
    expect(r.code).toBe(4)
    expect(r.err).toMatch(/20261216000000_x\.sql.*no function/s)
    expect(r.out).toBeNull()
  })

  it('no full deploy on record, or its commit not in the clone: push and "changed" refuse and point to "all" or names', () => {
    const h = history()
    for (const runs of [[], [{ headSha: 'f'.repeat(40), displayTitle: 'Deploy changed functions' }]]) {
      for (const mode of ['push', 'changed']) {
        const r = plan(h.root, mode, h.v3, runsFile(h.root, runs))
        expect(r.code).toBe(2)
        expect(r.err).toMatch(/"all".*names/)
      }
    }
    expect(plan(h.root, 'push', h.v3, '-').code).toBe(2)
  })

  it('"all" deploys every function and rolls back to the last full deploy when there is one', () => {
    const h = history()
    expect(plan(h.root, 'all', h.v3, '-').out).toEqual({ functions: ['alpha', 'beta'], rollbackTo: '', base: '', migrations: [] })
    expect(plan(h.root, 'all', h.v3, runsFile(h.root, [{ headSha: h.v2, displayTitle: 'Deploy all functions (manual)' }])).out.rollbackTo).toBe(h.v2)
  })

  it('named functions deploy as given with no rollback; an unknown name refuses the whole run', () => {
    const h = history()
    const runs = runsFile(h.root, [{ headSha: h.v1, displayTitle: 'Deploy changed functions' }])
    expect(plan(h.root, 'names', h.v3, runs, 'beta').out).toEqual({ functions: ['beta'], rollbackTo: '', base: '', migrations: [] })
    const r = plan(h.root, 'names', h.v3, runs, 'beta gamma')
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/gamma/)
    expect(plan(h.root, 'names', h.v3, runs, '').code).toBe(2)
  })
})

describe('smoke.json', () => {
  it('has the measured answer for every function on main, and nothing else', async () => {
    const m = await load()
    const smoke = JSON.parse(readFileSync(SMOKE, 'utf8')) as Record<string, { options: number; noJwt: number }>
    const fns = m.listFunctions(join(REPO, F))
    expect(Object.keys(smoke).filter(k => !k.startsWith('_')).sort()).toEqual(fns)
    for (const f of fns) {
      expect([200, 405]).toContain(smoke[f].options)
      expect(smoke[f].noJwt).toBe(401)
    }
  })
})

/** smoke.mjs and deploy.sh against a local HTTP server and a fake `supabase` that only records where it was run from:
 * no network beyond 127.0.0.1, nothing deployed. The server answers like a good deploy once the last deploy came from
 * `goodFrom` ('any' | 'prev' | 'none'), and like a broken one otherwise. */
describe('deploy.sh and smoke.mjs', () => {
  const DEPLOY = fileURLToPath(new URL('../../../../scripts/deploy/deploy.sh', import.meta.url))
  const SMOKE_JS = fileURLToPath(new URL('../../../../scripts/deploy/smoke.mjs', import.meta.url))
  const sh = (cwd: string, ...args: string[]) => {
    const r = spawnSync(args[0], args.slice(1), { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
    if (r.status !== 0) throw new Error(r.stderr)
    return r.stdout.trim()
  }
  const run = (cmd: string, args: string[], cwd: string, env: Record<string, string>) =>
    new Promise<{ code: number; out: string }>(res => {
      const p = spawn(cmd, args, { cwd, env: { ...process.env, ...env } })
      let out = ''
      p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { out += d })
      p.on('close', code => res({ code: code ?? -1, out }))
    })

  async function setup(goodFrom: 'any' | 'prev' | 'none', postStatus = 401) {
    const root = tree({
      [`${F}/alpha/index.ts`]: 'Deno.serve(() => new Response("v1"))',
      [`${F}/beta/index.ts`]: 'Deno.serve(() => new Response("b"))',
      'scripts/deploy/smoke.json': JSON.stringify({ alpha: { options: 200, noJwt: 401 }, beta: { options: 405, noJwt: 401 } }),
      'scripts/deploy/smoke.mjs': readFileSync(SMOKE_JS, 'utf8'),
      'scripts/deploy/deploy.sh': readFileSync(DEPLOY, 'utf8'),
    })
    sh(root, 'git', 'init', '-q'); sh(root, 'git', 'add', '.'); sh(root, 'git', 'commit', '-qm', 'v1')
    const before = sh(root, 'git', 'rev-parse', 'HEAD')
    writeFileSync(join(root, F, 'alpha/index.ts'), 'Deno.serve(() => new Response("v2"))')
    sh(root, 'git', 'commit', '-qam', 'v2')
    const log = join(root, 'deploys.log')
    const fake = join(root, 'fake-supabase')
    writeFileSync(fake, `#!/bin/bash\necho "$PWD $*" >> "${log}"\n[[ "$FAKE_FAIL" == 1 ]] && exit 1\nexit 0\n`)
    chmodSync(fake, 0o755)
    const lastFrom = () => { try { return readFileSync(log, 'utf8').trim().split('\n').pop() ?? '' } catch { return '' } }
    const server = createServer((req, res) => {
      const fn = (req.url ?? '').split('/').pop()
      const good = goodFrom === 'any' || (goodFrom === 'prev' && lastFrom().includes('/prev '))
      const want = fn === 'beta' ? 405 : 200
      res.statusCode = req.method === 'OPTIONS' ? (good ? want : 500) : postStatus
      res.end()
    })
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()))
    servers.push(server)
    const port = (server.address() as AddressInfo).port
    const env = { SUPABASE_BIN: fake, SUPABASE_PROJECT_REF: 'ref', SMOKE_BASE_URL: `http://127.0.0.1:${port}`, SMOKE_TRIES: '2', SMOKE_DELAY_MS: '10', GITHUB_STEP_SUMMARY: join(root, 'summary.md') }
    return { root, before, log, env, deploys: () => { try { return readFileSync(log, 'utf8').trim().split('\n') } catch { return [] } } }
  }
  const servers: Server[] = []
  afterEach(() => { for (const s of servers.splice(0)) s.close() })

  it('smoke passes on the measured answers and fails on others', async () => {
    const ok = await setup('any')
    expect((await run('node', ['scripts/deploy/smoke.mjs', 'alpha'], ok.root, ok.env)).code).toBe(0)
    const bad = await setup('none')
    const r = await run('node', ['scripts/deploy/smoke.mjs', 'alpha'], bad.root, bad.env)
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/OPTIONS 500 \(want 200\)/)
    expect((await run('node', ['scripts/deploy/smoke.mjs', '_about'], ok.root, ok.env)).code).toBe(2)
  })

  it('smoke fails when a POST without sign-in is not refused, even with OPTIONS right', async () => {
    const s = await setup('any', 200)
    const r = await run('node', ['scripts/deploy/smoke.mjs', 'alpha'], s.root, s.env)
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/POST without sign-in 200 \(want 401\)/)
  })

  it('deploys each function in order with --yes, then smoke, and passes', async () => {
    const s = await setup('any')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha,beta', ROLLBACK_TO: s.before })
    expect(r.code).toBe(0)
    expect(s.deploys().map(l => l.split(' ').slice(1, 4).join(' '))).toEqual(['functions deploy alpha', 'functions deploy beta'])
    expect(s.deploys()[0]).toMatch(/--project-ref ref --use-api --yes$/)
    expect(readFileSync(s.env.GITHUB_STEP_SUMMARY, 'utf8')).toMatch(/All deployed: alpha beta/)
  })

  it('a failed smoke redeploys that function from ROLLBACK_TO, checks it, stops and fails', async () => {
    const s = await setup('prev')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha beta', ROLLBACK_TO: s.before })
    expect(r.code).toBe(1)
    const d = s.deploys()
    expect(d).toHaveLength(2)
    expect(d[0]).not.toMatch(/\/prev /)
    expect(d[1]).toMatch(/\/prev functions deploy alpha/)
    expect(r.out).toMatch(/Rolled back to .{7}: smoke ok/)
    expect(sh(s.root, 'git', 'worktree', 'list')).not.toMatch(/prev/)
  })

  it('without ROLLBACK_TO there is no rollback: it fails and says how to roll back by hand', async () => {
    const s = await setup('none')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha beta' })
    expect(r.code).toBe(1)
    expect(s.deploys()).toHaveLength(1)
    expect(r.out).toMatch(/No previous deploy to roll back to.*README/)
  })

  it('ROLLBACK_TO of all zeros is no rollback target', async () => {
    const s = await setup('prev')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha', ROLLBACK_TO: '0'.repeat(40) })
    expect(r.code).toBe(1)
    expect(s.deploys()).toHaveLength(1)
    expect(r.out).toMatch(/No previous deploy to roll back to/)
  })

  it('a function that did not exist at ROLLBACK_TO is not rolled back', async () => {
    const s = await setup('prev')
    mkdirSync(join(s.root, F, 'gamma'), { recursive: true })
    writeFileSync(join(s.root, F, 'gamma/index.ts'), 'Deno.serve(() => new Response("g"))')
    const smoke = JSON.parse(readFileSync(join(s.root, 'scripts/deploy/smoke.json'), 'utf8'))
    writeFileSync(join(s.root, 'scripts/deploy/smoke.json'), JSON.stringify({ ...smoke, gamma: { options: 200, noJwt: 401 } }))
    sh(s.root, 'git', 'add', '.'); sh(s.root, 'git', 'commit', '-qm', 'gamma')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'gamma', ROLLBACK_TO: s.before, SMOKE_BASE_URL: 'http://127.0.0.1:9' })
    expect(r.code).toBe(1)
    expect(s.deploys()).toHaveLength(1)
    expect(r.out).toMatch(/gamma did not exist at .*nothing to roll back to/)
  })

  it('a failed deploy stops before the next function', async () => {
    const s = await setup('any')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha beta', FAKE_FAIL: '1' })
    expect(r.code).toBe(1)
    expect(s.deploys()).toHaveLength(1)
  })

  it('a name with characters outside [a-z0-9-] is refused before any deploy', async () => {
    const s = await setup('any')
    for (const bad of ['../etc', 'Alpha', '-alpha', 'alpha;id']) {
      const u = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: `alpha ${bad}` })
      expect(u.code).toBe(2)
    }
    expect(s.deploys()).toHaveLength(0)
  })

  it('a well-formed name with no function folder is refused before any deploy', async () => {
    const s = await setup('any')
    const u = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha gamma' })
    expect(u.code).toBe(2)
    expect(u.out).toMatch(/Unknown function: gamma/)
    expect(s.deploys()).toHaveLength(0)
  })
})

/** The workflow file itself: the guards that keep deploys behind Yarin and away from migrations, read as text. */
describe('deploy-functions.yml guards', () => {
  const yml = readFileSync(fileURLToPath(new URL('../../../../.github/workflows/deploy-functions.yml', import.meta.url)), 'utf8')
  const lines = yml.split('\n')
  /** The lines of a top-level job (indent 2) up to the next job. */
  const job = (name: string) => {
    const start = lines.findIndex(l => l === `  ${name}:`)
    expect(start).toBeGreaterThan(-1)
    const end = lines.findIndex((l, i) => i > start && /^ {2}[a-z][\w-]*:$/.test(l))
    return lines.slice(start, end === -1 ? undefined : end)
  }

  it('the job that holds the token runs in the production environment (Yarin approves), after plan', () => {
    const d = job('deploy')
    expect(d).toContain('    environment: production')
    expect(d).toContain('    needs: plan')
    expect(d.join('\n')).toMatch(/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/)
    expect(job('plan').join('\n')).not.toMatch(/secrets\./)
  })

  it('permissions are read only: contents read at the top, actions read only in plan, nothing writes', () => {
    const top = lines.findIndex(l => l === 'permissions:')
    expect(lines.slice(top, top + 3)).toEqual(['permissions:', '  contents: read', ''])
    expect(yml).not.toMatch(/:\s*write\b/)
    expect(yml).not.toMatch(/write-all|read-all/)
    expect(job('deploy').join('\n')).not.toMatch(/actions: read/)
  })

  it('the plan step stops the run when plan.mjs refuses (migration, no base, bad names)', () => {
    const p = job('plan').join('\n')
    expect(p).toMatch(/out=\$\(node scripts\/deploy\/plan\.mjs "\$mode" "\$AFTER" "\$runs" "\$INPUT"\)\n\s+code=\$\?/)
    expect(p).toMatch(/if \[\[ \$code -ne 0 \]\]; then\n[^\n]*\n\s+exit 1/)
    expect(p).toMatch(/push:\*\) mode=push/)
  })

  it('no ${{ }} expression inside any run: script (inputs reach scripts only through env)', () => {
    let inRun = -1
    const offenders: string[] = []
    for (const l of lines) {
      const indent = l.length - l.trimStart().length
      if (inRun >= 0 && l.trim() !== '' && indent <= inRun) inRun = -1
      if (inRun >= 0 && l.includes('${{')) offenders.push(l.trim())
      const m = /^(\s*)(?:- )?run:/.exec(l)
      if (m) {
        if (l.includes('${{')) offenders.push(l.trim())
        inRun = m[1].length
      }
    }
    expect(offenders).toEqual([])
  })

  it('actions are pinned to full commit SHAs and the CLI to a fixed version', () => {
    for (const l of lines.filter(x => /uses:/.test(x))) expect(l).toMatch(/@[0-9a-f]{40} # v/)
    expect(yml).toMatch(/version: \d+\.\d+\.\d+\n/)
  })

  it('the base lookup reads only successful runs of this workflow on main', () => {
    const p = job('plan').join('\n')
    expect(p).toMatch(/gh run list [^\n]*--workflow deploy-functions\.yml --branch main --status success \\\n\s+--json headSha,displayTitle/)
  })

  it('each run title goes with the mode it runs in: "all" never runs as "changed", names never count as full', () => {
    const block = job('plan').join('\n').match(/case "\$EVENT:\$INPUT" in\n([\s\S]*?)\n\s+esac/)
    expect(block).not.toBeNull()
    const modeOf = (event: string, input: string) => {
      const r = spawnSync('bash', ['-c', `EVENT="$1"; INPUT="$2"; case "$EVENT:$INPUT" in\n${block![1]}\nesac; echo "$mode"`, '_', event, input], { encoding: 'utf8' })
      return r.stdout.trim()
    }
    expect(modeOf('push', '')).toBe('push')
    expect(modeOf('workflow_dispatch', 'changed')).toBe('changed')
    expect(modeOf('workflow_dispatch', 'all')).toBe('all')
    expect(modeOf('workflow_dispatch', 'day-plan watchdog')).toBe('names')
    const runName = yml.slice(yml.indexOf('run-name:'), yml.indexOf('\non:'))
    expect(runName).toMatch(/github\.event_name == 'push' && 'Deploy changed functions'\n/)
    expect(runName).toMatch(/inputs\.functions == 'changed' && 'Deploy changed functions \(manual\)'\n/)
    expect(runName).toMatch(/inputs\.functions == 'all' && 'Deploy all functions \(manual\)'\n/)
    expect(runName).toMatch(/\|\| 'Deploy named functions \(manual\)' \}\}/)
  })

  it('the rollback target flows from plan.mjs to deploy.sh as ROLLBACK_TO', () => {
    const p = job('plan').join('\n'), d = job('deploy').join('\n')
    expect(p).toContain('rollback: ${{ steps.pick.outputs.rollback }}')
    expect(p).toMatch(/rollback=\$\(node -e 'console\.log\(JSON\.parse\(process\.argv\[1\]\)\.rollbackTo\)' "\$out"\)/)
    expect(p).toContain('echo "rollback=$rollback" >> "$GITHUB_OUTPUT"')
    expect(d).toContain('ROLLBACK_TO: ${{ needs.plan.outputs.rollback }}')
    expect(d).toContain('FUNCTIONS: ${{ needs.plan.outputs.functions }}')
  })
})
