// Same pure rules for the authenticated function and local regression checks.
import {buildLtPlan,type LtPlanInput} from './ltPlan'
import {forwardTest} from './forwardTest'
import {screenAll,sectorStats} from './ltRules'
import type {Plan} from './planTypes'
import type {LtMetrics,LtInputs} from './ltTypes'
import type {LtCriteria} from './ltCriteria'
import type {Held} from './allocation'

export type Input51 =
 |{mode:'screen';metrics:LtMetrics[];criteria:LtCriteria;inputs:Record<string,LtInputs>;today:string}
 |{mode:'forward';plans:Plan[];cost:number|null}
 |{mode:'balance';plan:Omit<LtPlanInput,'holdings'>&{holdings:[string,Held][]}}

export function compute51(p:Input51){
 if(p.mode==='screen'&&Array.isArray(p.metrics)&&p.metrics.length<=3000&&/^\d{4}-\d{2}-\d{2}$/.test(p.today)){
  const ctx={today:p.today}
  return {ctx,rows:screenAll(p.metrics,p.criteria,p.inputs,ctx),stats:sectorStats(p.metrics,p.criteria,ctx)}
 }
 if(p.mode==='forward'&&Array.isArray(p.plans)&&p.plans.length<=5000&&(p.cost===null||Number.isFinite(p.cost)))return forwardTest(p.plans,p.cost)
 if(p.mode==='balance'&&p.plan.candidates.length<=3000&&p.plan.holdings.length<=500&&p.plan.model.core.length<=12&&
   Number.isFinite(p.plan.equity)&&(p.plan.model.slots??10)<=50)
  return buildLtPlan({...p.plan,holdings:new Map(p.plan.holdings)})
 throw Error('Invalid calculation')
}
