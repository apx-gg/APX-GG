import {FrameSeries} from './boostMetrics.ts'

export const modes=['closed','inactive','monitor','boost','adaptive','minimized','voice','recording','replay','combined','windows','cortex'] as const
export type Mode=typeof modes[number]
export const fields=['gameVersion','resolution','graphics','frameCap','scenario','background','display','powerSource','warmupProcedure','gameMode','apxBuild','workload'] as const
export type Conditions=Record<typeof fields[number],string>&{candidate:Mode;seconds:number;warmup:number;target:number;blocks:number}
export function validate(c:Conditions){
 if(!c||fields.some(k=>typeof c[k]!=='string'||!c[k].trim()||c[k].length>400)||!modes.includes(c.candidate)||c.candidate==='closed'||
  ![c.seconds,c.warmup,c.target,c.blocks].every(Number.isInteger)||c.target<1||c.target>1000||c.seconds<30||c.seconds>300||
  c.warmup<5||c.warmup>180||c.blocks<3||c.blocks>20)throw Error('Complete conditions.json and check limits')
 return c
}
export function order(candidate:Mode,block:number):Mode[]{return block%2?['closed',candidate]:[candidate,'closed']}
export function frames(csv:string,game:string,pid:number,c:Conditions){
 const lines=csv.trim().split(/\r?\n/)
 if(lines.length<1001||lines.length>500001||!Number.isSafeInteger(pid)||pid<=0)throw Error('Invalid PID or frame count')
 const split=(s:string)=>s.split(',').map(x=>x.trim().replace(/^"|"$/g,''))
 const header=split(lines[0].toLowerCase())
 for(const name of ['processid','application','timeinseconds','msbetweenpresents','swapchainaddress'])if(header.filter(x=>x===name).length!==1)throw Error('Missing or ambiguous PresentMon columns')
 const series=new FrameSeries(Infinity,undefined,c.target)
 series.ingest(lines[0],pid)
 let last:number|undefined,chain:string|undefined
 for(let i=1;i<lines.length;i++){
  const row=split(lines[i]),get=(s:string)=>row[header.indexOf(s)]
  const ms=Number(get('msbetweenpresents')),time=Number(get('timeinseconds'))
  chain??=get('swapchainaddress')
  if(row.length!==header.length||Number(get('processid'))!==pid||get('application').toLowerCase()!==game.toLowerCase()+'.exe'||
    !chain||get('swapchainaddress')!==chain||!get('timeinseconds')||!Number.isFinite(time)||time<0||!(ms>0&&ms<2000)||
    last!=null&&(time<=last||Math.abs(1000*(time-last)-ms)>.2))throw Error('Unexpected game, chain, gap or frame interval')
  last=time;series.ingest(lines[i],pid)
 }
 const f=series.summary()
 if(!f||f.count!==lines.length-1||Math.abs(f.seconds/c.seconds-1)>.02000001)throw Error('Frame coverage outside 98–102%')
 return {fps:f.average,low1:f.low1,low01:f.low01,p50:f.p50,p95:f.p95,p99:f.p99,deviation:f.deviation,
  stuttersPerMinute:f.stutters*60/f.seconds,targetPercent:f.target?.percent??null,coverage:Math.min(100,100*f.seconds/c.seconds)}
}
type Cost={cpuPct:number;workingMiB:number}
type Sample={seconds:number;hostCpuPct:number;gpuPctTempCPowerW?:string;extra?:{ramMiB?:number};apx:Cost;collector:Cost}
function mean(values:number[]){return values.reduce((x,y)=>x+y,0)/values.length}
export function telemetry(samples:Sample[],seconds:number){
 const rows=samples.slice(1).filter(s=>s.seconds<=seconds+.5)
 if(rows.length<seconds*.8||rows.length>seconds+2||rows[0].seconds>2.5||rows.at(-1)!.seconds<seconds-2.5||
  rows.some((r,i)=>!Number.isFinite(r.seconds)||i>0&&(r.seconds<=rows[i-1].seconds||r.seconds-rows[i-1].seconds>2.5)))throw Error('Telemetry gap')
 const avg=(get:(s:Sample)=>number|undefined)=>{
  const values=rows.map(get)
  return values.every((n):n is number=>n!=null&&Number.isFinite(n)&&n>=0)?mean(values):null
 }
 const gpu=(index:number)=>avg(r=>{
  const v=r.gpuPctTempCPowerW?.split(',')[index]?.trim()
  return v?Number(v):undefined
 })
 return {cpu:avg(r=>r.hostCpuPct),gpu:gpu(0),temperature:gpu(1),watts:gpu(2),ram:avg(r=>r.extra?.ramMiB),vram:gpu(3),
  apxCpu:avg(r=>r.apx?.cpuPct),apxMemory:avg(r=>r.apx?.workingMiB),collectorCpu:avg(r=>r.collector?.cpuPct),collectorMemory:avg(r=>r.collector?.workingMiB)}
}
export const labels={fps:'Average FPS',low1:'1% low FPS',low01:'0.1% low FPS',p50:'P50 ms',p95:'P95 ms',p99:'P99 ms',deviation:'Frame SD ms',
 stuttersPerMinute:'Stutters/min',targetPercent:'Time at target %',coverage:'Frame coverage %',cpu:'CPU %',gpu:'GPU %',temperature:'GPU °C',
 watts:'GPU W',ram:'RAM MiB',vram:'VRAM MiB',apxCpu:'APX tree CPU %',apxMemory:'APX tree MiB',collectorCpu:'Collector CPU %',
 collectorMemory:'Collector MiB',drops:'Recording frames dropped'}
