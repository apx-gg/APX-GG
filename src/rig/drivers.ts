import type {LabRun} from './lab.ts'
import type {OptimizationMemorySnapshot} from './optimizationMemory.ts'

export const links={
 NVIDIA:'https://www.nvidia.com/en-us/drivers/',
 AMD:'https://www.amd.com/en/support/download/drivers.html',
 Intel:'https://www.intel.com/content/www/us/en/download-center/home.html',
 Windows:'https://support.microsoft.com/en-us/windows/update-drivers-through-device-manager-in-windows-ec62f46c-ff14-c91d-eead-d7126dc1f7b6',
 '621.47':'https://www.nvidia.com/en-us/drivers/details/288951/'
}
export const categories={DISPLAY:'Graphics',PROCESSOR:'Processor',NET:'Network',MEDIA:'Audio / media',AUDIOENDPOINT:'Audio endpoint',HDC:'Storage',SCSIADAPTER:'Storage',SYSTEM:'System / chipset',USB:'USB',BLUETOOTH:'Bluetooth'}
export type Driver={id:string;name:string;group:string;hardware:string;provider:string;version:string;installed:string;signed:boolean|null}
export type Offer={hardware:string;title:string;version:string;channel:'Recommended'|'Optional'|'Beta'|'Unclassified'}
export type Snapshot={checked?:number;at:number;hardware:string;software:string;os:string;devices:Driver[]}
export type Archive={history:Snapshot[];keep:number;hours:number;cutoff:number;cache?:{at:number;key:string;offers:Offer[]}}
export type Command={kind:'view'|'refresh'|'clear'|'offers'}|{kind:'settings';keep:number;hours:number}|{kind:'open';vendor:keyof typeof links}
export const clean=(v:unknown)=>typeof v==='string'?v.trim().slice(0,300):''
export function parseDriver(v:Record<string,unknown>,id:string):Driver|undefined{
 const key=clean(v.DeviceClass).toUpperCase()
 if(!Object.hasOwn(categories,key)||!id)return
 const date=clean(v.Installed)
 return {id,group:categories[key as keyof typeof categories],name:clean(v.DeviceName)||clean(v.Description)||'Unnamed device',
  hardware:clean(v.HardwareID).toUpperCase(),version:clean(v.DriverVersion),provider:clean(v.DriverProviderName),
  signed:typeof v.IsSigned==='boolean'?v.IsSigned:null,installed:date&&Number.isFinite(Date.parse(date))?date:''}
}
export function compareVersions(a:string,b:string){
 if(![a,b].every(v=>/^\d{1,9}(\.\d{1,9}){1,5}$/.test(v)))return null
 const x=a.split('.').map(Number),y=b.split('.').map(Number)
 for(let i=0;i<Math.max(x.length,y.length);i++){
  const delta=(x[i]??0)-(y[i]??0)
  if(delta)return Math.sign(delta)
 }
 return 0
}
export function release(d:Driver,os:string){
 if(!/Windows 11/i.test(os)||!os.endsWith(' x64')||d.group!=='Graphics'||!/^NVIDIA GeForce RTX 5060$/i.test(d.name)||
   !/^PCI\\VEN_10DE&DEV_2D05(?:&|$)/i.test(d.hardware)||!/^NVIDIA/i.test(d.provider))return
 const delta=compareVersions('32.0.16.2147',d.version)
 return delta===null?'Version unavailable':delta===0?'Matches 621.47':delta>0?'Newer reference release available · 621.47':'Installed version exceeds reference'
}
export function matching(d:Driver,offers:Offer[]){
 return offers.filter(o=>d.signed!==false&&!!d.hardware&&o.hardware===d.hardware&&compareVersions(o.version,d.version)===1)
}
export function changes(a:Snapshot,b:Snapshot){
 const before=new Map(a.devices.map(d=>[d.id,d])),after=new Map(b.devices.map(d=>[d.id,d]))
 return Array.from(new Set([...before.keys(),...after.keys()])).flatMap(id=>{
  const from=before.get(id),to=after.get(id)
  if(from&&to&&from.version===to.version&&from.provider===to.provider&&from.hardware===to.hardware&&from.signed===to.signed&&from.name===to.name)return []
  return [{id,from,to}]
 })
}
export function eligibleMemory(snapshot:OptimizationMemorySnapshot,runs:LabRun[],cutoff:number){
 if(!cutoff)return snapshot
 const fresh=new Set(runs.filter(r=>r.at>cutoff).map(r=>r.id))
 return {...snapshot,records:snapshot.records.map(r=>{
  const ids=[...r.baselineRunIds,...r.optimizedRunIds]
  if(ids.length&&ids.every(id=>fresh.has(id)))return r
  return {...r,classification:'requires revalidation' as const,comparisonEligible:false,
   eligibilityReasons:[...new Set([...r.eligibilityReasons,'Driver inventory changed. Repeat the controlled Lab comparison.'])]}
 })}
}
export const freshCache=(a:Archive,now:number)=>!!a.cache&&a.cache.key===a.history[0]?.software&&now>=a.cache.at&&now-a.cache.at<a.hours*3600000

