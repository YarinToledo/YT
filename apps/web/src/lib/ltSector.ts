/** Sector facts shared by ltMetrics and ltIndustry, in a file that imports neither (it broke an import cycle between
 * them). Pure (synced to Deno). */

/** GICS Financials, or SIC 6000–6799 except 6798 (REITs). */
export function isFinancial(sector: string | null, sic?: number | null): boolean {
  if (sector) return sector === 'Financials'
  return typeof sic === 'number' && sic >= 6000 && sic <= 6799 && sic !== 6798
}
