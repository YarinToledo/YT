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

describe('changed-functions CLI', () => {
  function git(cwd: string, ...args: string[]) {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
    if (r.status !== 0) throw new Error(r.stderr)
    return r.stdout.trim()
  }
  const run = (cwd: string, ...args: string[]) => spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' })

  it('prints the functions changed between two commits as JSON', () => {
    const root = tree(base)
    git(root, 'init', '-q'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'a')
    const before = git(root, 'rev-parse', 'HEAD')
    writeFileSync(join(root, F, '_shared/c.ts'), 'export const c = 2')
    git(root, 'commit', '-qam', 'b')
    const r = run(root, before, git(root, 'rev-parse', 'HEAD'))
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout)).toEqual({ functions: ['beta'], migrations: [] })
  })

  it('refuses a missing or all-zero before commit with a clear message', () => {
    const root = tree(base)
    git(root, 'init', '-q'); git(root, 'add', '.'); git(root, 'commit', '-qm', 'a')
    const head = git(root, 'rev-parse', 'HEAD')
    for (const before of ['0000000000000000000000000000000000000000', 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef', '']) {
      const r = run(root, before, head)
      expect(r.status).toBe(2)
      expect(r.stderr).toMatch(/before/)
    }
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

  async function setup(goodFrom: 'any' | 'prev' | 'none') {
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
      res.statusCode = req.method === 'OPTIONS' ? (good ? want : 500) : 401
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

  it('deploys each function in order with --yes, then smoke, and passes', async () => {
    const s = await setup('any')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha,beta', BEFORE: s.before })
    expect(r.code).toBe(0)
    expect(s.deploys().map(l => l.split(' ').slice(1, 4).join(' '))).toEqual(['functions deploy alpha', 'functions deploy beta'])
    expect(s.deploys()[0]).toMatch(/--project-ref ref --use-api --yes$/)
    expect(readFileSync(s.env.GITHUB_STEP_SUMMARY, 'utf8')).toMatch(/All deployed: alpha beta/)
  })

  it('a failed smoke redeploys that function from BEFORE, checks it, stops and fails', async () => {
    const s = await setup('prev')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha beta', BEFORE: s.before })
    expect(r.code).toBe(1)
    const d = s.deploys()
    expect(d).toHaveLength(2)
    expect(d[0]).not.toMatch(/\/prev /)
    expect(d[1]).toMatch(/\/prev functions deploy alpha/)
    expect(r.out).toMatch(/Rolled back to .{7}: smoke ok/)
    expect(sh(s.root, 'git', 'worktree', 'list')).not.toMatch(/prev/)
  })

  it('without BEFORE there is no rollback: it fails and says how to roll back by hand', async () => {
    const s = await setup('none')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha beta' })
    expect(r.code).toBe(1)
    expect(s.deploys()).toHaveLength(1)
    expect(r.out).toMatch(/No previous commit to roll back to.*README/)
  })

  it('a failed deploy stops before the next function, and unknown names are refused', async () => {
    const s = await setup('any')
    const r = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha beta', FAKE_FAIL: '1' })
    expect(r.code).toBe(1)
    expect(s.deploys()).toHaveLength(1)
    const u = await run('bash', ['scripts/deploy/deploy.sh'], s.root, { ...s.env, FUNCTIONS: 'alpha ../etc' })
    expect(u.code).toBe(2)
    expect(s.deploys()).toHaveLength(1)
  })
})
