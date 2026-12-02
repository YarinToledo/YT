import { useRef, useState } from 'react'
import { useLang, useT } from '../../lib/i18n'
import { money, shortDate, signedPct } from '../../lib/format'
import { sma, type Bar } from '../../lib/indicators'
import type { MarketData } from '../../lib/market'
import type { MarketState } from '../../lib/analyzeView'
import { Missing } from './Section'

/** A date and time in the UI language, isolated so it reads correctly inside Hebrew text. */
export function useWhen() {
  const { lang } = useLang()
  return (v: string | number | null | undefined, withTime = true) => {
    if (v == null) return ''
    const d = new Date(v)
    if (!Number.isFinite(d.getTime())) return ''
    const s = new Intl.DateTimeFormat(lang === 'he' ? 'he-IL' : 'en-US', withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(d)
    return `⁨${s}⁩`
  }
}

/** The line that says where the numbers come from and how old they are. A failed load says why, never "as of now". */
export function MarketStatusLine({ state, onRefresh }: { state: MarketState; onRefresh(): void }) {
  const t = useT()
  const when = useWhen()
  if (state.kind === 'idle') return null
  if (state.kind === 'loading') return <p className="az-status" role="status">{t('Loading market data…')}</p>
  if (state.kind === 'failed') {
    return (
      <div className="az-status az-status-warn" role="alert">
        <p><span aria-hidden="true">! </span><b>{t('Market data could not be loaded.')}</b> {t('No price or date is shown.')}</p>
        <p className="az-reason">{t('Reason')}: {t(state.reason)}</p>
        <button type="button" className="btn sm secondary" onClick={onRefresh}>{t('Try again')}</button>
      </div>
    )
  }
  const copy = state.copy === 'demo' ? t('Fictional example data · not market prices')
    : state.copy === 'stale' ? t('The provider is not answering now (usually the daily limit). Showing the copy saved {d}.', { d: when(state.savedAt) })
      : state.copy === 'saved' ? t('Saved copy from {d} · refreshes after 6 hours', { d: when(state.savedAt) })
        : t('Retrieved {d}', { d: when(state.fetchedAt) })
  return (
    <div className={`az-status${state.copy === 'stale' ? ' az-status-warn' : ''}`}>
      <p>
        {state.copy === 'stale' && <span aria-hidden="true">! </span>}
        {state.provider && state.copy !== 'demo' && <>{t('Provider')}: <bdi>{state.provider}</bdi> · </>}
        {state.lastBar ? <>{t('Last daily close {d}', { d: `⁦${state.lastBar}⁩` })} · </> : null}
        {copy}
        {state.copy !== 'demo' && <> · {t('Delayed provider snapshot, not real-time')}</>}
      </p>
      {state.refreshError && <p className="az-reason"><span aria-hidden="true">! </span>{t('The refresh failed; the data above is unchanged.')} {t('Reason')}: {t(state.refreshError)}</p>}
      {state.copy !== 'demo' && (
        <button type="button" className="pf-link-btn" disabled={state.refreshing} onClick={onRefresh}>{state.refreshing ? t('Refreshing…') : t('Refresh data')}</button>
      )}
    </div>
  )
}

/** Price, daily change and the one-year chart with its 50- and 200-day averages. */
export default function PriceSection({ data, state, onRefresh }: { data: MarketData | null; state: MarketState; onRefresh(): void }) {
  const t = useT()
  const p = data?.profile
  const lastClose = data?.bars.length ? data.bars[data.bars.length - 1].close : null
  const price = p?.price ?? lastClose
  const chg = p?.changePct ?? null
  return (
    <>
      <MarketStatusLine state={state} onRefresh={onRefresh} />
      {state.kind === 'ok' && data && (
        <>
          <div className="az-price-row">
            <div>
              <span className="az-label">{t(p?.price != null ? 'Price in the snapshot' : 'Last daily close')}</span>
              <div className="az-price az-num">{price != null ? money(price) : <Missing reason="The provider returned no price for this symbol" />}</div>
            </div>
            {chg != null && (
              <div>
                <span className="az-label">{t('Change on the day')}</span>
                <div className={`az-num az-chg ${chg > 0 ? 'positive' : chg < 0 ? 'negative' : ''}`}>
                  {chg !== 0 && <span aria-hidden="true">{chg > 0 ? '▲ ' : '▼ '}</span>}<bdi>{signedPct(chg / 100)}</bdi>
                </div>
              </div>
            )}
          </div>
          {data.bars.length > 1
            ? <PriceChart bars={data.bars} />
            : <p className="az-empty-line">{t('No price history is available, so there is no chart.')}{data.errors.history ? ` ${t('Reason')}: ${t(data.errors.history)}` : ''}</p>}
        </>
      )}
    </>
  )
}

function PriceChart({ bars }: { bars: Bar[] }) {
  const t = useT()
  const [hover, setHover] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const W = 700, H = 240
  const closes = bars.map(b => b.close)
  const s50All = sma(closes, 50), s200All = sma(closes, 200)
  const n = Math.min(252, bars.length)
  const view = bars.slice(-n), s50 = s50All.slice(-n), s200 = s200All.slice(-n)
  const vals = [...view.map(b => b.close), ...s50.filter((v): v is number => v != null), ...s200.filter((v): v is number => v != null)]
  let lo = Math.min(...vals), hi = Math.max(...vals)
  const pad = (hi - lo) * 0.08 || 1
  lo -= pad; hi += pad
  const x = (i: number) => (i / Math.max(1, n - 1)) * W
  const y = (v: number) => (1 - (v - lo) / (hi - lo)) * H
  const path = (vs: (number | null)[]) => {
    let d = '', pen = false
    vs.forEach((v, i) => {
      if (v == null) { pen = false; return }
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  const labels = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(f * (n - 1)))
  function onMove(e: React.PointerEvent) {
    const r = ref.current!.getBoundingClientRect()
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))))
  }
  return (
    <div className="analysis-price-chart az-chart">
      <div className="chart-wrap" ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={t('Price chart')}>
          <path className="chart-grid" d={`M0 1H${W} M0 ${H / 2}H${W} M0 ${H - 1}H${W}`} />
          <path className="chart-ma200" d={path(s200)} />
          <path className="chart-ma50" d={path(s50)} />
          <path className="chart-line" d={path(view.map(b => b.close))} />
        </svg>
        {hover != null && (
          <>
            <div className="chart-cursor" style={{ left: `${(hover / (n - 1)) * 100}%` }} />
            <div className="chart-tip" style={{ left: `${Math.min(85, Math.max(15, (hover / (n - 1)) * 100))}%` }}>
              {shortDate(view[hover].date)} · <b>{money(view[hover].close)}</b>
            </div>
          </>
        )}
      </div>
      <div className="chart-labels" dir="ltr">{labels.map(i => <span key={i}>{shortDate(view[i].date)}</span>)}</div>
      <div className="legend">
        <span><i className="swatch price" />{t('Price')}</span>
        <span><i className="swatch ma50" />{t('50-day average')}</span>
        <span><i className="swatch ma200" />{t('200-day average')}</span>
      </div>
    </div>
  )
}
