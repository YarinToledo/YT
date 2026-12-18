import { describe, expect, it } from 'vitest'
import { parseMonthlyTop10, parseTop10Status, top10StaleSince } from './useMonthlyTop10'
import { LONGTERM_HE } from './longterm-he'

describe('monthly QQQ display', () => {
  it('keeps the provider date separate from the refresh date and rejects invalid snapshots', () => {
    const today = '2026-12-13'
    const row = { key: 'qqq_top10:2026-12', as_of: '2026-12-11', data: {
      asOf: '2026-12-11', checkedOn: today, source: 'fmp',
      holdings: Array.from({ length: 10 }, (_, i) => ({ symbol: `T${i}`, weight: 10 - i })),
    } }
    expect(parseMonthlyTop10(row, today)).toMatchObject({ asOf: '2026-12-11', checkedOn: '2026-12-13', provider: 'fmp', symbols: Array.from({ length: 10 }, (_, i) => `T${i}`) })
    expect(parseMonthlyTop10(row, '2026-12-12')).toBeNull()
    expect(parseMonthlyTop10({ ...row, key: 'qqq_top10:2026-11' }, today)).toBeNull()
    expect(parseMonthlyTop10({ ...row, data: { ...row.data, holdings: [...row.data.holdings.slice(1), row.data.holdings[1]] } }, today)).toBeNull()
  })
})

describe('qqq_top10_status: "not updated since" (backend PR #138)', () => {
  const saved = { symbols: [], asOf: '2026-10-31', checkedOn: '2026-11-03', provider: 'sec' as const }
  it('reads the status row the monthly job writes', () => {
    expect(parseTop10Status({ data: { checkedOn: '2026-12-02', fmp: 'no data', sec: 'no data', state: 'no_data' } }))
      .toEqual({ checkedOn: '2026-12-02', state: 'no_data' })
    expect(parseTop10Status({ data: { checkedOn: '2026-12-02', state: 'saved', source: 'fmp', asOf: '2026-11-28' } }))
      .toEqual({ checkedOn: '2026-12-02', state: 'saved' })
  })
  it('a row it does not know is null, so nothing is said', () => {
    for (const bad of [null, {}, { data: null }, { data: { checkedOn: '2026-12-02', state: 'odd' } }, { data: { checkedOn: 'Dec 2', state: 'no_data' } }])
      expect(parseTop10Status(bad)).toBeNull()
  })
  it('the last check found nothing: the date of the last saved list', () => {
    expect(top10StaleSince({ checkedOn: '2026-12-02', state: 'no_data' }, saved)).toBe('2026-11-03')
  })
  it('nothing to say when the last check saved a list, there is no status, or no list was ever saved', () => {
    expect(top10StaleSince({ checkedOn: '2026-12-02', state: 'saved' }, saved)).toBeNull()
    expect(top10StaleSince(null, saved)).toBeNull()
    expect(top10StaleSince({ checkedOn: '2026-12-02', state: 'no_data' }, null)).toBeNull()
  })
  it('the line has its Hebrew, with the date placeholder kept', () => {
    expect(LONGTERM_HE['Not updated since {d}']).toBe('לא עודכן מאז {d}')
  })
})
