export const thesisKeys = ['business', 'valuation', 'risks', 'change'] as const
export type ThesisKey = typeof thesisKeys[number]
export interface ThesisSource { id: string; title: string; url: string; filed: string }
export type ThesisSection = { text: string; sources: string[] }
export type ThesisSections = Record<ThesisKey, ThesisSection>
export interface ThesisReport { ticker: string; kind?: 'ai' | 'sec'; createdAt: string; lang: 'he' | 'en'; sources: ThesisSource[]; sections: ThesisSections }
export const validTicker = (v: unknown): v is string => typeof v === 'string' && /^[A-Z0-9][A-Z0-9.\-]{0,19}$/.test(v)
export function filingLink(cik: string, accession: string, doc: string): string | null {
  if (!/^\d{10}$/.test(cik) || !/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(?:htm|html)$/i.test(doc)) return null
  return 'https://www.sec.gov/Archives/edgar/data/' + Number(cik) + '/' + accession.replace(/-/g, '') + '/' + doc
}
export function parseSections(value: unknown, allowed: readonly string[], missing: string, lang?: 'he' | 'en'): ThesisSections {
  const x = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const sections = {} as ThesisSections
  for (const key of thesisKeys) {
    const section = x[key] as Partial<ThesisSection> | undefined
    const sources = Array.isArray(section?.sources) ? [...new Set(section.sources.filter(id => allowed.includes(id)))] : []
    const text = typeof section?.text === 'string' ? section.text.trim() : ''
    const heCount = text.match(/[\u05d0-\u05ea]/g)?.length ?? 0
    const enCount = text.match(/[a-z]/gi)?.length ?? 0
    const languageMatches = !lang || (lang === 'he' ? heCount >= 8 && heCount >= enCount * 0.32 : enCount >= 8 && enCount >= heCount * 2)
    sections[key] = languageMatches && text && sources.length && text.length <= 2800 ? { text, sources } : { text: missing, sources: [] }
  }
  return sections
}
