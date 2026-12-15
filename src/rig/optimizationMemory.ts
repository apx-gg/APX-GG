import { evidence, type Pair } from './evidence.ts'
import type { LabConfig, LabRun } from './lab.ts'
import { validTarget, type Target } from './targets.ts'

export type MemoryClassification='untested'|'collecting evidence'|'beneficial'|'no clear difference'|'performance regression'|'insufficient evidence'|'unsupported'|'requires revalidation'
export type MemoryConfidence='high'|'moderate'|'low'|'insufficient'
export type OptimizationMemoryRecord={
  id:string;profileId:string;game:string;objective:Target|'unknown';action:{id:string;name:string};fingerprintVersion:1
  fingerprint:Record<string,unknown>;originalConfiguration:{powerPlan:string;powerSource:string};modifiedConfiguration:{powerPlan:string;powerSource:string}
  baselineRunIds:string[];optimizedRunIds:string[];measurementCoverage:{baseline:number|null;optimized:number|null}
  measurementQuality:{baseline:string[];optimized:string[]};comparisonEligible:boolean;eligibilityReasons:string[]
  observed:{averageFpsChange:number|null;onePercentLowChange:number|null;p99Change:number|null;frameDeviationChange:number|null;targetAchievementChange:number|null;fpsPerWattChange:number|null}
  runToRunVariability:number|null;confidence:MemoryConfidence;classification:MemoryClassification;priorClassification?:MemoryClassification
  restorationOutcome:'verified'|'mixed'|'not-applicable'|'unverified';createdAt:number;lastValidatedAt:number|null
}
export type OptimizationMemorySnapshot={schemaVersion:1;records:OptimizationMemoryRecord[];updatedAt:number}

const recordKey=(profileId:string,fingerprint:Record<string,unknown>,objective:Target|'unknown',actionId:string)=>stableHash(JSON.stringify([profileId,fingerprint,objective,actionId]))
function stableHash(value:string){let h=14695981039346656037n;for(let i=0;i<value.length;i++){h^=BigInt(value.charCodeAt(i));h=BigInt.asUintN(64,h*1099511628211n)}return h.toString(16).padStart(16,'0')}
const pct=(base:number|undefined|null,test:number|undefined|null)=>base!=null&&test!=null&&Number.isFinite(base)&&base!==0&&Number.isFinite(test)?100*(test/base-1):null
const average=(values:(number|null|undefined)[])=>{const valid=values.filter((v):v is number=>typeof v==='number'&&Number.isFinite(v));return valid.length?valid.reduce((a,b)=>a+b,0)/valid.length:null}
function targetOf(config:LabConfig):Target|'unknown'{if(config.objective)return config.objective;if(validTarget(config.target))return config.target;if(typeof config.target==='number'&&validTarget(config.target))return config.target;return 'unknown'}

export function performanceFingerprint(config:LabConfig):Record<string,unknown>{
  const hardware=config.hardwareFingerprint
  let drivers:unknown='unknown',displays:unknown='unknown',settings:unknown='unknown'
  try{drivers=JSON.parse(config.drivers)}catch{}
  try{displays=JSON.parse(config.displays)}catch{}
  try{settings=JSON.parse(config.settings)}catch{}
  return {
    ...(config.driverEpoch?{driverEpoch:config.driverEpoch}:{}),
    cpu:{model:config.cpu||'unknown',manufacturer:hardware?.cpuManufacturer??'unknown',physicalCores:hardware?.physicalCores??null,logicalCores:hardware?.logicalCores??null},
    gpus:hardware?.gpus?.length?hardware.gpus:drivers,
    ram:{capacityBytes:config.memory||null,modules:hardware?.memoryModules??'unknown'},
    windows:{version:hardware?.windowsVersion??config.windows??'unknown',build:hardware?.windowsBuild??'unknown'},
    power:{...(config.processorTrials?{trials:config.processorTrials}:{}),planGuid:config.original||'unknown',source:config.source||'unknown',relevantSettings:settings},
    displays:hardware?.displays?.length?hardware.displays:displays,
    game:{id:config.profileId||'unknown',name:config.game||'unknown',version:config.build??config.conditions?.version??'unknown'},
    graphics:config.conditions?.graphics||'unknown',frameCap:config.conditions?.cap||'unknown',scenario:config.conditions?.scenario||'unknown',
  }
}