type Metric=keyof typeof labels
type Result=Record<Metric,number|null>
export type Run={variant?:string;mode:Mode;block:number;start:number;end:number;identity:string;hash:string;metrics:Result;review:Record<string,unknown>;plan:string}
export function summarize(runs:Run[],c:Conditions){
 validate(c)
 const reasons:string[]=[],pairs:{a:Run;b:Run}[]=[]
 if(runs.length!==c.blocks*2)reasons.push('Not all planned runs passed review')
 let last=0
 const hashes=new Set<string>()
 for(let block=1;block<=c.blocks;block++){
  const subset=runs.filter(r=>r.block===block).sort((x,y)=>x.start-y.start)
  const [first,second]=subset
  if(subset.length!==2||subset.map(x=>x.mode).join()!==order(c.candidate,block).join()||first.start<=last||first.end>=second.start||
    subset.some(r=>!(r.end>r.start)||r.identity!==runs[0].identity||r.variant!==runs.find(x=>x.mode===r.mode)?.variant||!r.hash||hashes.has(r.hash)||!Number.isFinite(r.metrics.fps)||r.metrics.fps!<=0)||
    first.hash===second.hash){reasons.push('Block '+block+' incomplete, mismatched, duplicated or out of order');continue}
  subset.forEach(r=>hashes.add(r.hash));last=second.end
  const [a,b]=first.mode==='closed'?[first,second]:[second,first]
  pairs.push({a,b})
 }
 const metrics=(Object.keys(labels) as Metric[]).map(key=>{
  const a=pairs.map(p=>p.a.metrics[key]),b=pairs.map(p=>p.b.metrics[key])
  const stats=(xs:(number|null)[])=>{
   if(!xs.length||!xs.every((n):n is number=>n!==null&&Number.isFinite(n)))return null
   const avg=mean(xs)
   return {avg,sd:xs.length>1?Math.sqrt(xs.reduce((s,x)=>s+(x-avg)**2,0)/(xs.length-1)):null}
  }
  const base=stats(a),test=stats(b),delta=base&&test?stats(b.map((n,i)=>n!-a[i]!)):null
  return {key,base,test,delta,percent:delta&&base?.avg?100*delta.avg/base.avg:null}
 })
 const fps=metrics[0],heat=metrics.find(m=>m.key==='temperature')!
 const margin=fps.delta?.sd!=null?4.303*fps.delta.sd/Math.sqrt(pairs.length):null
 if(pairs.some(({a,b})=>a.metrics.temperature!=null&&b.metrics.temperature!=null&&Math.abs(a.metrics.temperature-b.metrics.temperature)>5)||heat.delta&&Math.abs(heat.delta.avg)>5)reasons.push('GPU temperature drift above 5 °C')
 let status='Insufficient evidence'
 if(!reasons.length&&pairs.length===c.blocks&&margin!=null&&fps.delta&&fps.base){
  status=Math.abs(fps.delta.avg)<=Math.max(margin,.02*fps.base.avg)?'No clear FPS difference':fps.delta.avg>0?'Higher measured FPS':'Measured FPS regression'
 }
 return {status,margin,reasons,metrics,pairs:pairs.length}
}

