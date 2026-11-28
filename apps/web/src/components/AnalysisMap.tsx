import { useId } from 'react'
import { useT } from '../lib/i18n'
import { money, num2, pct } from '../lib/format'
import type { MarketData } from '../lib/market'
import type { Technicals } from '../lib/indicators'
import Icon from './Icon'

export type AnalysisLens = 'overview' | 'growth' | 'valuation' | 'health' | 'technical' | 'business' | 'news'

/** A navigation map, not a rating: each node opens the evidence for one lens. */
export default function AnalysisMap({ data, tech, selected, onSelect }: {
  data: MarketData | null
  tech: Technicals | null
  selected: AnalysisLens
  onSelect: (lens: AnalysisLens) => void
}) {
  const t = useT()
  const headingId = useId()
  const years = data?.years ?? []
  const previous = years[years.length - 2]?.revenue
  const latest = years[years.length - 1]?.revenue
  const growth = previous != null && previous > 0 && latest != null ? latest / previous - 1 : null
  const missing = t(data ? 'Data unavailable' : 'Available after loading data')
  const nodes: { id: AnalysisLens; label: string; value: string; note: string; icon: string }[] = [
    { id: 'growth', label: t('Growth'), value: growth == null ? missing : pct(growth, 1), note: t('Annual revenue growth'), icon: 'positions' },
    { id: 'valuation', label: t('Valuation'), value: data?.fundamentals?.pe != null && data.fundamentals.pe > 0 ? num2(data.fundamentals.pe, 1) : missing, note: t('P/E · trailing earnings'), icon: 'analytics' },
    { id: 'health', label: t('Financial health'), value: data?.fundamentals?.currentRatio == null ? missing : num2(data.fundamentals.currentRatio), note: t('Current ratio'), icon: 'risk' },
    { id: 'technical', label: t('Technical'), value: tech ? t(tech.trend === 'up' ? 'Uptrend' : tech.trend === 'down' ? 'Downtrend' : 'Sideways') : missing, note: t('Price and trend'), icon: 'analyze' },
    { id: 'business', label: t('Business'), value: data?.profile?.sector ?? missing, note: t('Explore the company'), icon: 'research' },
    { id: 'news', label: t('Research and news'), value: t('AI on demand'), note: t('Request a sourced review'), icon: 'journal' },
  ]
  return <section className="card analysis-map" aria-labelledby={headingId}>
    <div className="card-head"><div><div className="eyebrow">{t('Analysis map')}</div><h2 id={headingId}>{t('One company. The full picture.')}</h2></div><p className="subtle">{t('Choose a lens to explore the data behind it.')}</p></div>
    <div className="analysis-network">
      <svg className="analysis-connections" viewBox="0 0 1000 340" preserveAspectRatio="none" aria-hidden="true">
        {[50, 170, 290].map(y => <g key={y}><path d={`M250 ${y} C370 ${y},370 170,500 170`} /><path d={`M750 ${y} C630 ${y},630 170,500 170`} /></g>)}
      </svg>
      <div className="analysis-hub">
        {data?.profile?.image && <img src={data.profile.image} alt="" onError={e => { e.currentTarget.style.display = 'none' }} />}
        <strong>{data?.symbol ?? 'TRADEPILOT'}</strong>
        <span>{data ? money(data.profile?.price ?? tech?.price) : t('Choose a stock to begin')}</span>
        <small>{data?.profile?.name ?? t('Stock Analysis')}</small>
      </div>
      {nodes.map((node, i) => <button key={node.id} type="button" className={`analysis-node node-${i}${selected === node.id ? ' selected' : ''}`} aria-pressed={selected === node.id} disabled={!data} onClick={() => onSelect(node.id)}>
        <span className="analysis-node-icon"><Icon name={node.icon} size={22} /></span>
        <span className="analysis-node-copy"><span>{node.label}</span><b>{node.value}</b><small>{node.note}</small></span>
      </button>)}
    </div>
  </section>
}
