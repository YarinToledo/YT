#!/usr/bin/env node
// What the Deploy functions workflow deploys, and what it rolls back to. Used by the plan job of
// .github/workflows/deploy-functions.yml.
//
// The diff is taken from the last FULL deploy that succeeded, not from the push's `before`: a queued run that GitHub
// cancels (a newer push arrived) or a run Yarin rejected leaves its changes undeployed, and they are picked up by the
// next run. A full deploy is a push run or a manual run with "changed" or "all"; a manual run that names functions
// deploys only those and is not one. The rollback target is that same commit, whose functions were all live.
//
//   node scripts/deploy/plan.mjs <mode> <after-sha> <runs.json | -> [names]
//     mode: push | changed | all | names
//     runs.json: `gh run list --workflow deploy-functions.yml --branch main --status success
//                 --json headSha,displayTitle --limit 100` output ("-" for none)
//   → {"functions":[...],"rollbackTo":"<sha>|","base":"<sha>|","migrations":[...]}   exit 0
//   → exit 3: a push that carries a migration (nothing deployed)
//   → exit 4: a manual "changed" run with a migration since the base and no function to deploy (base must not move)
//   → exit 2: no full deploy on record for push/changed, an unknown name, or bad input (stderr says what to do)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listFunctions, selectFunctions } from './changed-functions.mjs'

/** Workflow run titles (run-name) of the runs that deployed every changed function. */
export const FULL_DEPLOY_TITLES = ['Deploy changed functions', 'Deploy changed functions (manual)', 'Deploy all functions (manual)']

/** The headSha of the newest successful full deploy, from `gh run list --json headSha,displayTitle` (newest first). */
export function lastFullDeploy(runs) {
  const hit = (Array.isArray(runs) ? runs : []).find(r => r && FULL_DEPLOY_TITLES.includes(r.displayTitle) && /^[0-9a-f]{40}$/.test(r.headSha ?? ''))
  return hit ? hit.headSha : ''
}

/**
 * The plan for one run. `changedSince(base)` returns the paths changed between base and after; `known(sha)` says
 * whether a commit is in this clone. Returns { code, plan?, error? }.
 */
export function makePlan({ repoRoot, mode, runs, names, changedSince, known }) {
  const fns = listFunctions(`${repoRoot}/supabase/functions`)
  const base = lastFullDeploy(runs)
  const baseOk = base !== '' && known(base)
  if (mode === 'names') {
    const list = String(names ?? '').split(/[\s,]+/).filter(Boolean)
    const bad = list.filter(n => !fns.includes(n))
    if (list.length === 0 || bad.length) return { code: 2, error: `Unknown or missing function names: ${bad.join(' ') || '(none)'}. Known: ${fns.join(' ')}` }
    return { code: 0, plan: { functions: [...new Set(list)], rollbackTo: '', base: '', migrations: [] } }
  }
  if (mode === 'all') return { code: 0, plan: { functions: fns, rollbackTo: baseOk ? base : '', base: baseOk ? base : '', migrations: [] } }
  if (mode !== 'push' && mode !== 'changed') return { code: 2, error: `Unknown mode "${mode}"` }
  if (!baseOk) {
    return { code: 2, error: 'No successful full deploy on record (or its commit is not in this clone), so there is nothing to diff against. ' +
      'Run this workflow by hand with "all" (every function) or with the names of the functions to deploy.' }
  }
  const { functions, migrations } = selectFunctions(repoRoot, changedSince(base))
  if (mode === 'push' && migrations.length) {
    return { code: 3, error: `Migrations since the last deploy (${base.slice(0, 7)}): ${migrations.join(' ')}. Nothing deployed. ` +
      'Run them by hand with Yarin\'s approval, then run this workflow by hand with "changed".', plan: { functions, rollbackTo: base, base, migrations } }
  }
  if (migrations.length && functions.length === 0) {
    // A run that deploys nothing would still succeed and become the new base, so the next push would no longer see
    // the migration. Fail instead: the base stays, and the migration is cleared by the run that deploys functions.
    return { code: 4, error: `Migrations since the last deploy (${base.slice(0, 7)}): ${migrations.join(' ')}, and no function to deploy. ` +
      'Nothing deployed and the last deploy stays as it is, so the migration is not marked as handled. ' +
      'Run "changed" again once a function changes.' }
  }
  return { code: 0, plan: { functions, rollbackTo: base, base, migrations } }
}

function main([mode, after, runsFile, names]) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const known = sha => /^[0-9a-f]{7,40}$/.test(sha) && (() => { try { git('cat-file', '-e', `${sha}^{commit}`); return true } catch { return false } })()
  if (!after || !known(after)) { process.stderr.write(`after commit "${after ?? ''}" is not in this clone\n`); return 2 }
  let runs = []
  if (runsFile && runsFile !== '-') {
    try { runs = JSON.parse(readFileSync(runsFile, 'utf8')) } catch (e) { process.stderr.write(`cannot read ${runsFile}: ${e.message}\n`); return 2 }
  }
  const r = makePlan({
    repoRoot: git('rev-parse', '--show-toplevel'), mode, runs, names, known,
    changedSince: base => git('diff', '--name-only', '--no-renames', base, after).split('\n').filter(Boolean),
  })
  if (r.error) process.stderr.write(`${r.error}\n`)
  if (r.plan) process.stdout.write(`${JSON.stringify(r.plan)}\n`)
  return r.code
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) process.exit(main(process.argv.slice(2)))
