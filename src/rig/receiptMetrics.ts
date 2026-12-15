import type {RigResourceSample} from './telemetry.ts'
import type {Target} from './targets.ts'

export type ProcessCost={id:number;parent:number;born:number;cpu:number|null;bytes:number|null;worker:string}
export type TreeReading={at:number;cpu:number|null;bytes:number|null;workers:string[];count:number}
export function treeReading(rows:ProcessCost[],root:number,at:number,cores:number,previous?:{at:number;rows:ProcessCost[]}){
  const all=new Map(rows.map(r=>[r.id,r]))
  if(!all.has(root))return
  const members=new Set([root])
  for(const id of members)for(const row of all.values()){
    if(row.parent===id&&row.born>=all.get(id)!.born)members.add(row.id)
  }
  const current=Array.from(members,id=>all.get(id)!)
  const prior=new Map(previous?.rows.map(r=>[r.id,r]))
  const elapsed=at-(previous?.at??at)
  let cpu:number|null=elapsed>0&&elapsed<=15000&&cores>0&&current.length===prior.size?0:null
  let bytes:number|null=0
  for(const r of current){
    const p=prior.get(r.id)
    if(bytes!=null&&r.bytes!=null&&Number.isFinite(r.bytes)&&r.bytes>=0)bytes+=r.bytes
    else bytes=null
    if(cpu!=null&&p&&p.born===r.born&&p.cpu!=null&&r.cpu!=null&&r.cpu>=p.cpu)
      cpu+=100000*(r.cpu-p.cpu)/elapsed/cores
    else cpu=null
  }
  const reading:TreeReading={at,cpu:cpu!=null&&cpu<=100?cpu:null,bytes,count:members.size,workers:[...new Set(current.map(r=>r.worker))]}
  return {reading,rows:current.map(row=>({...row})),at}
}
export type ActionLog={id:string;original:string;requested:string;name:string;permission:string;attemptedAt:number;verifiedAt?:number;result:string;restoredAt?:number;restoration?:string}
export type Hardware={cpu?:string|null;gpu?:string[];memory?:number|null;displays?:string[];windows?:string;conditions?:unknown;power?:string}
type Stat={mean:number;peak:number;n:number}
export type Totals=Partial<Record<'CPU %'|'GPU %'|'RAM %'|'VRAM %'|'GPU °C'|'GPU watts'|'GPU thermal margin °C'|'GPU memory MHz'|'GPU fan %'|'GPU power limit W'|'Disk active %'|'Electron CPU %'|'Electron working set MiB'|'Tree CPU %'|'Tree private MiB'|'Tree processes',Stat>>
export type CaptureContext={management?:import('./resources.ts').Report;machine?:Hardware;last?:number;treeAt?:number;totals:Totals;workers:string[];workloads:string[];target?:Target}
export function accumulate(context:CaptureContext|undefined,samples:RigResourceSample[],workloads:string[]=[],start=0):CaptureContext{
  const c:CaptureContext={...context,totals:{...context?.totals},workers:context?.workers??[],workloads:[...new Set([...(context?.workloads??[]),...workloads])]}
  function add(k:keyof Totals,v?:number|null){
    if(v==null||!Number.isFinite(v))return
    const old=c.totals[k],n=(old?.n??0)+1
    c.totals[k]={mean:((old?.mean??0)*(n-1)+v)/n,peak:Math.max(old?.peak??v,v),n}
  }
  for(const s of samples){
    if(s.at<start||s.at<=(c.last??0))continue
    if(s.management){
      const m=s.management,prior=c.management
      const events=[...new Map([...(prior?.events??[]),...m.events.filter(e=>e.at>=start)].map(e=>[e.at+e.name+e.state,e])).values()].slice(-64)
      c.management={...m,events,protected:[...new Set([...(prior?.protected??[]),...m.protected])],deferred:[...new Set([...(prior?.deferred??[]),...m.deferred])]}
    }
    c.last=s.at
    add('CPU %',s.cpuPercent);add('GPU %',s.gpuPercent)
    if(s.memoryUsedBytes!=null&&s.memoryTotalBytes)add('RAM %',100*s.memoryUsedBytes/s.memoryTotalBytes)
    if(s.vramUsedBytes!=null&&s.vramTotalBytes)add('VRAM %',100*s.vramUsedBytes/s.vramTotalBytes)
    add('GPU thermal margin °C',s.gpuThermalMarginC);add('GPU memory MHz',s.gpuMemoryClockMHz)
    add('GPU fan %',s.gpuFanPercent);add('GPU power limit W',s.gpuLimitWatts)
    add('GPU °C',s.gpuTemperatureC);add('GPU watts',s.gpuPowerWatts);add('Disk active %',s.diskActivePercent)
    add('Electron CPU %',s.appCpu)
    if(s.appMemory!=null)add('Electron working set MiB',s.appMemory/1048576)
    const t=s.tree
    if(t&&t.at>=start&&t.at>(c.treeAt??0)){
      c.treeAt=t.at
      add('Tree CPU %',t.cpu);add('Tree processes',t.count)
      if(t.bytes!=null)add('Tree private MiB',t.bytes/1048576)
      c.workers=[...new Set([...c.workers,...t.workers])]
    }
  }
  return c
}
