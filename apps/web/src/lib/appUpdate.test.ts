import { describe, expect, it } from 'vitest'
import { buildId, IDLE_MS, mayReload, type PageState } from './appUpdate'
import { translate } from './i18n'

const page = (js: string, css: string) => `<!DOCTYPE html><html><head><link rel="icon" href="/favicon.png" />
  <script type="module" crossorigin src="/assets/${js}"></script>
  <link rel="modulepreload" crossorigin href="/assets/vendor-react-BB.js">
  <link rel="stylesheet" crossorigin href="/assets/${css}"></head><body></body></html>`

describe('buildId', () => {
  it('is the same for the same build and changes with the script or the styles', () => {
    const a = buildId(page('index-A.js', 'index-A.css'))
    expect(a).not.toBeNull()
    expect(buildId(page('index-A.js', 'index-A.css'))).toBe(a)
    expect(buildId(page('index-B.js', 'index-A.css'))).not.toBe(a)
    expect(buildId(page('index-A.js', 'index-B.css'))).not.toBe(a)
  })
  it('is null for the dev server and for an error page', () => {
    expect(buildId('<script type="module" src="/src/main.tsx"></script>')).toBeNull()
    expect(buildId('<h1>502 Bad Gateway</h1>')).toBeNull()
  })
})

describe('mayReload', () => {
  const idle: PageState = { typed: false, dialogOpen: false, alreadyTried: false, idleMs: IDLE_MS }
  it('reloads an idle page', () => expect(mayReload(idle)).toBe(true))
  it('never reloads over typed input, an open dialog, recent activity or a repeated build', () => {
    expect(mayReload({ ...idle, typed: true, idleMs: 1e9 })).toBe(false)
    expect(mayReload({ ...idle, dialogOpen: true })).toBe(false)
    expect(mayReload({ ...idle, idleMs: IDLE_MS - 1 })).toBe(false)
    expect(mayReload({ ...idle, alreadyTried: true })).toBe(false)
  })
})

it('the notice has Hebrew', () => {
  for (const k of ['A new version is available.', 'Refresh']) expect(translate('he', k)).not.toBe(k)
})
