import test from 'node:test'
import assert from 'node:assert/strict'
import {memorySlice,SliceWorker,cpuGroup} from '../electron/studio/StabilityWorker.ts'
import {initial,safety,type Run} from '../src/rig/stability.ts'
import {sensors,compatibility,sequence} from '../src/rig/stabilitySensors.ts'
import {ComputeSession,gpuSlice,verifyWords} from '../src/rig/stabilityCompute.ts'
import {setTimeout as delay} from 'node:timers/promises'

const d={key:'fixture',cpu:'AMD Ryzen 7 5800X 8-Core Processor',drivers:['Fixture GPU'],plan:'Fixture',memory:16e9,source:'ac'}
const s={at:10000,cpuPercent:30,memoryUsedBytes:3e9,memoryTotalBytes:16e9,windowsAt:10000,windowsInterval:1000,
 nvidiaAt:9990,gpuName:'Fixture GPU',gpuTemperatureC:60,gpuPowerWatts:45,gpuTemperatureLimitC:85,gpuLimitWatts:90,
 pageReads:0,commitPercent:25,cpuClockMHz:4500}
const mem={...initial,mode:'Memory integrity'} as const
const envelope={at:10000,temperature:55,limit:80,power:41,watts:60,throttled:false}
test('provider freshness, interval, exact model and no substitutions',()=>{
 const rows=sensors(d,s,10000)
 const get=(name:string)=>rows.find(r=>r.name===name)!
 assert.equal(get('Package temperature').value,null)
 assert.equal(get('Package power').value,null)
 assert.equal(get('Effective clocks').value,null)
 assert.equal(get('Reported clock').interval,1000)
 assert.equal(get('Tjmax').value,90)
 assert.equal(get('GPU temperature').status,'Reported')
 assert.equal(sensors({...d,cpu:'Ryzen 7 5800X3D'},s,10000).find(r=>r.name==='Tjmax')?.value,null)
 assert.equal(sensors(d,s,14000).find(r=>r.name==='GPU temperature')?.status,'Stale')
 assert.equal(sensors(d,{...s,gpuName:undefined},10000).find(r=>r.name==='GPU power')?.value,null)
})
test('preflight report locks stress modes even with plausible measurements',()=>{
 const report=compatibility(initial,d,s,10000,[],[])
 for(const row of report.workloads)assert.equal(row.blocked.length===0,['Idle baseline','Recovery monitoring'].includes(row.mode))
 const gpu={...initial,mode:'GPU'} as const
 assert.ok(safety({...s,gpuPowerWatts:91},gpu,10000))
 assert.ok(safety({...s,nvidiaAt:0},gpu,10000))
 assert.ok(safety({...s,gpuTemperatureC:85},gpu,10000))
})
test('sequence excludes simulated, stale, conflicting and failed evidence',()=>{
 const baseline={config:initial,device:d,end:9999,result:'Completed without detected errors',origin:'Physical'} as Run
 const short={...baseline,config:mem,passes:1}
 const longer={...mem,seconds:60}
 assert.deepEqual(sequence(mem,d.key,[baseline],10000),[])
 assert.ok(sequence(longer,d.key,[baseline],10000).length)
 assert.deepEqual(sequence(longer,d.key,[short,baseline],10000),[])
 for(const r of [{...baseline,end:0},{...baseline,origin:'Simulated' as const},{...baseline,device:{...d,key:'changed'}}])
  assert.ok(sequence(mem,d.key,[r],10000).length)
 assert.ok(sequence(mem,d.key,[{...short,result:'Safety termination'},baseline],10000).length)
})
test('all four patterns detect single-bit corruption, including partial final chunks',()=>{
 const a=new Uint32Array(32771)
 for(let pass=0;pass<4;pass++){
  for(const checking of [false,true]){
   assert.equal(memorySlice(a,0,pass,checking),32768)
   assert.equal(memorySlice(a,32768,pass,checking),a.length)
  }
  a[32770]^=1
  assert.throws(()=>memorySlice(a,32768,pass,true),/mismatch/)
 }
})
test('development worker release and synthetic lost heartbeat',async()=>{
 const w=new SliceWorker(false,1,2000)
 try{
  const native=(w as any).worker
  w.tick();(w as any).sent=performance.now()-2000;w.tick()
  assert.match(w.error!,/heartbeat/)
  await Promise.all([w.stop(),w.stop()])
  assert.equal(native.threadId,-1)
 }finally{await w.stop()}
})
test('simulated thermal, telemetry, driver and protected workload stops release once',async()=>{
 for(const fault of [undefined,{...envelope,at:1},{...envelope,temperature:80},{...envelope,power:60},{...envelope,throttled:true},'Driver reset','Recording']){
  let releases=0
  const session=new ComputeSession({passes:0,tick(){assert.fail()},async stop(){releases++}},10000,100,3000)
  if(typeof fault==='string')await session.tick(10001,envelope,fault)
  else await session.tick(10001,fault)
  assert.equal(session.phase,'Stopped');await session.cancel();assert.equal(releases,1)
 }
})
test('bounded CPU group stops at deadline and needs recovery supervision',async()=>{
 const w=cpuGroup(2,1,2000)
 const control=new ComputeSession(w,10000,100,3000)
 try{
  await control.tick(10001,envelope)
  for(let i=0;i<100&&!w.passes;i++)await delay(10)
  assert.ok(w.passes)
  await control.tick(10100,envelope)
  assert.equal(control.phase,'Cooldown')
  await control.tick(13100,{...envelope,at:13100})
  assert.equal(control.phase,'Completed')
 }finally{await w.stop()}
})
test('fixture GPU readback verifies all words and releases both buffers on mismatch',async()=>{
 for(const corrupt of [false,true]){
  let released=0,groups=0
  const data=Uint32Array.from({length:256},(_,i)=>((i^3)*1664525+1013904223)>>>0)
  if(corrupt)data[20]++
  const device={createBuffer:()=>({destroy(){released++},async mapAsync(){},getMappedRange:()=>data.buffer,unmap(){}}),
   createShaderModule:()=>({}),createComputePipeline:()=>({getBindGroupLayout(){}}),createBindGroup(){},
   createCommandEncoder:()=>({beginComputePass:()=>({setPipeline(){},setBindGroup(){},dispatchWorkgroups(n:number){groups=n},end(){}}),copyBufferToBuffer(){},finish(){}}),
   queue:{submit(){}}}
  const task=gpuSlice(device as any,3,3)
  if(corrupt)await assert.rejects(task,/mismatch/)
  else await task
  assert.equal(groups,4);assert.equal(released,2)
 }
 assert.equal(verifyWords(new Uint32Array(2),64,0),false)
 await assert.rejects(gpuSlice({} as any,4,0),/permit/)
})


