import { useEffect, useState } from 'react'
import { supabase } from './data'
import { etDay } from './marketClock'
import { usePref } from './prefs'
import { isTop10List, parseTop10, type Top10List } from './top10'
import { SERVER_WAIT_MS, withTimeout } from './withTimeout'

export type MonthlyTop10 = Top10List & { checkedOn: string; provider: 'fmp' | 'sec' }
const isManualOrNull = (v: unknown): v is Top10List | null => v === null || isTop10List(v)
export function parseMonthlyTop10(row: unknown, today: string): MonthlyTop10 | null {
  if (!row || typeof row !== 'object') return null
  const r = row as { key?: unknown; as_of?: unknown; data?: { asOf?: unknown; checkedOn?: unknown; source?: unknown; holdings?: unknown } }
  const d = r.data
  if (!d || (d.source !== 'sec' && d.source !== 'fmp') || typeof d.checkedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.checkedOn) ||
    r.key !== `qqq_top10:${d.checkedOn.slice(0, 7)}` || d.checkedOn > today || typeof d.asOf !== 'string' || d.asOf !== r.as_of ||
    d.asOf > d.checkedOn || !Array.isArray(d.holdings) || d.holdings.length !== 10 ||
    d.holdings.some(h => !h || typeof h.symbol !== 'string' || !/^[A-Z0-9.\-]{1,12}$/.test(h.symbol) ||
      !Number.isFinite(h.weight) || h.weight <= 0)) return null
  const { symbols, error } = parseTop10(d.holdings.map(h => h.symbol).join(' '))
  const list: MonthlyTop10 = { symbols, asOf: d.asOf, checkedOn: d.checkedOn, provider: d.source }
  return !error && symbols.length === 10 && isTop10List(list) ? list : null
}

/** What the monthly job found on its last run (lt_reference 'qqq_top10_status', backend PR #138). */
export interface Top10Status { checkedOn: string; state: 'no_data' | 'saved' }
export function parseTop10Status(row: unknown): Top10Status | null {
  const d = (row as { data?: { checkedOn?: unknown; state?: unknown } } | null)?.data
  if (!d || typeof d.checkedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.checkedOn) || (d.state !== 'no_data' && d.state !== 'saved')) return null
  return { checkedOn: d.checkedOn, state: d.state }
}
/** The date of the last saved list when the job's last run found no data, else null (nothing to say). */
export function top10StaleSince(status: Top10Status | null, monthly: Pick<MonthlyTop10, 'checkedOn'> | null): string | null {
  return status?.state === 'no_data' && monthly ? monthly.checkedOn : null
}

export function useMonthlyTop10() {
  const [manual, setManual] = usePref<Top10List | null>('top10', null, isManualOrNull)
  const [monthly, setMonthly] = useState<MonthlyTop10 | null>(null)
  const [loading, setLoading] = useState(!!supabase)
  const [failed, setFailed] = useState(false)
  const [status, setStatus] = useState<Top10Status | null>(null)
  const today = etDay(Date.now())
  useEffect(() => {
    if (!supabase) return
    let alive = true
    withTimeout(supabase.from('lt_reference').select('key, as_of, data').like('key', 'qqq_top10:%')
      .lte('key', `qqq_top10:${today.slice(0, 7)}`).order('key', { ascending: false }).limit(12), SERVER_WAIT_MS)
      .then(({ data, error }) => {
        if (!alive) return
        if (error) setFailed(true)
        const list = !error && data?.map(r => parseMonthlyTop10(r, today)).find(x => x != null)
        if (list) setMonthly(list)
        setLoading(false)
      }, () => { if (alive) { setFailed(true); setLoading(false) } })
    // A status the server does not write yet (before #138) is simply not shown.
    withTimeout(supabase.from('lt_reference').select('data').eq('key', 'qqq_top10_status').maybeSingle(), SERVER_WAIT_MS)
      .then(({ data, error }) => { if (alive && !error) setStatus(parseTop10Status(data)) }, () => {})
    return () => { alive = false }
  }, [today])
  return { list: monthly ?? manual, monthly, manual, setManual, loading, failed, monthCurrent: monthly?.checkedOn.slice(0, 7) === today.slice(0, 7), staleSince: top10StaleSince(status, monthly) }
}
