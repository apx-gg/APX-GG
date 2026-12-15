import test from 'node:test'
import assert from 'node:assert/strict'
import {FrameSeries} from '../src/rig/boostMetrics.ts'
import {conditions,mismatches,checkRequest,type LabConfig} from '../src/rig/lab.ts'
test('lab validates settings, permissions and capture windows',()=>{
  assert.equal(conditions({version:'1'}),undefined)
  assert.throws(()=>checkRequest({duration:15,warmup:5,profileId:'abc',plan:null},{id:'abc'} as never))
  const f=new FrameSeries(Infinity,{warmup:5,duration:30})
  f.ingest('ProcessID,SwapChainAddress,TimeInSeconds,msBetweenPresents',42)
  for (const time of [1,5,5.01,5.02,36]) f.ingest('42,x,'+time+',10',42)
  assert.equal(f.summary()?.count,2)
  assert.equal(f.summary()?.deviation,0)
  f.ingest('42,b,5.05,10',42)
  assert.ok(f.invalid)
})
test('lab rejects different hardware, caps or timing',()=>{
  const a={drivers:'1',conditions:{cap:'60'},duration:60} as LabConfig
  assert.deepEqual(mismatches(a,{...a,drivers:'2',duration:90,conditions:{...a.conditions,cap:'144'}}),['drivers','conditions','duration'])
})
import {presets,resolveTarget,validTarget} from '../src/rig/targets.ts'
test('frame budgets use measured time and consecutive misses',()=>{
  for(const t of presets)assert.equal(resolveTarget(t),t)
  assert.equal(resolveTarget('refresh',165),165)
  assert.equal(resolveTarget('uncapped'),null)
  assert.equal(validTarget(1001),false)
  const series=new FrameSeries(6000,undefined,100)
  series.ingest('ProcessID,SwapChainAddress,msBetweenPresents',5)
  for(let i=0;i<150;i++)series.ingest('5,x,20',5)
  series.ingest('5,x,10',5)
  assert.deepEqual(series.summary()?.target,{budget:10,metSeconds:.01,percent:1000/3010,episodes:1,longestSeconds:3})
})
import {evidence} from '../src/rig/evidence.ts'
import type {LabRun} from '../src/rig/lab.ts'
const config={profileId:'sample',drivers:'1',goal:'competitive',duration:60,warmup:5,conditions:{version:'1'}} as LabConfig
function trial(i:number,optimized:boolean,fps=105):LabRun{
  return {id:String(i),at:i,config,status:'accepted',plan:optimized?{guid:'plan'}:null,restoration:optimized?'verified':'none',applied:optimized,
    frames:{average:optimized?fps:100,low1:90,p99:12,count:6000},samples:[]} as LabRun
}
const pairs=(fps=105)=>Array.from({length:6},(_,i)=>trial(i,i%2===1,fps))
test('evidence is independent of grants, needs unique pairs and expires',()=>{
  const score=(r:LabRun[])=>evidence(r,config,'plan',true,10).status
  assert.equal(score([]),'untested')
  assert.equal(score(pairs().slice(0,4)),'inconclusive')
  assert.equal(score(pairs().filter((r,i)=>i===0||r.plan)),'inconclusive')
  assert.equal(score(pairs()),'beneficial')
  assert.equal(score(pairs(90)),'performance regression')
  assert.equal(evidence(pairs(),config,'plan',false,10).status,'unsupported')
  assert.equal(evidence(pairs(),config,'plan').status,'requires revalidation')
  assert.equal(evidence(pairs(),{...config,drivers:'2'},'plan',true,10).status,'requires revalidation')
  assert.equal(score(pairs().map(r=>({...r,restoration:'conflict'}))),'inconclusive')
})
import {FrameGuard,validLimits} from '../src/rig/frameGuard.ts'
test('Frame Guard detects sustained drops against measured rolling history, correlates and recovers',()=>{
  assert.equal(validLimits({spike:0,drop:0,seconds:2}),false)
  const g=new FrameGuard()
  for(let i=1;i<=500;i++)g.add(10,i*10)
  for(let i=1;i<=150;i++)g.add(20,5000+i*20)
  assert.equal(g.summary().degraded,true)
  assert.equal(g.summary().baseline,100)
  g.add(80,8080)
  g.correlate([{at:8050,cpuPercent:75,memoryUsedBytes:null,memoryTotalBytes:null}])
  assert.equal(g.summary().events[1]?.sample?.cpuPercent,75)
  for(let i=1;i<=100;i++)g.add(10,8080+i*10)
  assert.equal(g.summary().degraded,false)
  for(let i=0;i<50;i++)g.add(90,50000+i*90)
  assert.equal(g.summary().events.length,40)
  assert.equal(g.summary().events.at(-1)?.sample,undefined)
})
import {receipt} from '../src/rig/receipt.ts'
test('receipt compares only eligible measurements and leaves missing power unknown',()=>{
  const data=receipt(evidence(pairs(),config,'plan',true,10))
  assert.deepEqual(data[0],{label:'Average FPS',base:100,test:105,difference:5})
  assert.equal(data.find(d=>d.label==='GPU watts')?.difference,null)
  assert.equal(receipt(evidence([],config,'plan'))[0]?.test,null)
})
import {rankActions} from '../src/rig/adaptive.ts'
test('ranking requires benefit, unmet objectives, fresh pressure and the same environment',()=>{
  const now=25000
  const profile={id:'sample',performanceGoal:'competitive',conditions:config.conditions} as const
  const context={...config,original:'a',source:'ac',displays:'primary',target:144}
  const input={profile:profile as never,plans:[{guid:'a',name:'Original',active:true},{guid:'plan',name:'High performance',active:false}],
    samples:Array.from({length:21},(_,i)=>({at:now-1000*i,cpuPercent:95,memoryUsedBytes:null,memoryTotalBytes:null})),
    now,config:context,achievement:65,runs:pairs().map(r=>({...r,config:context,plan:r.plan?{...r.plan,name:'High performance'}:null}))}
  assert.equal(rankActions(input)[0]?.plan.guid,'plan')
  assert.deepEqual(rankActions({...input,achievement:98}),[])
  assert.deepEqual(rankActions({...input,samples:[]}),[])
  assert.deepEqual(rankActions({...input,config:{...context,drivers:'changed'}}),[])
  assert.deepEqual(rankActions({...input,runs:[]}),[])
})
import {canTest,processorPolicy} from '../src/rig/planPolicy.ts'
test('processor bounds distinguish AC and battery and reject missing indexes',()=>{
  const output=['893dee8e-2bef-41e0-89c6-b55d0929964c','bc5038f7-23e0-4960-96da-33abaf5935ec'].map((guid,i)=>guid+' 0x00000000 0x00000064 0x00000001 0x00000064 '+(i?'0x00000064':'0x00000005')).join('\n')
  assert.deepEqual(processorPolicy(output,'battery'),{min:5,max:100})
  assert.deepEqual(processorPolicy(output,'ac'),{min:100,max:100})
  assert.equal(processorPolicy('','ac'),null)
  assert.equal(canTest('unknown','Balanced'),false)
  assert.equal(canTest('battery','Ultimate Performance'),false)
  assert.equal(canTest('ac','High performance'),true)
})
import {comparable} from '../src/rig/lab.ts'
test('comparison rejects changed game files, background work and GPU temperature drift',()=>{
  const a=trial(1,false),b=trial(2,true)
  b.config={...config,build:'patch 2',workloads:['Voice call']}
  const sample={at:1,cpuPercent:null,memoryUsedBytes:null,memoryTotalBytes:null}
  a.samples=[{...sample,gpuTemperatureC:60}]
  b.samples=[{...sample,gpuTemperatureC:72}]
  assert.deepEqual(comparable(a,b),['build','workloads','temperature drift'])
})
