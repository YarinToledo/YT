/** Notices that a newer build of the site is live. A build is identified by the hashed /assets/ files its index.html
 * loads, so nothing extra has to be published. Used by components/UpdateWatcher.tsx. */

export const CHECK_EVERY_MS = 5 * 60_000
/** Returning to the window checks again, but not more often than this. */
export const CHECK_GAP_MS = 30_000
/** No click, key or scroll for this long counts as "nobody is in the middle of something". */
export const IDLE_MS = 5 * 60_000

/** The build a page belongs to, or null when it names no hashed files (the dev server, an error page). */
export function buildId(html: string): string | null {
  const files = new Set<string>()
  for (const m of html.matchAll(/(?:src|href)=["']\/assets\/([^"']+)["']/g)) files.add(m[1])
  return files.size ? [...files].sort().join('|') : null
}

export interface PageState {
  /** Something was typed or changed since this page was opened. */
  typed: boolean
  dialogOpen: boolean
  idleMs: number
  /** The page already reloaded itself for this same build, so doing it again could loop. */
  alreadyTried: boolean
}

/** Whether the page may reload by itself; otherwise the user gets a notice with a button. */
export function mayReload(s: PageState): boolean {
  return !s.typed && !s.dialogOpen && !s.alreadyTried && s.idleMs >= IDLE_MS
}