test('dedicated GPU worker cancellation during simulated adapter request prevents device creation',async()=>{
 const {Worker}=await import('node:worker_threads')
 const url=new URL('../src/rig/stabilityGPU.worker.ts',import.meta.url).href
 const script=`
 import {parentPort} from 'node:worker_threads'
 globalThis.self=globalThis
 globalThis.postMessage=v=>parentPort.postMessage(v)
 globalThis.close=()=>parentPort.close()
 Object.defineProperty(globalThis,'navigator',{value:{gpu:{requestAdapter(){
  postMessage('requested')
  return new Promise(resolve=>setTimeout(()=>resolve({info:{vendor:'fixture'},requestDevice(){throw Error('unexpected device')}}),40))
 }}}})
 await import(${JSON.stringify(url)})
 parentPort.on('message',data=>self.onmessage({data}))
 `
 const w=new Worker(new URL('data:text/javascript,'+encodeURIComponent(script)))
 try{
  const messages:unknown[]=[]
  const done=new Promise((resolve,reject)=>{
   w.once('error',reject);w.once('exit',resolve)
   w.on('message',m=>{messages.push(m);if(m==='requested')w.postMessage({kind:'stop'})})
  })
  w.postMessage({kind:'permit',vendor:'fixture',intensity:1})
  assert.equal(await done,0)
  assert.deepEqual(messages,['requested',{reason:'Cancelled'}])
 }finally{await w.terminate()}
})
