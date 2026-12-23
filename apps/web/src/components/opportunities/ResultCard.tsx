import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useT } from '../../lib/i18n'
import { dateTime, money, signedPct } from '../../lib/format'
import { dayLabel, freshLine, FRESH_SYMBOL, type Freshness, type LevelSet, type StatusLine } from '../../lib/resultView'

/** Freshness of one result, as text with a symbol (colour is never the only signal). */
export function ResultFreshness({ f }: { f: Freshness }) {
  const t = useT()
  const line = freshLine(f)
  return (
    <span className={`res-chip res-fresh ${f.kind}`}>
      <span aria-hidden="true">{FRESH_SYMBOL[f.kind]}</span> {t(line.key, line.vars)}
    </span>
  )
}

/** "Data of session DD.MM.YYYY · sent HH:MM" with the freshness chip. A missing time is said, never replaced by now. */
export function ResultDataTime({ f, sentAt, sentLabel = 'sent' }: { f: Freshness; sentAt: string | null; sentLabel?: 'sent' | 'fetched' }) {
  const t = useT()
  const day = dayLabel(f.barDay)
  return (
    <div className="res-time">
      <ResultFreshness f={f} />
      <span className="res-time-text">
        {day ? t('Data of session {d}', { d: `⁦${day}⁩` }) : t('Data time unknown')}
        {' · '}
        {sentAt ? t(sentLabel === 'sent' ? 'Sent {at}' : 'Fetched {at}', { at: `⁦${dateTime(sentAt)}⁩` }) : t(sentLabel === 'sent' ? 'Send time unknown' : 'Fetch time unknown')}
      </span>
    </div>
  )
}

/** The rule-computed levels. Shown only for a validated level set (resultView.validLevels); the wording says it is a
 * scenario computed by the strategy's rules, not an order or a recommendation. */
export function ResultScenario({ levels, rr }: { levels: LevelSet; rr?: number | null }) {
  const t = useT()
  return (
    <section className="res-scenario" aria-label={t('Scenario computed by the strategy rules')}>
      <div className="res-scenario-head">
        <h4>{t('Scenario computed by the strategy rules')}</h4>
        <small>{t('Not an order and not a recommendation')}</small>
      </div>
      <dl className="res-levels">
        <div><dt>{t('Entry level by the rule')}</dt><dd><bdi>{money(levels.entry)}</bdi></dd></div>
        <div className="stop"><dt>{t('Stop by the rule')}</dt><dd><span aria-hidden="true">▼ </span><bdi>{money(levels.stop)}</bdi></dd></div>
        <div className="target"><dt>{rr != null ? t('Target by the rule ({r})', { r: `⁦${rr}R⁩` }) : t('Target by the rule')}</dt><dd><span aria-hidden="true">▲ </span><bdi>{money(levels.target)}</bdi></dd></div>
      </dl>
    </section>
  )
}

export interface ResultCardProps {
  symbol: string
  name?: string | null
  /** Small factual tags beside the symbol (strategy, source, leverage, AI view). */
  tags?: ReactNode
  status: StatusLine
  /** One-line reason the stock is in the list. */
  reason: ReactNode
  freshness: Freshness
  sentAt: string | null
  sentLabel?: 'sent' | 'fetched'
  price?: { value: number; changePct?: number | null } | null
  /** Validated levels, or null (then the scenario block is not shown). */
  scenario: LevelSet | null
  rr?: number | null
  /** Shown instead of the scenario when the rules set no levels yet (why there are none). */
  noScenario?: ReactNode
  /** Short warnings that must stay visible (leveraged ETF). */
  notice?: ReactNode
  actions?: ReactNode
  /** Everything else: checks, chart, position size, entry guide, metrics. */
  details?: ReactNode
  dim?: boolean
}

/** One scan result: symbol and name, a one-line reason, data time and freshness, the computed scenario when the levels
 * are valid, actions, and the rest under "פרטים". Stacks to one column at ≤760px (styles in the css hand-off). */
export default function ResultCard(p: ResultCardProps) {
  const t = useT()
  return (
    <article className={`res-card${p.dim ? ' dim' : ''}`}>
      <header className="res-head">
        <div className="res-id">
          <Link className="ticker" dir="ltr" to={`/analyze?s=${encodeURIComponent(p.symbol)}`}>{p.symbol}</Link><Link className="btn sm secondary" to={`/plan?desk=${encodeURIComponent(p.symbol)}`}>לתכנון יומי ←</Link>
          {p.name && <span className="res-name">{p.name}</span>}
          {p.tags && <span className="res-tags">{p.tags}</span>}
        </div>
        {p.price && (
          <div className="res-price">
            <b><bdi>{money(p.price.value)}</bdi></b>
            {p.price.changePct != null && Number.isFinite(p.price.changePct) && (
              <span className={p.price.changePct >= 0 ? 'positive' : 'negative'}>
                <span aria-hidden="true">{p.price.changePct >= 0 ? '▲' : '▼'} </span><bdi>{signedPct(p.price.changePct)}</bdi>
              </span>
            )}
          </div>
        )}
      </header>
      <p className="res-status">
        <span className={`res-chip ${p.status.tone}`}><span aria-hidden="true">{p.status.symbol}</span> {t(p.status.key, p.status.vars)}</span>
      </p>
      <p className="res-reason">{p.reason}</p>
      <ResultDataTime f={p.freshness} sentAt={p.sentAt} sentLabel={p.sentLabel} />
      {p.notice}
      {p.scenario ? <ResultScenario levels={p.scenario} rr={p.rr} /> : p.noScenario ? <p className="res-no-scenario">{p.noScenario}</p> : null}
      {p.actions && <div className="res-actions">{p.actions}</div>}
      {p.details && (
        <details className="res-details">
          <summary>{t('Details')}</summary>
          <div className="res-details-body">{p.details}</div>
        </details>
      )}
    </article>
  )
}
