import type {RigGameSession} from './gameBoost.ts'
import type {LabRun} from './lab.ts'
import type {BoostReport} from './boostMetrics.ts'
import {accumulate,type ActionLog,type CaptureContext} from './receiptMetrics.ts'
import {factors} from './frameGuard.ts'

export type PerformanceReceipt={
  id:string;source:'Gameplay'|'Lab'|'Center'|'Stability';profile:string;game:string;start:number;end?:number;state:string;partial:boolean
  restoration:string;actions:ActionLog[];context:CaptureContext;objective?:string|number;frames?:BoostReport['frames']
  measurement?:BoostReport['measurement'];comparison?:LabRun['comparison'];session?:string;note?:string;plan?:string
  decisions?:BoostReport["decisions"];events?:LabRun["guardEvents"];targetMessage?:string;provider?:string
}
function partial(f:BoostReport['frames']){
  return !f||f.count<100||!Number.isFinite(f.coveragePercent)||f.coveragePercent<98||f.interruptions>0||f.invalidSamples>0
}
export function gameReceipt(s:RigGameSession):PerformanceReceipt|undefined{
  if(!s.endedAt)return
  const r=s.report,f=r?.frames
  const lifecycle=r?.lifecycle??(s.state==='recovery-required'?'interrupted':'completed')
  const interrupted=lifecycle==='interrupted'||lifecycle==='recovered'
  const actions=[...(r?.actions??[])]
  for(const id of s.appliedActions)if(!actions.some(a=>a.id===id))actions.push({
    id,original:'Unavailable',requested:r?.plan??'Unavailable',name:'Power plan',permission:'Unavailable',
    attemptedAt:0,result:r?.plan?'verified':'unavailable',restoration:s.restoreStatus})
  return {id:'game/'+s.id,source:'Gameplay',profile:s.profileId,game:s.gameName,start:s.startedAt,end:interrupted?r?.lastSeen:s.endedAt,
    state:lifecycle,partial:lifecycle!=='completed'||partial(f)||s.restoreStatus==='conflict',restoration:s.restoreStatus,
    actions,context:r?.context??accumulate(undefined,[]),objective:r?.objective?.target,frames:f,measurement:r?.measurement,
    decisions:r?.decisions,events:f?.guard?.events,session:s.id,note:r?.message,provider:r?.provider,plan:r?.plan,targetMessage:r?.objectiveEvaluation?.message}
}
export function labReceipt(run:LabRun):PerformanceReceipt|undefined{
  if(run.status==='running')return
  const c=run.config,hw=c.hardwareFingerprint
  const context=accumulate(undefined,run.samples,c.workloads,run.at)
  context.machine={cpu:c.cpu,memory:c.memory,gpu:hw?.gpus?.map(g=>[g.name,g.driver].filter(Boolean).join(' · ')),
    displays:hw?.displays?.map(d=>d.width+'×'+d.height+' @ '+d.refreshRate+' Hz'),windows:c.windows,conditions:c.conditions,power:c.source}
  const actions:ActionLog[]=run.transaction&&run.plan?[{id:run.transaction,original:c.original,requested:run.plan.guid,name:run.plan.name,
    permission:'Manual Lab approval',attemptedAt:run.attemptedAt??0,verifiedAt:run.verifiedAt,restoredAt:run.restoredAt,
    result:run.applied?'verified':run.applicationResult??'unverified',restoration:run.externalConflict&&run.restoration==='conflict'?'External configuration conflict':run.restoration}]:[]
  return {id:'lab/'+run.id,session:run.sessionId,source:'Lab',profile:c.profileId,game:c.game,start:run.at,end:run.endedAt,
    state:run.status,partial:!['accepted','rejected','review'].includes(run.status)||partial(run.frames)||!run.endedAt||run.restoration==='conflict',
    restoration:run.restoration,actions,context,objective:c.objective??c.target??undefined,frames:run.frames,measurement:run.measurement,
    events:run.guardEvents,comparison:run.status==='accepted'?run.comparison:undefined,note:run.detail,plan:run.plan?.name,targetMessage:run.objectiveEvaluation?.message}
}
export function measurements(r:PerformanceReceipt){
  const f=r.frames,m=f??r.measurement
  return {'Average FPS':f?.average,'Median FPS':f?.p50?1000/f.p50:null,'1% low FPS':f?.low1,'0.1% low FPS':f?.low01,
    'P50 ms':f?.p50,'P95 ms':f?.p95,'P99 ms':f?.p99,'Frame SD ms':f?.deviation,'Within budget %':f?.target?.percent,
    'Budget ms':f?.target?.budget,'Sustained misses':f?.target?.episodes,'Longest miss (s)':f?.target?.longestSeconds,
    'Guard events':f?.guard?.total,'Spikes':f?.guard?.counts?.stutter,'Microstutter clusters':f?.guard?.counts?.microstutter,
    'Sustained drops':f?.guard?.counts?.degradation,'Retained events':r.events?.length,'Stutters/min (>50 ms)':f?.seconds?60*f.stutters/f.seconds:null,
    'Intervals':f?.count,'Measured seconds':f?.seconds,'Coverage %':m?.coveragePercent,'Invalid samples':m?.invalidSamples,'Interruptions':m?.interruptions}
}
export function differences(a:PerformanceReceipt,b:PerformanceReceipt){
  const changed:string[]=[]
  for(const k of ['profile','source','objective','plan'] as const)if(a[k]!==b[k])changed.push(k)
  for(const k of ['cpu','gpu','memory','displays','windows','conditions','power'] as const)
    if(JSON.stringify(a.context.machine?.[k])!==JSON.stringify(b.context.machine?.[k]))changed.push(k)
  if(JSON.stringify(a.context.workloads)!==JSON.stringify(b.context.workloads))changed.push('workloads')
  if(a.frames?.target?.budget!==b.frames?.target?.budget)changed.push('frame budget')
  if(JSON.stringify(a.actions.map(x=>[x.requested,x.result]))!==JSON.stringify(b.actions.map(x=>[x.requested,x.result])))changed.push('actions')
  if(a.partial||b.partial)changed.push('incomplete capture')
  if(!a.context.machine?.cpu||!a.context.machine.gpu?.length||!a.context.machine.conditions)changed.push('missing configuration')
  return changed
}
export function pairedComparison(a:PerformanceReceipt,b:PerformanceReceipt){
  if(a.source!=='Lab'||b.source!=='Lab'||a.profile!==b.profile||a.state!=='accepted'||b.state!=='accepted')return
  return [a.comparison,b.comparison].find(c=>c?.pairs.some(p=>
    ('lab/'+p.baseline===a.id&&'lab/'+p.optimized===b.id)||('lab/'+p.baseline===b.id&&'lab/'+p.optimized===a.id)))
}
export const deltaPercent=(base:number|null,delta:number|null)=>base!=null&&base!==0&&delta!=null?100*delta/base:null
export const confidence=(c:LabRun['comparison'])=>!c?.pairs.length?'Ineligible':c.pairs.length<3||c.margin==null?'Insufficient replication':'Repeated pairs · conservative 95% interval'
export const limitations='Application presents only. Menus, loading and focus changes may affect readings. Hardware correlations are possible factors only. Gameplay cannot establish optimization benefit. Electron and tree readings overlap. Never add them. Private bytes exclude shared pages. Short-lived workers may be missed. APX-specific GPU, VRAM, disk, network and workload attribution unavailable.'

