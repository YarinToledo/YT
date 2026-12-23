import {lazy,Suspense,useLayoutEffect,useRef} from 'react'
import studio from './studio.html?raw'
import frameStyles from './frame4.css?raw'
import type {taskFor} from './workspaces6'
const Desk=lazy(()=>import('../pages/Agents').then(m=>({default:m.DeskAction})))
const More=lazy(()=>import('../pages/More'))
type Task=NonNullable<ReturnType<typeof taskFor>>

export default function Task6({task,account,close}:{task:Task;account:unknown;close:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null)
 const frame=useRef<HTMLIFrameElement>(null)
 useLayoutEffect(()=>{
   const el=dialog.current!
   el.showModal()
   return ()=>el.close()
 },[])
 useLayoutEffect(()=>{
   const el=frame.current
   if(!el || !account)return
   Object.assign(el,{taskAccount:account})
   if(!el.hasAttribute('srcdoc'))el.srcdoc=studio.replace('</style>',frameStyles+'\nheader,.mobile,.foot,main>.section:first-child>h1{display:none!important}main{margin-top:0!important}main>.section:first-child{min-height:0!important;margin:0 auto!important;padding-block:8px!important}</style>')
   else (el.contentWindow as any)?.updateScenario?.()
 },[account])
 return <dialog ref={dialog} className="task6" dir="rtl" aria-labelledby="task6Title" onCancel={e=>{e.preventDefault();close()}}>
  <div className="taskHead6"><strong id="task6Title">{task.label}</strong><button onClick={close} autoFocus>סגירה ✕</button></div>
  {task.id===30?<div className="taskContent6 desk stack"><Suspense fallback="טוען…"><Desk kind={task.tool} symbol={task.symbol||''}/></Suspense></div>:
    task.id===6?<div className="taskContent6"><Suspense fallback="טוען…"><More/></Suspense></div>:
    account?<iframe ref={frame} data-task={task.tool} title={task.label}/>:
    <p role="status">{account===null?'חסרים נתוני סגירה תואמים. ניתן לסגור ולהמשיך לעבוד.':'ממתינים לנתוני התיק…'}</p>}
 </dialog>
}