function quality(run:LabRun):string{
  const m=run.measurement
  if(m)return m.quality
  const f=run.frames
  if(!f)return 'unavailable'
  if(f.count<1000)return 'insufficient'
  return f.seconds/run.config.duration>=.98?'legacy-derived coverage':'legacy-coverage unknown'
}
function coverage(run:LabRun){const m=run.measurement;if(m)return m.coveragePercent;const f=run.frames;return f&&run.config.duration>0?Math.min(100,100*f.seconds/run.config.duration):null}
function eligible(runs:LabRun[]){return runs.filter(r=>r.status==='accepted'&&r.frames&&r.frames.count>=1000&&coverage(r)!=null&&coverage(r)!>=98&&r.restoration!=='conflict')}
function ratioImprovement(pair:Pair,target:Target|'unknown'):{benefit:boolean;regression:boolean;fpsPerWatt:number|null}{
  const a=pair.base.frames!,b=pair.test.frames!
  const wattA=pair.base.samples.map(s=>s.gpuPowerWatts).filter((v):v is number=>typeof v==='number'&&v>0)
  const wattB=pair.test.samples.map(s=>s.gpuPowerWatts).filter((v):v is number=>typeof v==='number'&&v>0)
  const wa=average(wattA),wb=average(wattB)
  const fpsPerWatt=wa&&wb?pct(a.average/wa,b.average/wb):null
  if(target==='efficiency')return {benefit:fpsPerWatt!=null&&fpsPerWatt>=3,regression:fpsPerWatt!=null&&fpsPerWatt<=-3,fpsPerWatt}
  if(target==='consistency'){
    const deviation=pct(a.deviation,b.deviation),p99=pair.p99,low=pair.low
    const benefit=(deviation!=null&&deviation<=-3||p99<=-3||low>=3)&&low>=-2&&p99<=2
    const regression=(deviation!=null&&deviation>=5||p99>=5||low<=-5)
    return {benefit,regression,fpsPerWatt}
  }
  if(target==='balanced'){
    const base=pair.base.objectiveEvaluation?.status,test=pair.test.objectiveEvaluation?.status
    const qualitySame=pair.base.config.conditions.graphics===pair.test.config.conditions.graphics
    const benefit=qualitySame&&test==='meeting'&&base!=='meeting'&&pair.gain>=0&&pair.low>=-2&&pair.p99<=2
    const regression=!qualitySame||base==='meeting'&&test!=='meeting'||pair.low<=-5||pair.p99>=5
    return {benefit,regression,fpsPerWatt}
  }
  const baseTarget=pair.base.frames!.target?.percent,testTarget=pair.test.frames!.target?.percent
  const targetSafe=baseTarget==null||testTarget!=null&&testTarget>=baseTarget-1
  const deviation=pct(a.deviation,b.deviation)
  return {benefit:pair.gain>=3&&pair.low>=-2&&pair.p99<=2&&(deviation==null||deviation<=2)&&targetSafe,
    regression:pair.gain<=-3||pair.low<=-5||pair.p99>=5||deviation!=null&&deviation>=5||baseTarget!=null&&testTarget!=null&&testTarget<baseTarget-5,fpsPerWatt}
}