function cohort(r:LabRun,d:Driver){
 const q=r.measurement,f=r.frames,c=r.config
 if(!q||!f||!c.conditions||![c.conditions.cap,c.conditions.scenario,c.conditions.graphics,c.conditions.version].every(x=>x?.trim())||!c.profileId||!c.cpu||!c.memory||!c.windows||!c.settings||!c.displays||c.duration<30||r.status!=='accepted'||r.plan||r.externalConflict||r.restoration!=='none'||!(f.count>=1000&&f.average>0&&Number.isFinite(f.average))||
  q.quality!=='high'||!(q.coveragePercent>=98&&q.validDurationSeconds>=c.duration*.98)||q.interruptions!==0||
  r.samples.some(s=>s.thermalThrottle||s.powerThrottle)||!c.hardwareFingerprint?.gpus?.length)return
 try{
  const drivers=JSON.parse(c.drivers) as {name:string;driverVersion:string}[]
  const gpu=c.hardwareFingerprint.gpus
  if(!d.version||drivers.filter(x=>x.name===d.name&&x.driverVersion===d.version).length!==1||
    gpu.filter(x=>x.name===d.name&&x.driver===d.version).length!==1)return
  return JSON.stringify({...c,driverEpoch:undefined,drivers:drivers.map(v=>v.name===d.name?{...v,driverVersion:''}:v),
   hardwareFingerprint:{...c.hardwareFingerprint,gpus:gpu.map(v=>v.name===d.name?{...v,driver:''}:v)}})
 }catch{return}
}
function mean(ns:number[]){return ns.reduce((a,b)=>a+b,0)/ns.length}
function thermal(r:LabRun,key:'gpuTemperatureC'|'gpuPowerWatts'){
 const values=new Map<number,number>()
 for(const s of r.samples)if(s.nvidiaAt&&s.at>=s.nvidiaAt&&s.at-s.nvidiaAt<=4000&&Number.isFinite(s[key]))values.set(s.nvidiaAt,s[key]!)
 return values.size>=3&&values.size>=r.samples.length*.8?mean([...values.values()]):null
}
export function classify(before:LabRun[],after:LabRun[]){
 const metric=(name:string,get:(r:LabRun)=>number|null|undefined)=>{
  const side=(runs:LabRun[])=>{
   const values=runs.map(get)
   return values.length&&values.every((v):v is number=>v!=null&&Number.isFinite(v))?mean(values):null
  }
  return {name,before:side(before),after:side(after)}
 }
 const metrics=[metric('FPS',r=>r.frames?.average),metric('Frame deviation (ms)',r=>r.frames?.deviation),metric('P99 (ms)',r=>r.frames?.p99),
  metric('Stutters/min',r=>r.frames!.stutters*60/r.measurement!.validDurationSeconds),metric('GPU °C',r=>thermal(r,'gpuTemperatureC')),metric('GPU W',r=>thermal(r,'gpuPowerWatts'))]
 const fps=metrics[0]!,temp=metrics[4]!
 let status='Insufficient evidence'
 if(before.length>=3&&after.length>=3&&fps.before&&fps.after){
  const variance=(runs:LabRun[],avg:number)=>mean(runs.map(r=>(r.frames!.average-avg)**2))/(runs.length-1)
  const margin=Math.max(.03*fps.before,4.303*Math.sqrt(variance(before,fps.before)+variance(after,fps.after)))
  const delta=fps.after-fps.before
  status=temp.before!=null&&temp.after!=null&&Math.abs(temp.after-temp.before)>5?'Temperature drift · inconclusive':
    Math.abs(delta)<=margin?'No clear FPS difference':delta>0?'Higher observed FPS':'Observed FPS regression'
 }
 return {status,metrics,before:before.length,after:after.length}
}
export function comparisons(a:Snapshot,b:Snapshot,runs:LabRun[],until:number){
 const list=changes(a,b)
 if(a.os!==b.os||a.hardware!==b.hardware||list.length!==1)return []
 const {from,to}=list[0]!
 if(!from||!to||!from.hardware||from.hardware!==to.hardware||!from.provider||to.group!=='Graphics'||from.name!==to.name||from.provider!==to.provider||from.version===to.version||!from.signed||!to.signed)return []
 const groups=new Map<string,{game:string;before:LabRun[];after:LabRun[]}>()
 for(const r of runs){
  if(!r.endedAt||r.endedAt<=r.at||r.endedAt>=until||r.at<b.at-30*86400000||r.at>b.at+30*86400000)continue
  const side=r.endedAt<=b.at&&r.at>=a.at?'before':r.at>=b.at?'after':null
  if(!side)continue
  const key=cohort(r,side==='before'?from:to)
  if(!key)continue
  const group=groups.get(key)??{game:r.config.game,before:[],after:[]}
  if(!group[side].some(x=>x.id===r.id||x.at<r.endedAt!&&r.at<x.endedAt!))group[side].push(r)
  groups.set(key,group)
 }
 return [...groups.values()].filter(g=>g.before.length&&g.after.length).map(g=>({game:g.game,at:b.at,from:from.version,to:to.version,...classify(g.before,g.after)}))
}
export type Observation={at:number;end:number;source:'Frame Guard'|'Receipt'|'Stability Lab';detail:string}
export function observations(items:Observation[],start:number,end:number){
 return items.filter(v=>v.at>=start&&v.end>=v.at&&v.end<end).sort((a,b)=>b.at-a.at).slice(0,12)
}
export type View=Omit<Archive,'cache'>&{offers:Offer[];cachedAt?:number;message:string;impact:ReturnType<typeof comparisons>;
 context:{observations?:Observation[];guard:number;receipts:number;stability:number;profiles:string[];memory:number}}

