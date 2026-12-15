import type { LabRun, LabSample } from './lab.ts'
import type { Evidence } from './evidence.ts'
function average(values:(number|null|undefined)[]){
  const valid=values.filter((v):v is number=>typeof v==='number'&&Number.isFinite(v))
  return valid.length===values.length && valid.length?valid.reduce((a,b)=>a+b)/valid.length:null
}
export function receipt(result:Evidence){
  const rows:{label:string;base:number|null;test:number|null;difference:number|null}[]=[]
  const metric=(label:string,read:(run:LabRun)=>number|null|undefined)=>{
    const base=average(result.pairs.map(p=>read(p.base)))
    const test=average(result.pairs.map(p=>read(p.test)))
    rows.push({label,base,test,difference:base!=null&&test!=null?test-base:null})
  }
  for(const [id,label] of [['average','Average FPS'],['low1','1% low FPS'],['low01','0.1% low FPS'],['p50','P50 ms'],['p95','P95 ms'],['p99','P99 ms'],['deviation','Frame SD ms']] as const)
    metric(label,r=>r.frames?.[id])
  metric('Stutters / min (>50 ms)',r=>r.frames?.seconds?60*r.frames.stutters/r.frames.seconds:null)
  metric('Within budget %',r=>r.frames?.target?.percent)
  const telemetry=(label:string,id:keyof LabSample,factor=1)=>metric(label,r=>average(r.samples.map(s=>typeof s[id]==='number'?s[id]*factor:null)))
  telemetry('CPU %','cpuPercent');telemetry('GPU %','gpuPercent');telemetry('GPU °C','gpuTemperatureC')
  telemetry('GPU watts','gpuPowerWatts');telemetry('Electron CPU %','appCpu');telemetry('Electron MiB','appMemory',1/1048576)
  return rows
}
