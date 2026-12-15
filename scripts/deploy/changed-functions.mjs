// Which Supabase Edge Functions a set of changed paths touches. Library for plan.mjs (the workflow's plan step).
//
// A function is changed when a file it is built from changed: a file in its own folder, or any file it reaches through
// relative imports (../_shared/..., and what those import in turn). Tests and snapshots are not deployed, so they
// change nothing. Migrations are reported apart.
//
// Plain Node, no dependencies. Reads files only.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative, sep } from 'node:path'

const FUNCTIONS = 'supabase/functions'
const MIGRATIONS = 'supabase/migrations/'
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](\.{1,2}\/[^'"]+)['"]/g

const toPosix = p => p.split(sep).join('/')
const notDeployed = p => /\.test\.[jt]sx?$/.test(p) || p.split('/').includes('__snapshots__')

/** Function folders under fnRoot: an index.ts, and a name not starting with _ (the shared code). */
export function listFunctions(fnRoot) {
  return readdirSync(fnRoot)
    .filter(n => !n.startsWith('_') && !n.startsWith('.') && statSync(join(fnRoot, n)).isDirectory() && existsSync(join(fnRoot, n, 'index.ts')))
    .sort()
}

/** Every file (relative to fnRoot, posix) the function is built from: its own folder, then relative imports, followed. */
export function functionFiles(fnRoot, name) {
  const seen = new Set()
  const queue = []
  const own = join(fnRoot, name)
  const walk = d => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else {
        const rel = toPosix(relative(fnRoot, p))
        if (!notDeployed(rel)) { seen.add(rel); queue.push(p) }
      }
    }
  }
  walk(own)
  while (queue.length) {
    const file = queue.pop()
    if (!/\.[jt]sx?$|\.mjs$/.test(file)) continue
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(IMPORT)) {
      const target = normalize(join(dirname(file), m[1]))
      const rel = toPosix(relative(fnRoot, target))
      if (rel.startsWith('..') || seen.has(rel) || !existsSync(target) || statSync(target).isDirectory()) continue
      seen.add(rel)
      queue.push(target)
    }
  }
  return seen
}

/** The functions changed by `changed` (paths from the repo root) and the migrations among them. */
export function selectFunctions(repoRoot, changed) {
  const fnRoot = join(repoRoot, FUNCTIONS)
  const inFunctions = changed
    .filter(p => p.startsWith(`${FUNCTIONS}/`) && !notDeployed(p))
    .map(p => p.slice(FUNCTIONS.length + 1))
  const migrations = changed.filter(p => p.startsWith(MIGRATIONS)).sort()
  const functions = inFunctions.length === 0 ? [] : listFunctions(fnRoot).filter(name => {
    const files = functionFiles(fnRoot, name)
    return inFunctions.some(p => files.has(p) || p.startsWith(`${name}/`))
  })
  return { functions, migrations }
}
