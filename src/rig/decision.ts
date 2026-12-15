import {rankActions} from './adaptive.ts'
import {performanceFingerprint,type OptimizationMemoryRecord} from './optimizationMemory.ts'
import {compareLab} from './labComparison.ts'
import {canTest} from './planPolicy.ts'
import type {BoostReport} from './boostMetrics.ts'
import type {RigResourceSample} from './telemetry.ts'

export const modes=['Observe','Recommend','Adaptive'] as const
export type Mode=typeof modes[number]
export type EngineCommand={mode:Mode}|{disabled:boolean}|{revoke:string}
export type Phase='Waiting for game'|'Collecting evidence'|'Evaluating objectives'|'Evaluating eligible actions'|
 'Recommendation available'|'Awaiting authorization'|'Applying authorized action'|'Verifying configuration'|
 'Monitoring outcome'|'Maintaining configuration'|'Restoring configuration'|'Recovery required'
export type Decision={at:number;mode:Mode;phase:Phase;reason:string;authorized:boolean;action?:string;memory?:string;
  runs?:string[];checks?:string[];rejected?:string[];measuredAt?:number;guardAt?:number}
export type EngineSnapshot={mode:Mode;disabled:boolean;cooldown:number;grants:{profile:string;expires:number;plan:string}[]}
export type ActionDefinition={automatic:boolean;inspect:string;apply:string;restart:string;conflicts:string;id:string;version:number;platform:string;hardware:string;transition:string;telemetry:string;restrictions:string;
 purpose:string;authorization:string;verify:string;restore:string;recovery:string}
export const planAction:ActionDefinition={
 automatic:true,inspect:'Read active GUID and installed policy fingerprints',apply:'Activate the verified installed GUID',restart:'None',conflicts:'Any other plan owner or Center operation',
 id:'windows:power-plan',version:1,platform:'win32',hardware:'Known CPU, RAM, graphics driver, display and power source',
 transition:'Installed inactive High or Ultimate Performance on AC, Balanced on battery, with readable policies',
 telemetry:'Fresh CPU, GPU, RAM and PresentMon measurements. GPU watts for efficiency.',
 restrictions:'Single game, no protected workloads or competing transaction, no known throttling or pressure conflicts',
 purpose:'Test or repeat a measured Windows plan change for this game and objective.',
 authorization:'Explicit approval or unexpired authorization for this exact transition in Adaptive mode',
 verify:'Read the active plan GUID after applying.',
 restore:'Restore the original GUID only while APX owns the change and verify it.',
 recovery:'Reconcile the journal on restart. Preserve external changes and flag conflicts.'
}
export const registry:ReadonlyMap<string,ActionDefinition>=new Map([planAction,...['min','max','boost','epp'].map(setting=>({...planAction,id:'windows:processor-'+setting,
 transition:'Original to one verified '+setting+' change on matching AC or battery source',verify:'Recheck both policy hashes and active GUID'})),
 ...[
 ['prepare-policy','Readable Intel or AMD x64 indices','Duplicate and edit one index or remove owned inactive copy','Compare both hashes and active GUID','Remove verified inactive copy manually'],
 ['display-refresh','Single idle display with matching modes','Temporary desktop refresh preview','Check display signature and Hz','15 second rollback unless kept. Review Windows display settings on conflict'],
 ['graceful-close','Approved media client, no exception','Request main window closure once','Check instance identity and exit','No rollback. Reopen manually'],
 ['user-startup','Current user startup entry','Toggle startup registration','Read registration back','Restore journaled registration']
 ].map(([key,hardware,apply,verify,restore])=>({...planAction,id:'windows:'+key,automatic:false,hardware,apply,verify,restore,
 recovery:restore,inspect:({
   'prepare-policy':'Enumerate readable AC and DC indices, hash source and verify capacity',
   'display-refresh':'Check active topology, resolution, signature, rollback mode and CDS_TEST',
   'graceful-close':'Check game exclusions, approved executable path, PID, creation time and main window',
   'user-startup':'Read current user Run entry and backup state'
 } as Record<string,string>)[key]!,transition:apply,purpose:apply,authorization:'Explicit manual confirmation only',telemetry:'On demand',
 restrictions:'Manual only. Center changes require idle system and no protected workloads',conflicts:'Concurrent changes to this resource',restart:key==='user-startup'?'Next sign-in':'None'}))
 ].map(a=>[a.id,a]))
