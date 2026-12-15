import type {StudioSystemInfo} from '../studio/types.ts'

export const revision=1
export const capabilities={
 'cpu.frequency':'Reported logical processor clocks','cpu.effective':'Effective clocks','cpu.temperature':'Package temperature',
 'cpu.power':'Package power','cpu.voltage':'Voltage sensor','cpu.boost':'Hardware boost behavior','cpu.limits':'Package power limits',
 'cpu.adjustClock':'Clock adjustment','cpu.adjustVoltage':'Voltage adjustment','cpu.vendor':'Vendor-specific tuning',
 'gpu.clock':'Graphics clock','gpu.memory':'Memory clock','gpu.voltage':'Voltage sensor','gpu.power':'Board power',
 'gpu.temperature':'GPU temperature','gpu.margin':'Thermal margin','gpu.limit':'Current power limit','gpu.range':'Reported power bounds','gpu.default':'Default power limit','gpu.thermal':'Absolute thermal limit',
 'gpu.fan':'Reported fan duty','gpu.controlFan':'Fan control','gpu.adjustClock':'Core clock adjustment',
 'gpu.adjustMemory':'Memory clock adjustment','gpu.adjustVoltage':'Voltage adjustment','gpu.profile':'Performance profiles',
 'ram.frequency':'Configured module speed','ram.timings':'Memory timings','ram.configuration':'Module configuration',
 'ram.xmp':'XMP status','ram.expo':'EXPO status'
} as const
export type Id=keyof typeof capabilities
export type Status='Supported read-only'|'Supported writable'|'Requires additional permissions'|'Experimental'|'Unsupported'|'Unknown'
export const ids=Object.keys(capabilities) as Id[]
const adjustments=new Set<Id>(['cpu.adjustClock','cpu.adjustVoltage','cpu.vendor','gpu.controlFan','gpu.adjustClock','gpu.adjustMemory','gpu.adjustVoltage','gpu.profile'])
export const kinds=['Default','Custom','Efficiency','Performance','Experimental'] as const
export type Kind=typeof kinds[number]
export type Range={min:number;max:number;step:number;source:string}
export function validValue(value:number,range?:Range){
 if(!range||![value,range.min,range.max,range.step].every(Number.isFinite)||!range.source?.trim()||
 range.step<=0||range.min>=range.max||value<range.min||value>range.max)return false
 const n=(value-range.min)/range.step
 return Number.isSafeInteger(Math.round(n))&&Math.abs(n-Math.round(n))<1e-8
}
export type Fingerprint={key:string;complete:boolean}
export type Profile={id:string;kind:Kind;name:string;hardware:Fingerprint;settings:Partial<Record<Id,number>>;at:number}
export function validateProfile(p:Profile,ranges:Partial<Record<Id,Range>>={}){
 return !!p&&kinds.includes(p.kind)&&typeof p.name==='string'&&!!p.name.trim()&&p.name.length<=60&&typeof p.id==='string'&&
 typeof p.hardware?.key==='string'&&!!p.hardware.key&&typeof p.hardware.complete==='boolean'&&Number.isFinite(p.at)&&
 !!p.settings&&typeof p.settings==='object'&&!Array.isArray(p.settings)&&
 Object.entries(p.settings).every(([id,v])=>adjustments.has(id as Id)&&validValue(v,ranges[id as Id]))
}
export function compatible(p:Profile,current:Fingerprint){
 return p.hardware.complete&&current.complete&&p.hardware.key===current.key
}
export type Adapter={name:string;status:'Detected'|'Missing'|'Unavailable'|'Denied'|'Error'|'Not applicable';detail:string}
export function readings(system:StudioSystemInfo,index:number,now=Date.now()){
 const t=system.rigTelemetry
 const gpu=t?.nvidiaAdapters[index]
 const data:Partial<Record<Id,string>>={}
 const put=(id:Id,v:number|null|undefined,unit:string)=>{if(v!=null&&Number.isFinite(v))data[id]=v+unit}
 const fresh=(at?:number)=>!!at&&now>=at&&now-at<=5000
 if(t?.windowsCountersAvailable&&fresh(t.windowsAt)){
  const cores=Object.entries(t.logicalMHz??{})
  if(cores.length)data['cpu.frequency']=cores.map(([id,v])=>id+' · '+Math.round(v)+' MHz').join(' / ')
 }
 if(gpu&&t?.nvidiaSmiAvailable&&fresh(gpu.observedAt)){
  put('gpu.clock',gpu.graphicsClockMHz,' MHz');put('gpu.memory',gpu.memoryClockMHz,' MHz')
  put('gpu.temperature',gpu.temperatureC,' °C');put('gpu.margin',gpu.marginC,' °C')
  put('gpu.power',gpu.powerWatts,' W');put('gpu.limit',gpu.limitWatts,' W');put('gpu.fan',gpu.fanPercent,'%')
  put('gpu.default',gpu.defaultWatts,' W')
  if(gpu.minWatts!=null&&gpu.maxWatts!=null&&gpu.minWatts>0&&gpu.maxWatts>=gpu.minWatts&&Number.isFinite(gpu.maxWatts))
   data['gpu.range']=gpu.minWatts+'–'+gpu.maxWatts+' W · driver data only'
 }
 const modules=system.hardwareDetails?.memoryModules??[]
 if(modules.some(m=>m.configuredSpeedMHz))data['ram.frequency']=modules.map(m=>m.configuredSpeedMHz?m.configuredSpeedMHz+' MHz':'Unavailable').join(' / ')
 if(modules.some(m=>m.capacityBytes))data['ram.configuration']=modules.map(m=>m.capacityBytes?(m.capacityBytes/2**30)+' GiB '+(m.type??''):'Unavailable').join(' / ')
 return ids.map(id=>({id,label:capabilities[id],value:data[id],status:(data[id]?'Supported read-only':adjustments.has(id)?'Unsupported':'Unknown') as Status}))
}
export type Checks={id:Id;identity:string;expected:string;original:number;requested:number;status:Status;range?:Range;
 authorization?:string;temperature?:number;vendorCeiling?:number;sensorAt?:number;maxAge?:number;conflict:'unknown'|'clear'|'busy';
 emergency:boolean;cancelled:boolean;ownerFree:boolean;restorable:boolean}
