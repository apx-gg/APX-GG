import {gate,modes,type Config,type Device,type Run} from './stability.ts'
import type {RigResourceSample} from './telemetry.ts'

export type SensorSample=RigResourceSample & {
 sampleInterval?:number;gpuName?:string; windowsInterval?:number|null; gpuInterval?:number|null
}
export type Sensor={
 name:string;hardware:string;source:string;unit:string;at?:number;interval?:number|null
 value:number|null;status:'Unavailable'|'Stale'|'Reported'|'Documented'
 kind:'Direct'|'Derived'|'Specification';limitation:string
}
export function sensors(d:Device,s:SensorSample|undefined,now:number,prior?:number){
 const rows:Sensor[]=[]
 const cpu=d.cpu||'Unknown CPU',gpu=s?.gpuName||'Unidentified GPU'
 const ryzen=/\bRyzen 7 5800X\b/i.test(cpu)
 function add(name:string,hardware:string,source:string,unit:string,value:number|null|undefined,
  at?:number,interval?:number|null,kind:Sensor['kind']='Direct',limitation='Independent reference comparison pending'){
  const valid=Number.isFinite(value)&&!(unit==='%'&&(value!<0||value!>100))&&
   !(unit!=='°C'&&value!<0)
  const status:Sensor['status']=!valid?'Unavailable':kind==='Specification'?'Documented':
   !at||now<at||now-at>4000?'Stale':'Reported'
  rows.push({name,hardware,source,unit,at,interval:interval&&interval>0?interval:null,
   value:status==='Reported'||status==='Documented'?value!:null,status,kind,
   limitation:status==='Stale'?'No fresh provider timestamp':status==='Unavailable'?'No usable reading. '+limitation:limitation})
 }
 const interval=s?.sampleInterval??(prior&&s?s.at-prior:null)
 add('CPU utilization',cpu,'OS CPU counters','%',s?.cpuPercent,s?.at,interval,'Derived','Smoothed utilization only')
 add('Available RAM',cpu,'OS memory counters','MiB',s?.memoryTotalBytes&&s.memoryUsedBytes!=null?(s.memoryTotalBytes-s.memoryUsedBytes)/1048576:null,s?.at,interval,'Derived')
 add('Commit',cpu,'Windows counters','%',s?.commitPercent,s?.windowsAt,s?.windowsInterval)
 add('Page reads',cpu,'Windows counters','/s',s?.pageReads,s?.windowsAt,s?.windowsInterval)
 add('Reported clock',cpu,'Windows counters','MHz',s?.cpuClockMHz,s?.windowsAt,s?.windowsInterval,'Direct','Does not measure effective frequency')
 add('Tjmax',cpu,ryzen?'AMD 5800X specification':'Vendor specification required','°C',ryzen?90:null,undefined,undefined,'Specification','Model-specific ceiling only. No authorization to run.')
 for(const [name,unit] of [['Package temperature','°C'],['Package power','W'],['Effective clocks','MHz'],['Thermal throttle','flag'],['Package power limit','W']]){
  add(name,cpu,/intel/i.test(cpu)?'Intel provider required':'Vendor provider required',unit,null,undefined,null,'Direct','No approved package sensor adapter')
 }
 for(const [name,unit,value] of [
  ['GPU temperature','°C',s?.gpuTemperatureC],['GPU power','W',s?.gpuPowerWatts],
  ['GPU thermal limit','°C',s?.gpuTemperatureLimitC],['GPU thermal margin','°C',s?.gpuThermalMarginC],
  ['GPU power limit','W',s?.gpuLimitWatts],['GPU clock','MHz',s?.gpuClockMHz],
  ['GPU thermal throttle','flag',s?.thermalThrottle==null?null:Number(s.thermalThrottle)],
  ['GPU power throttle','flag',s?.powerThrottle==null?null:Number(s.powerThrottle)]
 ] as const)add(name,gpu,'NVIDIA SMI',unit,s?.gpuName?value:null,s?.nvidiaAt,s?.gpuInterval)
 return rows
}

export function sequence(config:Config,key:string,history:Run[],now:number){
 if(config.mode!=='Memory integrity')return []
 const recent=history.filter(r=>key&&r.device.key===key&&r.end&&now>=r.end&&now-r.end<=30*60000)
 const baseline=recent.findIndex(r=>r.config.mode==='Idle baseline'&&r.result==='Completed without detected errors'&&r.origin==='Physical')
 if(baseline<0||recent.slice(0,baseline).some(r=>r.result!=='Completed without detected errors'))
  return ['Complete a fresh idle baseline on this configuration first (30 minutes).']
 if(config.seconds>15||config.intensity>1){
  if(!recent.slice(0,baseline).some(r=>r.origin==='Physical'&&r.config.mode==='Memory integrity'&&r.config.seconds<=15&&r.config.intensity===1&&r.passes>0))
   return ['Complete a short 1 MiB check after the baseline first.']
 }
 return []
}

export function compatibility(c:Config,d:Device,s:SensorSample|undefined,at:number,history:Run[],conflicts:string[]){
 const workloads=modes.map(mode=>{
  const config={...c,mode}
  return {mode,blocked:[...gate(config,d,s,at,conflicts),...sequence(config,d.key,history,at)]}
 })
 return {at,device:d,rows:sensors(d,s,at),workloads}
}
export type Compatibility=ReturnType<typeof compatibility>

