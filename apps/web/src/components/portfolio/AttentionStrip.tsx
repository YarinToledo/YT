import { useLang } from '../../lib/i18n'
import { ibkrLabelText } from '../../lib/ibkrPrices'
import { pct, px } from '../../lib/format'
import { ATTENTION_THRESHOLD, type AttentionItem } from '../../lib/portfolioView'
import type { Line } from '../../lib/systemStatus'

const iso = (s: string) => `⁦${s}⁩`

/** "דורש תשומת לב": conditions computed on screen from data that already exists (recorded stop / target vs the latest
 * price, expired prices, a silent service, holdings without a horizon). Not an alert engine: nothing is sent or stored.
 * Renders nothing when there is nothing to show. */
export default function AttentionStrip({ items }: { items: AttentionItem[] }) {
  const { t, lang } = useLang()
  if (!items.length) return null
  const line = (l: Line): string => {
    const vars: Record<string, string | number> = {}
    for (const [k, v] of Object.entries(l.vars ?? {})) vars[k] = typeof v === 'object' ? line(v) : v
    return t(l.key, vars)
  }
  const text = (a: AttentionItem) => {
    const vars: Record<string, string | number> = {}
    for (const [k, v] of Object.entries(a.vars)) {
      if (typeof v === 'object') vars[k] = line(v)
      else if (typeof v === 'number' && (k === 'price' || k === 'level')) vars[k] = px(v)
      else if (typeof v === 'number' && k === 'distance') vars[k] = pct(v, 1)
      else if (typeof v === 'string' && (k === 'symbol' || k === 'symbols')) vars[k] = iso(v)
      else vars[k] = v
    }
    const main = t(a.key, vars)
    // A fallback price says where it is from and when (e.g. a close two days ago), not only in the holdings row.
    return a.ibkr ? `${main} · ${t('IBKR price, not live: {when}', { when: ibkrLabelText(a.ibkr.price, a.ibkr.now, t, lang) })}` : main
  }
  const levels = items.some(a => a.kind === 'near-stop' || a.kind === 'near-target')
  return (
    <section className="pf-attn" aria-labelledby="pf-attn-title">
      <h2 className="pf-attn-title" id="pf-attn-title">{t('Needs attention')} <span className="pf-count">{iso(String(items.length))}</span></h2>
      <ul>
        {items.map((a, i) => (
          <li key={`${a.kind}-${a.symbol ?? ''}-${i}`} className={`pf-attn-item ${a.kind}`}>
            <span className="sys-mark warn" aria-hidden="true">!</span>
            <span>{text(a)}</span>
          </li>
        ))}
      </ul>
      {levels && <p className="subtle">{t('"Near" means within {p} of the price (a display threshold). Nothing is sent; this is computed on screen.', { p: iso(`${ATTENTION_THRESHOLD * 100}%`) })}</p>}
    </section>
  )
}