export function classifyMemoryEvidence(runs:LabRun[],config:LabConfig,actionId:string, supported=true, now=Date.now()):{
  classification:MemoryClassification;pairs:Pair[];reasons:string[];confidence:MemoryConfidence;variability:number|null;metrics:OptimizationMemoryRecord['observed']
}{
  const all=runs.filter(r=>r.config.profileId===config.profileId)
  const actionRuns=all.filter(r=>r.plan?.guid===actionId&&r.status==='accepted')
  // Let the shared Lab matcher see the full accepted history so stale evidence
  // can be labelled for revalidation. Only eligible pairs may influence scores.
  const scored=evidence(all,config,actionId,supported,now)
  const pairs=scored.pairs.filter(p=>eligible([p.base,p.test]).length===2)
  const reasons=new Set(scored.reasons)
  if(!supported)return {classification:'unsupported',pairs,reasons:[...reasons],confidence:'insufficient',variability:null,metrics:{averageFpsChange:null,onePercentLowChange:null,p99Change:null,frameDeviationChange:null,targetAchievementChange:null,fpsPerWattChange:null}}
  if(!actionRuns.length)return {classification:'untested',pairs,reasons:[...reasons],confidence:'insufficient',variability:null,metrics:{averageFpsChange:null,onePercentLowChange:null,p99Change:null,frameDeviationChange:null,targetAchievementChange:null,fpsPerWattChange:null}}
  if(scored.status==='requires revalidation')return {classification:'requires revalidation',pairs,reasons:[...reasons],confidence:'insufficient',variability:null,metrics:{averageFpsChange:null,onePercentLowChange:null,p99Change:null,frameDeviationChange:null,targetAchievementChange:null,fpsPerWattChange:null}}
  if(!pairs.length){reasons.add('No eligible comparable baseline/action pairs with sufficient coverage and verified restoration.');return {classification:'insufficient evidence',pairs,reasons:[...reasons],confidence:'insufficient',variability:null,metrics:{averageFpsChange:null,onePercentLowChange:null,p99Change:null,frameDeviationChange:null,targetAchievementChange:null,fpsPerWattChange:null}}}
  const target=targetOf(config)
  const outcomes=pairs.map(pair=>ratioImprovement(pair,target))
  const beneficial=outcomes.filter(o=>o.benefit).length,regressions=outcomes.filter(o=>o.regression).length
  const classification:MemoryClassification=pairs.length<3?'collecting evidence':beneficial>=Math.ceil(pairs.length*2/3)?'beneficial':regressions>=Math.ceil(pairs.length*2/3)?'performance regression':'no clear difference'
  if(target==='efficiency'&&outcomes.some(o=>o.fpsPerWatt==null)){reasons.add('GPU power telemetry is unavailable for one or more runs.');return {classification:pairs.length<3?'collecting evidence':'insufficient evidence',pairs,reasons:[...reasons],confidence:'insufficient',variability:null,metrics:{averageFpsChange:average(pairs.map(p=>p.gain)),onePercentLowChange:average(pairs.map(p=>p.low)),p99Change:average(pairs.map(p=>p.p99)),frameDeviationChange:null,targetAchievementChange:null,fpsPerWattChange:null}}}
  if(classification==='collecting evidence')reasons.add('At least three independent comparable pairs are required for a conclusion.')
  const gains=pairs.map(p=>p.gain),mean=average(gains)!,variability=pairs.length>=2?Math.sqrt(gains.reduce((sum,v)=>sum+(v-mean)**2,0)/(gains.length-1)):null
  const objectiveResults=pairs.flatMap(p=>[p.base.frames?.target?.percent,p.test.frames?.target?.percent]).filter((v):v is number=>v!=null)
  const metrics={averageFpsChange:average(pairs.map(p=>p.gain)),onePercentLowChange:average(pairs.map(p=>p.low)),p99Change:average(pairs.map(p=>p.p99)),
    frameDeviationChange:average(pairs.map(p=>pct(p.base.frames?.deviation,p.test.frames?.deviation))),targetAchievementChange:objectiveResults.length?average(pairs.map(p=>p.test.frames?.target?.percent!=null&&p.base.frames?.target?.percent!=null?p.test.frames.target.percent-p.base.frames.target.percent:null)):null,
    fpsPerWattChange:average(outcomes.map(o=>o.fpsPerWatt))}
  const confidence:MemoryConfidence=pairs.length>=5&&variability!=null&&variability<Math.abs(mean)?'high':pairs.length>=3?'moderate':pairs.length?'low':'insufficient'
  return {classification,pairs,reasons:[...reasons],confidence,variability,metrics}
}

export function createOptimizationMemoryRecord(runs:LabRun[],anchor:LabRun,now=Date.now(),supported=true):OptimizationMemoryRecord|null{
  if(!anchor.plan||anchor.status!=='accepted'||!anchor.applied||anchor.restoration!=='verified')return null
  const fingerprint=performanceFingerprint(anchor.config),objective=targetOf(anchor.config)
  const result=classifyMemoryEvidence(runs,anchor.config,anchor.plan.guid,supported,now)
  const pairs=result.pairs
  const bases=pairs.map(p=>p.base),tests=pairs.map(p=>p.test)
  const averageCoverage=(list:LabRun[])=>average(list.map(coverage))
  const restorationOutcome:OptimizationMemoryRecord['restorationOutcome']=tests.length&&tests.every(r=>r.restoration==='verified')?'verified':tests.length&&tests.some(r=>r.restoration==='verified')?'mixed':tests.length?'unverified':'not-applicable'
  const eligible=pairs.length>0&&result.classification!=='requires revalidation'&&result.classification!=='unsupported'
  return {id:`memory-${recordKey(anchor.config.profileId,fingerprint,objective,anchor.plan.guid)}`,profileId:anchor.config.profileId,game:anchor.config.game||'Unknown game',objective,action:{id:anchor.plan.guid,name:anchor.plan.name},
    fingerprintVersion:1,fingerprint,originalConfiguration:{powerPlan:bases.at(-1)?.config.original??anchor.config.original,powerSource:bases.at(-1)?.config.source??anchor.config.source},
    modifiedConfiguration:{powerPlan:anchor.plan.guid,powerSource:anchor.config.source},baselineRunIds:bases.map(r=>r.id),optimizedRunIds:tests.map(r=>r.id),
    measurementCoverage:{baseline:averageCoverage(bases),optimized:averageCoverage(tests)},measurementQuality:{baseline:bases.map(quality),optimized:tests.map(quality)},
    comparisonEligible:eligible,eligibilityReasons:result.reasons,observed:result.metrics,runToRunVariability:result.variability,confidence:result.confidence,
    classification:result.classification,restorationOutcome,createdAt:now,lastValidatedAt:pairs.length?now:null}
}

