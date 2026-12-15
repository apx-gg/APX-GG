import type { RigGameProfile } from './gameProfiles.ts'
import type { RigResourceSample } from './telemetry.ts'
import type { SystemAuditPowerPlan } from './systemAudit.ts'
import type { FrameSeries } from './boostMetrics.ts'
import { validTarget, type Target } from './targets.ts'

export type Conditions = { version: string; graphics: string; cap: string; scenario: string }
export type LabRequest = { profileId: string; duration: number; warmup: number; plan: string | null; target?:Target; displayId?:string|null }
export type LabCommand = LabRequest | 'cancel' | 'retry' | { review: string; accept: boolean }
export type LabConfig = {
  driverEpoch?:number
  processorTrials?:import('./center.ts').Trial[]
  profileId:string; game:string; executables:string[]; goal:string; conditions:Conditions
  build?:string|null;workloads?:string[]
  policies?:{guid:string;name:string;cpu:{min:number;max:number}|null;digest:string}[]
  cpu:string; memory:number; windows:string; drivers:string; displays:string; settings:string
  source:string; original:string; duration:number; warmup:number; target?:number|string|null
  objective?:Target; targetDisplayId?:string|null; targetRefreshRate?:number|null; targetCriteria?:string[]
  hardwareFingerprint?:{cpuManufacturer?:string|null;physicalCores?:number|null;logicalCores?:number|null;gpus?:{name:string;driver:string|null;dedicatedVramBytes:number|null}[];
    memoryModules?:{capacityBytes:number|null;type:string|null;configuredSpeedMHz:number|null}[];windowsVersion?:string|null;windowsBuild?:string|null;
    displays?:{id:string;label:string;width:number;height:number;refreshRate:number}[]}
}
export type LabSample = RigResourceSample & {appCpu?:number|null; appMemory?:number|null}
export type LabRun = {
  guardEvents?:import('./frameGuard.ts').GuardReport['events']
  externalConflict?:boolean;sessionId?:string;applicationResult?:string
  endedAt?:number;attemptedAt?:number;verifiedAt?:number;restoredAt?:number
  id:string; at:number; config:LabConfig; plan:SystemAuditPowerPlan|null; pid:number
  comparison?:import('./labComparison.ts').LabComparison
  transaction?:string; applied?:boolean; restoration:'none'|'pending'|'verified'|'conflict'
  status:'running'|'cancelled'|'interrupted'|'failed'|'review'|'accepted'|'rejected'
  detail?:string; frames?:NonNullable<ReturnType<FrameSeries['summary']>>; measurement?:import('./boostMetrics.ts').FrameMeasurementQuality; objectiveEvaluation?:import('./targets.ts').ObjectiveEvaluation; samples:LabSample[]
}
export type LabProgress={profileId:string;game:string;duration:number;warmup:number;frames:number;seconds:number;samples:number}
export type LabState = { progress?:LabProgress; runs:LabRun[]; phase:string; remaining:number; busy:boolean }
export function checkRequest(r:LabRequest, p:RigGameProfile) {
  if (!p.conditions || !p.collectFrames || p.id!==r.profileId || !Number.isInteger(r.duration) || r.duration<30 || r.duration>300 ||
      !Number.isInteger(r.warmup) || r.warmup<5 || r.warmup>120 || (r.target!==undefined&&!validTarget(r.target))
      || (r.displayId!==undefined&&r.displayId!==null&&(typeof r.displayId!=='string'||r.displayId.length>200))
      || (r.plan!==null && (!r.plan || typeof r.plan!=='string' || p.allowPlan===false)))
    throw Error('Save game conditions, allow frame capture and choose valid durations and permissions.')
}
export function mismatches(a:LabConfig,b:LabConfig) {
  return (Object.keys({...a,...b}) as (keyof LabConfig)[]).filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]))
}
export function comparable(a:LabRun,b:LabRun) {
  const reasons:string[]=mismatches(a.config,b.config)
  if (a.plan || !b.plan || !b.applied || b.restoration!=='verified') reasons.push('unverified transition')
  for (const r of [a,b]) {
    if (r.status!=='accepted' || !r.frames || r.frames.count<1000) reasons.push('incomplete or unreviewed capture')
  }
  const temperature=(r:LabRun)=>{
    const values=r.samples.flatMap(s=>s.gpuTemperatureC==null?[]:[s.gpuTemperatureC])
    return values.length?values.reduce((x,y)=>x+y)/values.length:null
  }
  const left=temperature(a),right=temperature(b)
  if(left!=null && right!=null && Math.abs(left-right)>5)reasons.push('temperature drift')
  if(a.samples.concat(b.samples).some(s=>s.thermalThrottle))reasons.push('thermal throttling')
  return [...new Set(reasons)]
}
export function conditions(input:unknown):Conditions|undefined {
  if (!input || typeof input!=='object') return
  const c=input as Record<string,unknown>
  const keys=['version','graphics','cap','scenario']
  if (keys.some(k=>typeof c[k]!=='string' || !c[k].trim() || c[k].length>200)) return
  return Object.fromEntries(keys.map(k=>[k,(c[k] as string).trim()])) as Conditions
}
