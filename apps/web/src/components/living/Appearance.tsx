import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLang } from '../../lib/i18n'
import type { PortfolioView } from '../../lib/portfolioView'
import { PORTFOLIO } from '../../lib/navSection'
import { money, signedMoney } from '../../lib/format'

const key = 'ttt-appearance'
function apply(light: boolean) {
  document.documentElement.dataset.appearance = light ? 'glass' : 'gold'
  document.querySelector('meta[name=theme-color]')?.setAttribute('content',light?'#eff4ff':'#100b19')
}
if(typeof document!=='undefined') {
  try { apply(localStorage.getItem(key)==='glass') } catch { apply(false) }
}
export function Appearance() {
  const {lang}=useLang()
  const [light,setLight]=useState(typeof document!=='undefined' && document.documentElement.dataset.appearance==='glass')
  const label=lang==='he'?(light?'מעבר למצב כהה':'מעבר למצב בהיר'):(light?'Dark mode':'Light mode')
  return <button type="button" className="tt-mode" aria-label={label} title={label} onClick={()=>{
    apply(!light);setLight(!light)
    try {localStorage.setItem(key,light?'gold':'glass')} catch { /* in-memory preference */ }
  }}>{light?'☾':'☼'}</button>
}

const actions=[
  [PORTFOLIO,'התיק שלי','My portfolio','החזקות, ביצועים וניתוח','Holdings and returns'],
  ['/#open-positions','מסחר','Trading','עסקאות ותכנון','Positions and planning'],
  ['/scanner','סורק מניות','Scanner','איתור הזדמנויות','Explore opportunities'],
  ['/journal','יומן מסחר','Trade journal','תיעוד, ניתוח ולקחים','Review your trades'],
  ['/long-term','תוכנית לטווח ארוך','Long-term plan','הקצאה ומעקב','Allocation and tracking'],
] as const

export function TradingHero({view}:{view:PortfolioView}) {
  const {lang}=useLang()
  const he=lang==='he'
  const holdings=new Map<string,number>()
  for(const {trade} of view.snapshot.rows) holdings.set(trade.symbol,(holdings.get(trade.symbol)??0)+trade.quantity)
  return <div className="tt-stage" dir={he?'rtl':'ltr'}>
    <div className="tt-sky">
      <h2 dir="ltr">Invest. Trade. <em>Build Long Term.</em></h2>
      <p>{he?'מחקר, ניהול תיק ומסחר במקום אחד.':'Research, portfolio management and trading.'}</p>
      <div><Link className="tt-focus" to="/opportunities">{he?'לניתוח הזדמנויות':'Opportunities'}　→</Link><Link to="/plan">{he?'התוכנית להיום':"Today's plan"}</Link></div>
    </div>
    {holdings.size>0&&<div className="tt-chips" dir="ltr">{Array.from(holdings,([sym,qty])=><Link key={sym} to={'/analyze?s='+encodeURIComponent(sym)}><b>{sym}</b><small>{qty.toLocaleString('en-US',{maximumFractionDigits:6})} {he?'יח׳':'units'}</small></Link>)}</div>}
    <div className="tt-doors">{actions.map(([url,hl,en,hd,ed],i)=><Link key={url} to={url}>
      <span aria-hidden="true" style={{backgroundPosition:(93.5-i*21.38)+'% 64%'}}/>
      <b>{he?hl:en}</b><small>{he?hd:ed}</small></Link>)}</div>
    <div className="tt-totals">{[
      [he?'מזומן פנוי':'Available cash',view.snapshot.cash==null?'—':money(view.snapshot.cash)],
      [he?'רווח ממומש':'Realized P&L',signedMoney(view.realized)],
      [he?'שווי תיק משוער':'Portfolio value',view.value.value==null?'—':money(view.value.value)]
    ].map(([label,v])=><Link key={label} to={PORTFOLIO}><small>{label}</small><bdi>{v}</bdi></Link>)}</div>
  </div>
}