export function emptyOptimizationMemory():OptimizationMemorySnapshot{return {schemaVersion:1,records:[],updatedAt:Date.now()}}
export function normalizeOptimizationMemory(input:unknown):OptimizationMemorySnapshot{
  if(!input||typeof input!=='object'||Array.isArray(input))return emptyOptimizationMemory()
  const raw=input as Record<string,unknown>
  const records=Array.isArray(raw.records)?raw.records:[]
  const classifications=new Set<MemoryClassification>(['untested','collecting evidence','beneficial','no clear difference','performance regression','insufficient evidence','unsupported','requires revalidation'])
  const confidences=new Set<MemoryConfidence>(['high','moderate','low','insufficient'])
  const valid=records.filter((value):value is OptimizationMemoryRecord=>{
    if(!value||typeof value!=='object'||Array.isArray(value))return false
    const record=value as Partial<OptimizationMemoryRecord>
    return typeof record.id==='string'&&/^memory-[a-f0-9]{16}$/.test(record.id)&&typeof record.profileId==='string'&&record.profileId.length<=120&&
      typeof record.game==='string'&&record.game.length<=200&&typeof record.action?.id==='string'&&record.action.id.length<=120&&typeof record.action.name==='string'&&
      record.fingerprintVersion===1&&!!record.fingerprint&&typeof record.fingerprint==='object'&&Array.isArray(record.baselineRunIds)&&record.baselineRunIds.every(v=>typeof v==='string')&&
      Array.isArray(record.optimizedRunIds)&&record.optimizedRunIds.every(v=>typeof v==='string')&&!!record.measurementCoverage&&!!record.measurementQuality&&
      [record.measurementCoverage?.baseline,record.measurementCoverage?.optimized].every(v=>v===null||typeof v==='number'&&Number.isFinite(v))&&
      Array.isArray(record.measurementQuality?.baseline)&&record.measurementQuality.baseline.every(v=>typeof v==='string')&&Array.isArray(record.measurementQuality?.optimized)&&record.measurementQuality.optimized.every(v=>typeof v==='string')&&
      typeof record.comparisonEligible==='boolean'&&Array.isArray(record.eligibilityReasons)&&record.eligibilityReasons.every(v=>typeof v==='string')&&
      !!record.observed&&Object.values(record.observed).every(v=>v===null||typeof v==='number'&&Number.isFinite(v))&&
      (record.runToRunVariability===null||typeof record.runToRunVariability==='number'&&Number.isFinite(record.runToRunVariability))&&
      confidences.has(record.confidence as MemoryConfidence)&&classifications.has(record.classification as MemoryClassification)&&
      ['verified','mixed','not-applicable','unverified'].includes(String(record.restorationOutcome))&&
      typeof record.createdAt==='number'&&Number.isFinite(record.createdAt)&&(record.lastValidatedAt===null||typeof record.lastValidatedAt==='number'&&Number.isFinite(record.lastValidatedAt))
  })
  const deduped=new Map<string,OptimizationMemoryRecord>()
  for(const record of valid)deduped.set(record.id,record)
  // v0 was the initial unreleased shape; its validated records are upgraded in place.
  const schemaVersion=1
  return {schemaVersion,records:[...deduped.values()].slice(-1000),updatedAt:typeof raw.updatedAt==='number'&&Number.isFinite(raw.updatedAt)?raw.updatedAt:Date.now()}
}
export function upsertOptimizationMemory(snapshot:OptimizationMemorySnapshot,record:OptimizationMemoryRecord):OptimizationMemorySnapshot{
  const records=snapshot.records.map(old=>{
    if(old.id===record.id)return record
    if(old.profileId===record.profileId&&old.action.id===record.action.id&&(old.objective!==record.objective||JSON.stringify(old.fingerprint)!==JSON.stringify(record.fingerprint))&&old.classification!=='requires revalidation')
      return {...old,priorClassification:old.classification,classification:'requires revalidation' as const,comparisonEligible:false,eligibilityReasons:[...new Set([...old.eligibilityReasons,'Relevant hardware, game, display, graphics or performance objective changed.'])]}
    return old
  })
  if(!records.some(r=>r.id===record.id))records.push(record)
  return {schemaVersion:1,records:records.slice(-1000),updatedAt:Date.now()}
}
export function deleteOptimizationMemoryRecord(snapshot:OptimizationMemorySnapshot,id:string){return {...snapshot,records:snapshot.records.filter(r=>r.id!==id),updatedAt:Date.now()}}
export function invalidateOptimizationMemoryEnvironment(snapshot:OptimizationMemorySnapshot,current:{powerPlanGuid?:string|null;powerSource?:string|null;windowsSettings?:unknown;windowsSettingsByProfile?:Record<string,unknown>},now=Date.now()):OptimizationMemorySnapshot{
  let changed=false
  const records=snapshot.records.map(record=>{
    const power=record.fingerprint.power as Record<string,unknown>|undefined
    const mismatch=(old:unknown,value:unknown)=>old!=null&&value!=null&&JSON.stringify(old)!==JSON.stringify(value)
    const liveSettings=current.windowsSettingsByProfile?.[record.profileId]??current.windowsSettings
    const stale=mismatch(power?.planGuid,current.powerPlanGuid)||mismatch(power?.source,current.powerSource)||mismatch(power?.relevantSettings,liveSettings)
    if(!stale||record.classification==='requires revalidation')return record
    changed=true
    return {...record,priorClassification:record.classification,classification:'requires revalidation' as const,comparisonEligible:false,eligibilityReasons:[...new Set([...record.eligibilityReasons,'Detected Windows power or gaming configuration changed since this evidence was recorded.'])]}
  })
  return changed?{...snapshot,records,updatedAt:now}:snapshot
}
export function invalidateOptimizationMemoryExecutables(snapshot:OptimizationMemorySnapshot,current:Record<string,string|null>,now=Date.now()):OptimizationMemorySnapshot{
  let changed=false
  const records=snapshot.records.map(record=>{
    if(!(record.profileId in current)||record.classification==='requires revalidation')return record
    const game=record.fingerprint.game as Record<string,unknown>|undefined,old=typeof game?.version==='string'?game.version:null
    if(!old)return record
    const currentSignature=current[record.profileId]
    const separator=old.lastIndexOf('|'),previousSize=separator>0?old.slice(old.lastIndexOf('|',separator-1)+1,separator):'',previousTime=separator>0?old.slice(separator+1):''
    const previousSignature=/^\d+$/.test(previousSize)&&/^\d+$/.test(previousTime)?`${previousSize}|${previousTime}`:null
    if(currentSignature!==null&&previousSignature===currentSignature)return record
    changed=true
    return {...record,priorClassification:record.classification,classification:'requires revalidation' as const,comparisonEligible:false,eligibilityReasons:[...new Set([...record.eligibilityReasons,currentSignature===null?'The registered game executable is no longer available.':'The registered game executable file changed since this evidence was recorded.'])]}
  })
  return changed?{...snapshot,records,updatedAt:now}:snapshot
}
export function clearOptimizationMemory(){return emptyOptimizationMemory()}
export function sanitizeOptimizationMemoryForExport(snapshot:OptimizationMemorySnapshot){
  return snapshot.records.map(({profileId,baselineRunIds,optimizedRunIds,fingerprint,...record})=>{
    let displays=fingerprint.displays
    if(typeof displays==='string')try{displays=JSON.parse(displays)}catch{}
    if(Array.isArray(displays))displays=displays.map(value=>{if(!value||typeof value!=='object')return value;const {id:_,...display}=value as Record<string,unknown>;return display})
    let game=fingerprint.game
    if(game&&typeof game==='object'&&!Array.isArray(game)){const {id:_,...publicGame}=game as Record<string,unknown>;game=publicGame}
    return {...record,fingerprint:{...fingerprint,displays,game},baselineRunCount:baselineRunIds.length,optimizedRunCount:optimizedRunIds.length}
  })
}
