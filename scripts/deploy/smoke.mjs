#!/usr/bin/env node
// Smoke check of one deployed Edge Function, with no side effects: an OPTIONS request and a POST with no
// Authorization. The answers expected are in smoke.json, measured against production. Neither request runs any work:
// the gateway refuses the POST (401) before the function, and every function answers OPTIONS on its first line.
//
//   node scripts/deploy/smoke.mjs <function>
//   env: SUPABASE_PROJECT_REF (or SMOKE_BASE_URL), SMOKE_TRIES (default 5), SMOKE_DELAY_MS (default 3000)
//   exit 0 when both answers match, 1 when they still do not after the last try, 2 on bad input.
import { readFileSync } from 'node:fs'

const fn = process.argv[2]
const table = JSON.parse(readFileSync(new URL('./smoke.json', import.meta.url), 'utf8'))
if (!fn || fn.startsWith('_') || !table[fn]) {
  process.stderr.write(`smoke: no line for "${fn ?? ''}" in scripts/deploy/smoke.json\n`)
  process.exit(2)
}
const ref = process.env.SUPABASE_PROJECT_REF
const base = process.env.SMOKE_BASE_URL || (ref ? `https://${ref}.supabase.co/functions/v1` : '')
if (!base) { process.stderr.write('smoke: set SUPABASE_PROJECT_REF or SMOKE_BASE_URL\n'); process.exit(2) }
const tries = Math.max(1, Number(process.env.SMOKE_TRIES ?? 5))
const delay = Math.max(0, Number(process.env.SMOKE_DELAY_MS ?? 3000))

const url = `${base}/${fn}`
const status = async init => {
  try { const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) }); await r.body?.cancel(); return r.status } catch (e) { return `error ${e?.cause?.code ?? e?.name ?? e}` }
}
const want = table[fn]
let got = {}
for (let i = 1; i <= tries; i++) {
  got = {
    options: await status({ method: 'OPTIONS' }),
    noJwt: await status({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }),
  }
  if (got.options === want.options && got.noJwt === want.noJwt) {
    process.stdout.write(`smoke ${fn}: ok (OPTIONS ${got.options}, POST without sign-in ${got.noJwt})\n`)
    process.exit(0)
  }
  if (i < tries) await new Promise(r => setTimeout(r, delay))
}
process.stdout.write(`smoke ${fn}: FAILED after ${tries} tries: OPTIONS ${got.options} (want ${want.options}), ` +
  `POST without sign-in ${got.noJwt} (want ${want.noJwt})\n`)
process.exit(1)