export const grantLifetime=30*86400000
export type Grant={signature:string;expires:number;plan:string}
export function validGrant(g:Grant|undefined,now=Date.now()):g is Grant{
  return !!g&&typeof g.signature==='string'&&typeof g.plan==='string'&&Number.isFinite(g.expires)&&g.expires>now&&g.expires<=now+grantLifetime
}
export function permitted(mode:Mode,disabled:boolean,manual:boolean,signature:string,grant:Grant|undefined,now:number){
  return !disabled&&mode!=='Observe'&&(manual||(mode==='Adaptive'&&validGrant(grant,now)&&grant.signature===signature))
}
export function canEnter(previous:Phase,next:Pick<Decision,'phase'|'mode'|'authorized'>){
  switch(next.phase){
    case 'Applying authorized action':return next.authorized&&next.mode!=='Observe'&&previous==='Recommendation available'
    case 'Verifying configuration':return previous==='Applying authorized action'
    case 'Evaluating eligible actions':return previous==='Evaluating objectives'
    case 'Recommendation available':return previous==='Evaluating eligible actions'
    case 'Awaiting authorization':return previous==='Recommendation available'
    default:return true
  }
}
export function appendDecision(history:Decision[]=[],next:Decision){
  const last=history.at(-1)
  if(!canEnter(last?.phase??'Waiting for game',next))return history
  if(last&&last.phase===next.phase&&last.mode===next.mode&&last.reason===next.reason&&last.authorized===next.authorized&&last.action===next.action)return history
  return [...history,next].slice(-48)
}
export function liveBlock(report:BoostReport|undefined,samples:RigResourceSample[],now:number){
  const f=report?.frames,last=samples.at(-1)
  if(!last||last.at>now||now-last.at>4000||![last.cpuPercent,last.gpuPercent,last.memoryUsedBytes,last.memoryTotalBytes].every(Number.isFinite)||
    !last.memoryTotalBytes||last.gpuAt!=null&&(last.gpuAt>now||now-last.gpuAt>5000))return 'Fresh CPU, GPU and memory telemetry is required.'
  if(last.thermalThrottle||last.powerThrottle||report?.observations?.confirmed.length||report?.observations?.suspected.some(v=>v!=='CPU'))
    return 'Competing hardware pressure or a reported limit prevents a change.'
  if(!f||!f.current||!Number.isFinite(f.current)||!(f.coveragePercent>=90)||!(f.rolling?.seconds>=15)||!['high','usable'].includes(f.quality)||
    !report?.lastSeen||now-report.lastSeen>4000)return 'Current measurement coverage is insufficient. Collect at least 15 seconds of recent presentations.'
  if(f.guard?.degraded)return 'Frame Guard observed a sustained drop. Review the timeline before testing.'
  const t=report.objective?.target
  if(t==null||((typeof t==='number'||t==='refresh')&&!Number.isFinite(f.rolling.target?.percent)))return 'The selected objective has no measurable budget.'
  if(t==='efficiency'&&!(last.gpuPowerWatts!=null&&last.gpuPowerWatts>0))return 'GPU power telemetry is unavailable.'
  if((f.rolling.target?.percent??0)>=90||report.objectiveEvaluation?.status==='meeting')return 'Your current configuration is meeting the objective.'
  return null
}

