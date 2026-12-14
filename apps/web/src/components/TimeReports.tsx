import { useMemo, useState } from 'react'
import ScrollableTable from './living/ScrollableTable'
import Explain from './Explain'
import { tradingTrades } from '../lib/calc'
import { pct, rMult, signedMoney, tone } from '../lib/format'
import { useLang, useT } from '../lib/i18n'
import { useStore } from '../lib/store'
import { byEntryHour, byEntryWeekday, calendarMonths, dailyPnl, hourLabel, monthGrid, type TimeGroup } from '../lib/timeStats'
import WinRange from './WinRange'

function TimeTable({ title, col, groups, label, untimed }: { title: string; col: string; groups: TimeGroup[]; label: (k: number) => string; untimed: number }) {
  const t = useT()
  return (
    <section className="card table-card">
      <div className="card-head"><div className="card-title">{title}</div></div>
      {groups.length === 0 ? <div className="empty" style={{ marginTop: 18 }}>{t('No closed trades with an entry time yet.')}</div> : (
        <ScrollableTable label={title} style={{ marginTop: 18 }}>
          <table>
            <thead><tr><th>{col}</th><th className="num">{t('Trades')}</th><th className="num">{t('Win rate')}</th><th className="num">{t('Avg R')}</th><th className="num">{t('Net P&L')}</th></tr></thead>
            <tbody>
              {groups.map(({ key, stats: s }) => (
                <tr key={key}>
                  <td><bdi>{label(key)}</bdi></td>
                  <td className="num">{s.closed}</td>
                  <td className="num">{pct(s.winRate, 0)}<WinRange p={s.winRate} n={s.wins + s.losses} /></td>
                  <td className={`num ${tone(s.avgR ?? 0)}`}>{rMult(s.avgR)}</td>
                  <td className={`num ${tone(s.net)}`}>{signedMoney(s.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
      )}
      {untimed > 0 && <p className="hint">{untimed === 1 ? t('1 closed trade has no entry time and is not counted here.') : t('{n} closed trades have no entry time and are not counted here.', { n: untimed })}</p>}
    </section>
  )
}

/** Results by New York entry hour and weekday: when the strategy works and when to stay out. */
export function TimeReports() {
  const t = useT()
  const { lang } = useLang()
  const all = useStore().trades
  const trades = useMemo(() => tradingTrades(all), [all])
  const hours = useMemo(() => byEntryHour(trades), [trades])
  const weekdays = useMemo(() => byEntryWeekday(trades), [trades])
  // 2026-11-30 is a Monday: weekday k is that date plus k − 1 days.
  const dayName = (k: number) => new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en-US', { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 29 + k)))
  return (
    <section className="grid two-col">
      <TimeTable title={t('By entry hour (New York)')} col={t('Hour (NY)')} groups={hours.groups} label={hourLabel} untimed={hours.untimed} />
      <TimeTable title={t('By weekday')} col={t('Day')} groups={weekdays.groups} label={dayName} untimed={weekdays.untimed} />
    </section>
  )
}

/** Daily realized P&L, one month at a time, Monday to Friday (New York day of exit). */
export function PnlCalendar() {
  const t = useT()
  const { lang } = useLang()
  const all = useStore().trades
  const trades = useMemo(() => tradingTrades(all), [all])
  const { days, undated } = useMemo(() => dailyPnl(trades), [trades])
  const months = useMemo(() => calendarMonths(days), [days])
  const [picked, setPicked] = useState<string | null>(null)
  const month = picked && months.includes(picked) ? picked : months[0] ?? null
  const grid = useMemo(() => (month ? monthGrid(month, days) : null), [month, days])
  const locale = lang === 'he' ? 'he-IL' : 'en-US'
  const monthName = (k: string) => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${k}-15T12:00:00Z`))
  const dayHead = (i: number) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 30 + i)))
  const idx = month ? months.indexOf(month) : -1
  const nTrades = (n: number) => (n === 1 ? t('1 trade') : t('{n} trades', { n }))

  return (
    <section className="card pnl-cal-card">
      <div className="card-head">
        <div>
          <div className="card-title">{t('Daily P&L calendar')}</div>
          <Explain><p className="subtle">{t('Realized P&L of trading trades by the New York day they closed. Long-term holdings are not included.')}</p></Explain>
        </div>
        {months.length > 0 && (
          <div className="pnl-cal-nav">
            <button type="button" className="btn secondary" disabled={idx >= months.length - 1} onClick={() => setPicked(months[idx + 1])} aria-label={t('Previous month')}><span aria-hidden="true">{lang === 'he' ? '→' : '←'}</span></button>
            <select value={month ?? ''} onChange={e => setPicked(e.target.value)} aria-label={t('Month')}>
              {months.map(m => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
            <button type="button" className="btn secondary" disabled={idx <= 0} onClick={() => setPicked(months[idx - 1])} aria-label={t('Next month')}><span aria-hidden="true">{lang === 'he' ? '←' : '→'}</span></button>
          </div>
        )}
      </div>
      {!grid ? <div className="empty" style={{ marginTop: 18 }}>{t('No closed trades yet.')}</div> : (
        <>
          <div className="pnl-cal-summary">
            <span>{t('Month')}: <b className={tone(grid.net)}>{signedMoney(grid.net)}</b></span>
            <span>{nTrades(grid.trades)}</span>
            <span className="positive">{grid.greenDays === 1 ? t('1 green day') : t('{n} green days', { n: grid.greenDays })}</span>
            <span className="negative">{grid.redDays === 1 ? t('1 red day') : t('{n} red days', { n: grid.redDays })}</span>
          </div>
          <div className="pnl-cal" role="table" aria-label={t('Daily P&L calendar')}>
            <div className="pnl-cal-row pnl-cal-head" role="row">{[0, 1, 2, 3, 4].map(i => <div key={i} role="columnheader">{dayHead(i)}</div>)}</div>
            {grid.weeks.map((w, wi) => (
              <div className="pnl-cal-row" role="row" key={wi}>
                {w.map((c, i) => c == null ? <div key={i} className="pnl-cal-cell out" role="cell" /> : (
                  <div key={i} role="cell" className={`pnl-cal-cell ${c.trades ? (c.net > 0 ? 'up' : c.net < 0 ? 'down' : 'flat') : 'none'}`}
                    title={c.trades ? t('{n} trades · {w} wins · {l} losses', { n: c.trades, w: c.wins, l: c.losses }) : undefined}>
                    <span className="pnl-cal-date">{Number(c.day.slice(8))}</span>
                    {c.trades > 0 && <><b className={tone(c.net)}>{signedMoney(c.net)}</b><small>{nTrades(c.trades)}</small></>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      {grid && grid.weekendTrades > 0 && <p className="hint">{grid.weekendTrades === 1 ? t('1 trade closed on a weekend: it is in the month total but not in the grid. Check its exit time.') : t('{n} trades closed on a weekend: they are in the month total but not in the grid. Check their exit times.', { n: grid.weekendTrades })}</p>}
      {undated > 0 && <p className="hint">{undated === 1 ? t('1 closed trade has no exit time and is not shown.') : t('{n} closed trades have no exit time and are not shown.', { n: undated })}</p>}
    </section>
  )
}
