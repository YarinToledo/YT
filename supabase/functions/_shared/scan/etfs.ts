// GENERATED from apps/web/src/lib by apps/web/scripts/sync-shared.mjs. Edit the source, then run npm run sync:shared.
/** ETFs and ETNs told apart without the contract's stock type. The evening scan and the D0/D1 session rows carry no
 * stock type (the worker's STK.US.MAJOR scanners do not filter by it), yet the Gap rule allows no ETFs of any kind,
 * leveraged "ultra/pro" products included (lesson3@1:28:57-1:29:10), and Bollinger trades only the index ETFs and large
 * caps (bollinger@10:00-10:37; lesson3@0:06:27-0:06:39). Pure (synced to Deno).
 * A: a short list of funds the scanners return often, not every fund; the contract type decides whenever it is known. */
import { detectLeverage } from './leveraged.ts'

/** Unleveraged index, sector, bond, commodity, volatility and crypto funds often found by MOST_ACTIVE / HOT_BY_VOLUME (A).
 * Leveraged and inverse funds come from leveraged.ts. */
export const KNOWN_ETFS: readonly string[] = [
  // Broad index
  'SPY', 'QQQ', 'IWM', 'DIA', 'VOO', 'IVV', 'VTI', 'RSP', 'QQQM', 'SPLG', 'MDY', 'IJR', 'IJH', 'VTV', 'VUG', 'SCHD', 'SPYG', 'SPYV',
  // Sector and industry
  'XLK', 'XLF', 'XLE', 'XLV', 'XLI', 'XLY', 'XLP', 'XLU', 'XLB', 'XLRE', 'XLC', 'SMH', 'SOXX', 'XBI', 'IBB', 'KRE', 'KBE', 'XOP',
  'XHB', 'XRT', 'ITB', 'IYR', 'VNQ', 'GDX', 'GDXJ', 'SIL', 'URA', 'TAN', 'ICLN', 'JETS', 'ARKK', 'ARKG', 'IGV', 'CIBR', 'HACK', 'FDN',
  // Countries and regions
  'EEM', 'EFA', 'VEA', 'VWO', 'FXI', 'KWEB', 'MCHI', 'EWZ', 'EWJ', 'EWW', 'EWY', 'EWT', 'INDA', 'EWG', 'EWU',
  // Bonds
  'TLT', 'IEF', 'SHY', 'HYG', 'JNK', 'LQD', 'AGG', 'BND', 'TIP', 'BIL', 'SGOV',
  // Commodities and volatility
  'GLD', 'IAU', 'SLV', 'USO', 'UNG', 'DBC', 'PDBC', 'CPER', 'VXX', 'VIXY',
  // Spot crypto
  'IBIT', 'FBTC', 'GBTC', 'BITO', 'ARKB', 'BITB', 'ETHA', 'ETHE',
  // Option-income funds (covered calls; single-stock ones trade like their stock but are funds)
  'JEPI', 'JEPQ', 'QYLD', 'XYLD', 'TSLY', 'MSTY', 'NVDY', 'CONY', 'YMAX', 'ULTY', 'PLTY', 'AMDY',
]

const KNOWN = new Set(KNOWN_ETFS)
/** A fund's name when the row has one (IBKR longName, the scan's name). Not 'trust' or 'fund' alone: REITs and
 * closed-end funds use them too. Not fund families that are also listed companies (WisdomTree Inc, WT). */
const ETF_NAME = /\b(etf|etn|exchange[- ]traded|ishares|spdr|proshares|direxion|vaneck|graniteshares|leverage shares)\b/i

/** True when the symbol is a known ETF/ETN, a leveraged or inverse fund (leveraged.ts, ticker or name), or its name
 * reads as a fund. False means only that nothing says so, not that it is a stock. */
export function knownEtf(symbol: string, name?: string | null): boolean {
  const s = symbol.trim().toUpperCase()
  if (KNOWN.has(s)) return true
  if (detectLeverage(s, name) != null) return true
  return name != null && ETF_NAME.test(name)
}
