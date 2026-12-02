/** The five primary destinations, in the order the user chose. Everything else sits under "More" (/more). */
export const PRIMARY: readonly string[] = Object.freeze(['/', '/plan', '/long-term', '/opportunities', '/analyze'])

/** Pages that live inside a primary section under their own URL. */
const SECTION_OF: Readonly<Record<string, string>> = Object.freeze({ '/watch': '/opportunities', '/scanner': '/opportunities', '/hot': '/opportunities' })

/** The navigation item that owns `pathname`: a primary page itself, /opportunities for its old standalone pages, and
 * "More" (/more) for every other page. */
export function navSection(pathname: string): string {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  if (PRIMARY.includes(path)) return path
  return SECTION_OF[path] ?? '/more'
}
