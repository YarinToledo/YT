// PostgREST access for the long-term function with the service role (lt spec §2.1). Reads past PostgREST's 1,000-row cap
// go through selectAll in pages of 1,000 (spec §7). No Deno APIs: index.ts passes SUPABASE_URL, the key and fetch, so
// vitest runs this file. Errors carry the status and a short body, never the key.

export const PAGE = 1_000
export const UPSERT_CHUNK = 500

export class StoreError extends Error {
  constructor(message: string, public status: number) { super(message) }
}

export interface Store {
  select<T>(path: string): Promise<T[]>
  /** Every row of `path` (which must carry a stable order=…), PAGE rows a request, at most maxPages. */
  selectAll<T>(path: string, maxPages?: number): Promise<T[]>
  /** Exact row count of a filter, e.g. `lt_companies?in_universe=is.true`. */
  count(path: string): Promise<number>
  /** Insert or merge on `onConflict`; rows go in chunks of UPSERT_CHUNK and must share one key set. */
  upsert(table: string, rows: object[], onConflict: string): Promise<void>
  /** Insert with ignore-duplicates; returns only the rows that were new. */
  insertNew<T>(table: string, rows: object[], onConflict: string): Promise<T[]>
  patch(path: string, body: object): Promise<void>
  del(path: string): Promise<void>
  rpc<T>(fn: string, args: object): Promise<T>
}

export const q = (v: string) => encodeURIComponent(v)
/** PostgREST in.(…) list of quoted values. */
export const inList = (xs: readonly string[]) => q(`(${xs.map(x => `"${x.replace(/"/g, '')}"`).join(',')})`)

export function makeStore(url: string, key: string, doFetch: typeof fetch = fetch): Store {
  const base = `${url.replace(/\/$/, '')}/rest/v1/`
  const headers = (extra: Record<string, string> = {}) => ({ apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...extra })
  async function call(path: string, init: { method?: string; prefer?: string; body?: unknown } = {}): Promise<Response> {
    const r = await doFetch(base + path, {
      method: init.method ?? 'GET',
      headers: headers(init.prefer ? { Prefer: init.prefer } : {}),
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    if (!r.ok) {
      const text = (await r.text().catch(() => '')).slice(0, 200).split(key).join('<key>')
      throw new StoreError(`DB ${r.status} on ${path.split('?')[0]}: ${text}`, r.status)
    }
    return r
  }
  const sep = (path: string) => (path.includes('?') ? '&' : '?')
  const store: Store = {
    async select<T>(path: string) { return (await (await call(path)).json()) as T[] },
    async selectAll<T>(path: string, maxPages = 20) {
      const out: T[] = []
      for (let p = 0; p < maxPages; p++) {
        const rows = await store.select<T>(`${path}${sep(path)}limit=${PAGE}&offset=${p * PAGE}`)
        out.push(...rows)
        if (rows.length < PAGE) return out
      }
      return out
    },
    async count(path: string) {
      const r = await call(`${path}${sep(path)}limit=1`, { method: 'HEAD', prefer: 'count=exact' })
      const n = Number(/\/(\d+)$/.exec(r.headers.get('content-range') ?? '')?.[1])
      return Number.isFinite(n) ? n : 0
    },
    async upsert(table: string, rows: object[], onConflict: string) {
      for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
        await call(`${table}?on_conflict=${onConflict}`, { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: rows.slice(i, i + UPSERT_CHUNK) })
      }
    },
    async insertNew<T>(table: string, rows: object[], onConflict: string) {
      if (!rows.length) return []
      return (await (await call(`${table}?on_conflict=${onConflict}`, { method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body: rows })).json()) as T[]
    },
    async patch(path: string, body: object) { await call(path, { method: 'PATCH', prefer: 'return=minimal', body }) },
    async del(path: string) { await call(path, { method: 'DELETE', prefer: 'return=minimal' }) },
    async rpc<T>(fn: string, args: object) { return (await (await call(`rpc/${fn}`, { method: 'POST', body: args })).json()) as T },
  }
  return store
}