export function blockers(c:Checks,now:number){
 const errors:string[]=[]
 if(!Number.isFinite(now))errors.push('Invalid measurement time')
 if(!adjustments.has(c.id)||c.status!=='Supported writable')errors.push('Unsupported action')
 if(typeof c.identity!=='string'||!c.identity.trim()||c.identity!==c.expected)errors.push('Hardware or driver changed')
 if(!validValue(c.requested,c.range)||!validValue(c.original,c.range)||!c.restorable||c.original===c.requested)errors.push('Unverified range or rollback')
 if(c.authorization!==JSON.stringify([c.id,c.identity,c.original,c.requested,c.range]))errors.push('Missing exact approval')
 if(!Number.isFinite(c.temperature)||!Number.isFinite(c.vendorCeiling)||(c.temperature as number)>=(c.vendorCeiling as number))errors.push('Vendor thermal policy unavailable or exceeded')
 if(!Number.isFinite(c.sensorAt)||!Number.isFinite(c.maxAge)||!(c.maxAge!>0)||now<c.sensorAt!||now-c.sensorAt!>c.maxAge!)errors.push('Missing or stale telemetry')
 if(c.conflict!=='clear'||c.ownerFree!==true)errors.push('Unknown or competing owner')
 if(c.emergency||c.cancelled)errors.push('Disabled or cancelled')
 return errors
}
// State transitions consume observations only. No native setter exists.
export type Phase='review'|'authorized'|'applying'|'verified'|'restoring'|'restored'|'conflict'|'recovery'|'cancelled'
export type Transaction={id:string;phase:Phase;at:number;checks:Checks}
export function transition(tx:Transaction,action:'approve'|'begin'|'verify'|'restore'|'confirm'|'cancel'|'interrupt',now:number,current?:number,identity?:string):Transaction{
 const {phase,checks:c}=tx
 const next=(phase:Phase)=>({...tx,phase})
 if(['restored','cancelled','conflict'].includes(phase))throw Error('Closed transaction')
 if(action==='interrupt'||action==='cancel')return next(['review','authorized'].includes(phase)?'cancelled':'recovery')
 if(identity!==c.identity||!Number.isFinite(current))return next('conflict')
 if((action==='approve'&&phase==='review')||(action==='begin'&&phase==='authorized')){
  if(current!==c.original)return next('conflict')
  if(blockers(c,now).length)throw Error('Safety requirements missing')
  return next(action==='approve'?'authorized':'applying')
 }
 if(action==='verify'&&phase==='applying')return next(current===c.requested?'verified':'recovery')
 if(action==='restore'&&['verified','recovery'].includes(phase))return next(current===c.original?'restored':current===c.requested?'restoring':'conflict')
 if(action==='confirm'&&phase==='restoring')return next(current===c.original?'restored':'conflict')
 throw Error('Invalid tuning transition')
}
export type Archive={version:1;disabled:boolean;profiles:Profile[];transactions:Transaction[]}
export type Command={kind:'inspect'|'disable'|'reset'|'cancel'}|{kind:'save';name:string;type:Kind;expected:string}|{kind:'remove';id:string}
export type View={archive:Archive;hardware:Fingerprint;adapters:Adapter[];occupied:boolean}