type Input=Parameters<typeof rankActions>[0]&{memory:OptimizationMemoryRecord[];platform:string}
export function evaluateActions(input:Input){
  const {config,profile,plans,runs,memory,platform,now=Date.now()}=input
  const rejected:string[]=[],checks:string[]=[],refs=new Set<string>()
  const decline=(reason:string)=>({reason,rejected,checks,runs:[...refs].slice(0,16),candidate:undefined})
  if(platform!==planAction.platform||!registry.has(planAction.id))return decline('No supported action on this operating system.')
  if(!config.cpu||!config.memory||!config.build||!config.objective||!config.policies?.some(p=>p.guid===config.original)||
    !config.hardwareFingerprint?.gpus?.some(g=>g.driver)||!config.hardwareFingerprint.displays?.length)
    return decline('Hardware, driver, game build or policy identity is incomplete.')
  if(config.workloads?.length)return decline('Protected APX workloads are active.')
  if(profile.allowPlan===false||!profile.conditions)return decline('Plan proposals require an enabled profile with recorded conditions.')
  checks.push('Windows and installed policies','Game build and hardware identity','Protected workloads clear')
  const fingerprint=JSON.stringify(performanceFingerprint(config))
  const ranked=rankActions(input)
  const choices:{choice:typeof ranked[number];m:OptimizationMemoryRecord;ids:string[]}[]=[]
  for(const plan of plans){
    if(plan.guid===config.original)continue
    const reject=(reason:string)=>rejected.push(plan.name+' · '+reason)
    if(plan.trial&&(!config.processorTrials?.some(t=>JSON.stringify(t)===JSON.stringify(plan.trial))||plan.trial.original!==config.original||plan.trial.guid!==plan.guid||!registry.get('windows:processor-'+plan.trial.setting)?.automatic)||!canTest(config.source,plan.name,plan.trial)||!config.policies.some(p=>p.guid===plan.guid)){
      reject('Unsupported transition or missing policy.');continue
    }
    const records=memory.filter(m=>m.profileId===profile.id&&m.action.id===plan.guid&&m.objective===config.objective)
    const matching=records.filter(m=>JSON.stringify(m.fingerprint)===fingerprint)
    const m=matching.find(m=>m.classification==='beneficial')
    for(const record of records)for(const id of record.optimizedRunIds)refs.add(id)
    if(matching.some(v=>v.classification==='performance regression')){reject('Previous matching trials showed a regression.');continue}
    if(!m){
      reject(records.some(v=>v.classification==='requires revalidation')?'Evidence requires revalidation.':
        records.length&&!matching.length?'Hardware, driver or game configuration differs.':'No verified beneficial Optimization Memory record.')
      continue
    }
    if(!m.comparisonEligible||m.originalConfiguration.powerPlan!==config.original||m.modifiedConfiguration.powerPlan!==plan.guid||
      !(m.measurementCoverage.baseline!=null&&m.measurementCoverage.baseline>=98&&m.measurementCoverage.optimized!=null&&m.measurementCoverage.optimized>=98)||
      m.action.name!==plan.name||m.restorationOutcome!=='verified'||!['high','moderate'].includes(m.confidence)||
      !m.lastValidatedAt||now<m.lastValidatedAt||now-m.lastValidatedAt>grantLifetime){
      reject('Stale, incompatible or insufficiently verified evidence.');continue
    }
    const choice=ranked.find(v=>v.plan.guid===plan.guid)
    if(!choice){reject('The current goal, hardware pressure or matched trials do not support this action.');continue}
    const ids=choice.pairs.flatMap(p=>[p.base.id,p.test.id])
    const valid=choice.pairs.every(({base,test})=>m.baselineRunIds.includes(base.id)&&m.optimizedRunIds.includes(test.id)&&
      [base,test].every(r=>{
        const q=r.measurement??r.frames
        return q?.quality==='high'&&q.coveragePercent>=98&&q.interruptions===0&&q.invalidSamples===0&&
          r.frames&&r.frames.seconds>=r.config.duration*.98&&r.frames.seconds<=r.config.duration*1.02
      }))
    const lab=compareLab(runs,choice.pairs[0]!.test,now)
    if(!valid||new Set(ids).size!==ids.length||lab?.outcome!=='Measurable improvement'||lab.pairs.length!==choice.pairs.length||
      !lab.pairs.every(p=>ids.includes(p.baseline)&&ids.includes(p.optimized))){
      reject('Matching reviewed pairs lack coverage, confidence or reproducible benefit.');continue
    }
    choices.push({choice,m,ids})
  }
  const objectiveChange=(entry:typeof choices[number])=>{
    if(config.objective==='efficiency')return entry.m.observed.fpsPerWattChange??-Infinity
    if(config.objective==='consistency')return -(entry.m.observed.p99Change??Infinity)
    if(typeof config.target==='number')return entry.m.observed.targetAchievementChange??-Infinity
    return profile.performanceGoal==='competitive'?entry.choice.lowChange:entry.choice.meanChange
  }
  choices.sort((a,b)=>Number(b.m.confidence==='high')-Number(a.m.confidence==='high')||b.ids.length-a.ids.length||objectiveChange(b)-objectiveChange(a)||b.choice.meanChange-a.choice.meanChange||a.choice.plan.guid.localeCompare(b.choice.plan.guid))
  const best=choices[0]
  if(!best)return decline('Maintain the current configuration. '+(rejected.find(v=>/regression|revalidation|differs/.test(v))??'No verified beneficial adjustment is available.'))
  checks.push('Exact Memory fingerprint','High-quality matched Lab pairs','Verified restoration','Conservative 95% interval clears 2%')
  const {choice,m,ids}=best
  for(const other of choices.slice(1))rejected.push(other.choice.plan.name+' · Lower priority by confidence, replication and measured objective changes.')
  return {reason:choice.reason,checks,rejected,runs:ids.slice(0,16),candidate:{plan:choice.plan,original:choice.original,comparison:choice.comparison,
    reason:choice.reason,memory:m.id,scope:JSON.stringify([choice.plan.trial?'windows:processor-'+choice.plan.trial.setting:planAction.id,planAction.version,config,choice.plan.guid,m.id,ids])}}
}
