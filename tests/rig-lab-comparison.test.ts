import test from 'node:test'
import assert from 'node:assert/strict'
import { compareLab, utilization } from '../src/rig/labComparison.ts'
import type { LabRun,LabConfig } from '../src/rig/lab.ts'
import { FrameSeries } from '../src/rig/boostMetrics.ts'

const config={profileId:'game',duration:30,warmup:5,conditions:{cap:'120',version:'1',scenario:'replay',graphics:'high'}} as LabConfig
function run(id:number, optimized:boolean, fps:number):LabRun{
  const series=new FrameSeries(Infinity)
  series.ingest('ProcessID,SwapChainAddress,msBetweenPresents',99)
  for(let i=0;i<fps*30;i++) series.ingest('99,a,'+1000/fps,99)
  return {id:String(id),at:id,config,pid:99,status:'accepted',
    plan:optimized?{guid:'plan',name:'High performance',active:false}:null,applied:optimized,
    restoration:optimized?'verified':'none',frames:series.summary()!,
    samples:[{at:id,cpuPercent:30,gpuPercent:40,memoryUsedBytes:50,memoryTotalBytes:100,vramUsedBytes:300,vramTotalBytes:400}]}
}
function trials(values:number[]){
  const runs=values.flatMap((fps,i)=>[run(i*2,false,100),run(i*2+1,true,fps)])
  return compareLab(runs,runs.at(-1)!,100)!
}
test('Lab outcomes account for paired variance and require independent replication',()=>{
  assert.equal(trials([110]).outcome,'Insufficient evidence')
  assert.equal(trials([110,110]).outcome,'Insufficient evidence')
  assert.equal(trials([103,104,132]).outcome,'No clear difference')
  assert.equal(trials([100,100,100]).outcome,'No clear difference')
  assert.equal(trials([94,94,94]).outcome,'Performance regression')
  const improvement=trials([108,109,110])
  assert.equal(improvement.outcome,'Measurable improvement')
  assert.ok(Math.abs(improvement.deviation!-1)<.001)
  assert.equal(new Set(improvement.pairs.map(p=>p.baseline)).size,3)
  assert.equal(improvement.metrics.find(m=>m.label==='VRAM %')?.test,75)
  assert.equal(improvement.metrics.find(m=>m.label==='Memory %')?.base,50)
  assert.equal(improvement.metrics.find(m=>m.label==='GPU watts')?.test,null)
  assert.equal(utilization(undefined,'memory'),null)
})
test('Lab comparison flags mismatches and excludes rejected runs and old pairs',()=>{
  const a=run(1,false,100),b=run(2,true,110)
  b.config={...config,conditions:{...config.conditions,cap:'60'}}
  const mismatch=compareLab([a,b],b,100)!
  assert.equal(mismatch.outcome,'Incompatible benchmark conditions')
  assert.equal(mismatch.metrics.length,0)
  assert.ok(mismatch.reasons.includes('conditions'))
  b.config=config
  b.at=86400010
  assert.equal(compareLab([a,b],b,b.at)?.outcome,'Incompatible benchmark conditions')
  a.status='rejected'
  assert.equal(compareLab([a,b],b,b.at)?.outcome,'Insufficient evidence')
})
test('Lab progress includes only measured target frames after warm-up',()=>{
  const s=new FrameSeries(Infinity,{duration:30,warmup:5})
  s.ingest('ProcessID,SwapChainAddress,TimeInSeconds,msBetweenPresents',4)
  s.ingest('4,1,4,10',4)
  s.ingest('7,1,5.05,10',4)
  assert.deepEqual(s.progress(),{frames:0,seconds:0})
  s.ingest('4,1,5.1,10',4)
  s.ingest('4,1,5.11,10',4)
  s.ingest('4,1,36,10',4)
  assert.deepEqual(s.progress(),{frames:2,seconds:.02})
})

test('a complete low frame-rate capture retains available metrics without inventing tail lows',()=>{
  const baseline=run(1,false,30),optimized=run(2,true,32)
  assert.equal(baseline.frames?.count,900)
  assert.equal(baseline.frames?.low01,null)
  const result=compareLab([baseline,optimized],optimized,10)
  assert.equal(result?.outcome,'Insufficient evidence')
  assert.match(result!.reasons[0]!,/1,000/)
})