// Export only selected fields. Never include user-entered names, settings, paths, process IDs or raw notes.
export function shareReceipt(r:PerformanceReceipt,format:'json'|'csv'|'txt'){
  const rows:[string,string|number|null][]=[]
  const add=(k:string,v?:string|number|null)=>rows.push([k,v??null])
  const date=(n?:number)=>n?new Date(n).toISOString():null
  const managed=r.context.management
  if(managed){
    add('Resource profile',managed.policy.profile)
    add('Protected services',managed.protected.join(', '))
    add('Deferred work',managed.deferred.join(', '))
    add('Module history',managed.events.map(e=>date(e.at)+' '+e.name+' '+e.state).join(' / '))
  }
  add('Report',r.source);add('Status',r.state);add('Completeness',r.partial?'Partial':'Complete')
  add('Duration or observed span (seconds)',r.end?Math.max(0,r.end-r.start)/1000:null)
  add('Start UTC',date(r.start));add('End or last observation UTC',date(r.end));add('Objective',r.objective)
  add('Restoration',r.restoration);add('Quality',r.measurement?.quality??r.frames?.quality)
  add('Workers observed',r.context.workers.join(', ')||null)
  add('Protected workloads',r.context.workloads.join(', ')||null)
  add('Installed memory bytes',r.context.machine?.memory)
  for(const [k,v] of Object.entries(measurements(r)))add(k,v)
  for(const [k,v] of Object.entries(r.context.totals)){add(k+' mean',v.mean);add(k+' peak',v.peak);add(k+' samples',v.n)}
  r.actions.forEach((a,i)=>{
    const key='Plan '+(i+1)+' '
    const guid=(v:string)=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)?v:null
    add(key+'original GUID',guid(a.original));add(key+'requested GUID',guid(a.requested))
    add(key+'authorization',a.permission);add(key+'attempted',date(a.attemptedAt));add(key+'verified at',date(a.verifiedAt))
    add(key+'result',a.result);add(key+'restoration',a.restoration);add(key+'restored at',date(a.restoredAt))
  })
  r.decisions?.forEach((d,i)=>{
    const k='Decision '+(i+1)+' '
    add(k+'UTC',date(d.at));add(k+'mode',d.mode);add(k+'phase',d.phase)
    add(k+'authorization',d.authorized?'Authorized':'No execution approval recorded')
    add(k+'evidence references',d.runs?.length)
  })
  r.events?.forEach((e,i)=>{
    const k='Event '+(i+1)+' '
    add(k+'time',date(e.at));add(k+'type',e.kind);add(k+'ms',e.ms);add(k+'duration ms',e.duration);add(k+'severity',e.severity)
    add(k+'possible factors',factors(e.sample).join(', ')||null)
  })
  const c=r.comparison
  if(c){
    add('Controlled outcome',c.outcome);add('Pairs',c.pairs.length);add('Confidence',confidence(c));add('Change SD (pp)',c.deviation);add('Margin (pp)',c.margin)
    for(const m of c.metrics){add('Baseline '+m.label,m.base);add('Optimized '+m.label,m.test);add('Change '+m.label,m.difference);add('Relative % '+m.label,deltaPercent(m.base,m.difference))}
  }
  add('Limitations',limitations)
  if(format==='json')return JSON.stringify(Object.fromEntries(rows),null,2)
  const quote=(x:string|number|null)=>'"'+String(x??'').replace(/^([\s]*[=+@-])/u,typeof x==='number'?'$1':"'$1").replaceAll('"','""')+'"'
  return format==='csv'?['Metric,Value',...rows.map(row=>row.map(quote).join(','))].join('\r\n'):
    ['APX Performance Receipt',...rows.map(([k,v])=>k+'  '+(v??'Unavailable'))].join('\n')
}
