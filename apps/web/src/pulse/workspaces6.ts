import pages from './pages.json'

// First ID is the canonical destination. Further IDs are modes, anchors or actions.
export const workspaces = [
  ['בית',1],['סיכום יומי',2],['מיני',3],['התראות',4,5],['הגדרות',8,9,6,7],
  ['התיק שלי',11,12,10,15,16],['טווח ארוך',13,14],['ביצועים',17,37,38],
  ['תוכנית ועסקה',18,19,32,30],['עסקאות פתוחות',20],['גרפים',21],['ניהול סיכונים',22],
  ['בדיקת אסטרטגיות',23],['מחקר חברה',24,26,36],['ניתוח מניה',25],
  ['איתור ומעקב',28,27,29],['יומן מסחר',31,33,34,35,39,40,41]
] as const
export function workspace(id:number){
  return workspaces.find(([, ...ids])=>(ids as number[]).includes(id))
}
export function taskFor(path:string){
  if(path==='/agents'||path.startsWith('/agents?')){
    const params=new URLSearchParams(path.split('?')[1])
    const symbol=(params.get('s')||'').trim().toUpperCase()
    const actions=[
      ['backtest','בדיקת אסטרטגיה היסטורית','/plan'],
      ['risk','תרחיש ירידה של 20%','/risk'],
      ['journal','סקירת 20 העסקאות האחרונות','/journal'],
      ['portfolio','בניית תיק לטווח ארוך','/long-term']
    ]
    const [tool,label,host]=actions.find(([k])=>k===params.get('tool'))??actions[0]
    return {id:30,label,host,tool,symbol:/^[A-Z0-9.-]{1,12}$/.test(symbol)?symbol:''}
  }
  const id=pages.findIndex(p=>p.path===path)+1
  const host=workspace(id)
  if(!host || (id!==6 && (id===1 || !path.startsWith('/dashboard?learn='))))return null
  return {id,label:pages[id-1].label,host:pages[host[1]-1].path,tool:id===6?'more':path.split('learn=')[1]}
}
