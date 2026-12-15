import {canTest} from './planPolicy.ts'
import type {LabRun,LabConfig} from './lab.ts'
import type {SystemAuditPowerPlan} from './systemAudit.ts'
import {evidence} from './evidence.ts'
import {receipt} from './receipt.ts'
import {selectGameBoostPowerPlan} from './gameBoost.ts'
import type {RigResourceSample} from './telemetry.ts'
import type {RigGameProfile} from './gameProfiles.ts'
export function rankActions(input:{
  config:LabConfig;plans:SystemAuditPowerPlan[];runs:LabRun[];samples:RigResourceSample[]
  profile:RigGameProfile;achievement?:number;now?:number
}){
  const {config,plans,runs,samples,profile,now}=input
  const activePlan=plans.find(v=>v.guid===config.original)
  if(!activePlan || profile.allowPlan===false || !profile.conditions || !config.displays || config.displays==='null' ||
    config.drivers.includes('"driverVersion":null') || /^(unknown|n\/a|unavailable)$/i.test(profile.conditions.version) ||
    config.target==='refresh' || (typeof config.target==='number' && (input.achievement==null || input.achievement>=95)) ||
    config.source!==(profile.performanceGoal==='battery-efficiency'?'battery':'ac')) return []
  return plans.flatMap(plan=>{
    if(plan.guid===config.original||!canTest(config.source,plan.name,plan.trial))return []
    const candidate=selectGameBoostPowerPlan({goal:profile.performanceGoal,plans:[activePlan,plan],activePlan,samples,now})
    if(!candidate)return []
    const trials=runs.filter(r=>r.plan?.guid===plan.guid&&r.plan.name===plan.name&&r.config.profileId===profile.id)
    const groups=new Map(trials.map(t=>[t.config.duration+'-'+t.config.warmup,t.config]))
    const scores=[...groups.values()].map(({duration,warmup})=>evidence(runs.filter(r=>!r.plan||r.plan.name===plan.name),{...config,duration,warmup},plan.guid,true,now))
    if(scores.some(s=>s.status==='performance regression'))return []
    const best=scores.filter(s=>s.status==='beneficial').sort((a,b)=>b.pairs.length-a.pairs.length)[0]
    if(!best)return []
    const lowChange=best.pairs.reduce((n,p)=>n+p.low,0)/best.pairs.length
    return [{pairs:best.pairs,plan,original:activePlan.guid,meanChange:best.gain,lowChange,reason:candidate.reason+' '+best.pairs.length+' matched Lab pairs averaged '+best.gain.toFixed(1)+'% higher present rates. Results may vary.',
      comparison:receipt(best)}]
  }).sort((a,b)=>b.pairs.length-a.pairs.length||b.meanChange-a.meanChange)
}
