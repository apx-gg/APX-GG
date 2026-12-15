import type {RigResourceSample} from './telemetry.ts'
export const modes=['Idle baseline','Memory integrity','Recovery monitoring','CPU','GPU','Combined'] as const
export type Mode=typeof modes[number]
export const presets={Quick:[15,3,5,1],Standard:[60,5,10,2],Extended:[180,10,20,3],Custom:[30,5,5,1]} as const
export const outcomes=['Completed without detected errors','Errors detected','Safety termination','User cancelled','Interrupted','Insufficient telemetry','Unsupported','Inconclusive'] as const
export type Result=typeof outcomes[number]
export type Config={mode:Mode;preset:keyof typeof presets;seconds:number;warmup:number;cooldown:number;intensity:number;threads:number;profile:string}
export const initial:Config={mode:'Idle baseline',preset:'Quick',seconds:15,warmup:3,cooldown:5,intensity:1,threads:1,profile:''}
export type Incident={at:number;kind:string;id?:number}
export type Device={key:string;cpu:string;drivers:string[];memory:number;plan:string;source:string;reference?:string;context?:{lab:number;memory:number;guard:number}}
export type Run={origin?:'Physical'|'Simulated';verification?:import('./stabilitySensors.ts').Compatibility;id:string;start:number;end?:number;config:Config;device:Device;result?:Result;points:RigResourceSample[];events:Incident[];limitations:string[];passes:number;coverage:number;elapsed:number;phase:string;logThrough?:number}
export type State={verification?:import('./stabilitySensors.ts').Compatibility;history:Run[];keep:number;live?:Run;busy:boolean;profiles:{id:string;name:string}[];blocked:string[];key?:string}
export type Command={kind:'view'|'stop'}|{kind:'preflight'|'start';config:Config}|{kind:'delete';id:string}|{kind:'keep';value:number}
export const unavailable:Partial<Record<Mode,string>>={
 CPU:'CPU load requires verified package temperature, package power and vendor limits. No approved CPU provider.',
 GPU:'No validated isolated GPU compute or rendering test. Artifact detection unavailable.',
 Combined:'Requires both individual checks and validated cancellation and recovery. Physical execution locked.'
}
export function validate(c:Config){
 if(!c||!modes.includes(c.mode)||!Object.hasOwn(presets,c.preset)||typeof c.profile!=='string'||c.profile.length>80||
  ![c.seconds,c.warmup,c.cooldown,c.intensity,c.threads].every(Number.isInteger)||c.seconds<10||c.seconds>300||c.warmup<2||c.warmup>30||
  c.cooldown<3||c.cooldown>60||c.intensity<1||c.intensity>3||c.threads<1||c.threads>2)throw Error('Invalid stability test definition')
 if(c.preset!=='Custom'&&String(presets[c.preset])!==String([c.seconds,c.warmup,c.cooldown,c.intensity]))throw Error('Preset mismatch')
 return {mode:c.mode,preset:c.preset,seconds:c.seconds,warmup:c.warmup,cooldown:c.cooldown,intensity:c.intensity,threads:c.mode==='CPU'?c.threads:1,profile:c.profile}
}
export const duration=(c:Config)=>c.seconds+c.warmup+c.cooldown
export const mib=(c:Config)=>c.mode==='Memory integrity'?2**(c.intensity-1):0
export function safety(s:RigResourceSample|undefined,c:Config,now:number){
 const fresh=(at?:number)=>at!=null&&at<=now&&now-at<=4000
 if(!s||!fresh(s.at)||!Number.isFinite(s.cpuPercent)||!Number.isFinite(s.memoryUsedBytes)||!s.memoryTotalBytes||!Number.isFinite(s.memoryTotalBytes)||s.cpuPercent!<0||s.cpuPercent!>100||
   s.memoryUsedBytes!<0||s.memoryUsedBytes!>s.memoryTotalBytes)return 'Missing or stale CPU or memory telemetry'
 if(s.memoryTotalBytes-s.memoryUsedBytes!<Math.max(2*2**30,s.memoryTotalBytes*.2)+mib(c)*2**20)return 'Insufficient available RAM reserve'
 if(c.mode==='GPU'||c.mode==='Combined'){
  if(!fresh(s.nvidiaAt)||![s.gpuPowerWatts,s.gpuTemperatureC,s.gpuLimitWatts,s.gpuTemperatureLimitC].every(Number.isFinite))return 'Missing or stale GPU safety sensors'
  if(s.gpuPowerWatts!>=s.gpuLimitWatts!)return 'GPU power budget reached'
 }
 if(s.gpuTemperatureLimitC!=null&&s.gpuTemperatureC!=null&&s.gpuTemperatureC>=s.gpuTemperatureLimitC||s.thermalThrottle||s.powerThrottle||s.gpuThermalMarginC!=null&&s.gpuThermalMarginC<=0)return 'Driver reports throttling or exhausted headroom'
 if(c.mode==='Memory integrity'){
  if(!fresh(s.windowsAt)||!Number.isFinite(s.pageReads)||!Number.isFinite(s.commitPercent))return 'Missing or stale commit and paging data'
  if(s.pageReads!<0||s.commitPercent!<0||s.commitPercent!>=80||s.pageReads!>0)return 'Commit pressure or active paging. Retry on an idle system.'
 }
}
export function gate(c:Config,device:Device,s:RigResourceSample|undefined,now:number,conflicts:string[]){
 const failures=[...conflicts]
 if(!device.key||!device.cpu||!device.memory||!device.drivers.length||!device.plan)failures.push('Incomplete hardware or configuration identity')
 if(device.source!=='ac')failures.push('Verified AC power required')
 if(c.mode==='Combined')failures.push(...[unavailable.CPU!,unavailable.GPU!])
 if(unavailable[c.mode])failures.push(unavailable[c.mode]!)
 const reason=safety(s,c,now)
 if(reason)failures.push(reason)
 return failures
}
export function incident(provider:string,id:number,at:number):Incident|undefined{
 let kind=''
 if(provider==='Microsoft-Windows-WHEA-Logger')kind=[17,19,47].includes(id)?'WHEA corrected':[18,20,46].includes(id)?'WHEA fatal':'WHEA severity unknown'
 if(provider==='Display'&&id===4101)kind='Possible graphics driver recovery'
 if(provider==='Application Error'&&id===1000)kind='Application crash'
 if(provider==='Microsoft-Windows-Kernel-Power'&&id===41||provider==='EventLog'&&id===6008)kind='Unexpected shutdown indicator'
 if(kind&&Number.isFinite(at))return {kind,id,at}
}
export function coverage(r:Run){
 const slots=new Set(r.points.filter(s=>s.at>=r.start&&s.at<r.start+r.elapsed*1000&&!safety(s,r.config,s.at)).map(s=>Math.floor((s.at-r.start)/1000)))
 return Math.min(100,100*slots.size/Math.max(1,Math.ceil(r.elapsed)))
}
export function classify(r:Run):Result{
 if(r.result)return r.result
 if(unavailable[r.config.mode])return 'Unsupported'
 if(r.events.some(e=>e.kind.includes('mismatch')))return 'Errors detected'
 if(r.events.length||r.limitations.length||r.elapsed<duration(r.config)||mib(r.config)&&!r.passes)return 'Inconclusive'
 return r.coverage<90?'Insufficient telemetry':'Completed without detected errors'
}
export function sanitized(r:Run){
 return JSON.stringify({origin:r.origin??'Legacy · unknown',evidence:'Stability observation only',config:{...validate(r.config),profile:undefined},result:r.result,start:r.start,end:r.end,
 elapsed:r.elapsed,coverage:r.coverage,passes:r.passes,events:r.events.map(({at,id,kind})=>({at,id,kind})),limitations:r.limitations,
 samples:r.points.map(s=>({at:s.at,cpu:s.cpuPercent,ram:s.memoryUsedBytes,gpu:s.gpuPercent,temperature:s.gpuTemperatureC,
 watts:s.gpuPowerWatts,clock:s.gpuClockMHz,fan:s.gpuFanPercent,commit:s.commitPercent,pageReads:s.pageReads}))},null,2)
}

