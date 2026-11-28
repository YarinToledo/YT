import type { MarketData } from './market'

/** Fictional design fixture, imported by Analyze only for the browser-local demo. */
export const ANALYSIS_DEMO: MarketData = {
  symbol: 'GOOGL', fetchedAt: '2026-11-27T21:00:00.000Z',
  profile: { symbol: 'GOOGL', name: 'Alphabet · Design demo', price: 200, changePct: 1.25, marketCap: 2.4e12, beta: 1.1, sector: 'Communication Services', industry: 'Internet Content & Information', country: 'US', exchange: 'NASDAQ', website: 'https://abc.xyz', description: 'Fictional data for testing the interface. Alphabet operates businesses across search, advertising, video and cloud computing. These sample financial values are not company reports.', ceo: null, employees: null, image: null, currency: 'USD' },
  fundamentals: { pe: 25, ps: 6, pb: 5, evEbitda: 18, grossMargin: .57, operatingMargin: .3, netMargin: .25, roe: .28, debtToEquity: .12, currentRatio: 2.1, dividendYield: .004, fcfYield: .035 },
  years: [{ year: '2023', revenue: 280e9, netIncome: 60e9, eps: 5 }, { year: '2024', revenue: 300e9, netIncome: 70e9, eps: 6 }, { year: '2025', revenue: 336e9, netIncome: 84e9, eps: 8 }],
  bars: Array.from({ length: 365 }, (_, i) => {
    const close = i === 364 ? 200 : 170 + i * .078 + Math.sin(i / 13) * 6 + Math.sin(i / 3) * 1.4
    return { date: new Date(Date.UTC(2025, 10, 28 + i)).toISOString().slice(0, 10), open: close - .4, high: close + 1.6, low: close - 1.5, close, volume: 20e6 + i * 1000 }
  }),
  peers: [], errors: {},
}
