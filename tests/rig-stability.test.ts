import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {RigStability} from '../electron/studio/RigStability.ts'
import {SliceWorker,cpuGroup} from '../electron/studio/StabilityWorker.ts'
import {initial,validate,safety,gate,incident,duration,classify,sanitized,type Incident} from '../src/rig/stability.ts'
const sample=(at=Date.now())=>({at,cpuPercent:5,memoryUsedBytes:1e9,memoryTotalBytes:16*2**30,windowsAt:at,pageReads:0,commitPercent:25})
const device={key:'secret-key',plan:'Balanced',memory:16*2**30,cpu:'Fixture',drivers:['Fixture GPU'],source:'ac'}
const start={kind:'start',config:initial} as const
async function setup(t:TestContext){
 const root=await mkdtemp(join(process.cwd(),'.stability-test-'))
 const env={approved:true,active:false,blocked:[] as string[],device,events:[] as Incident[],sample:sample()}
 const api={active:(x:boolean)=>{env.active=x},device:async()=>env.device,confirm:async()=>env.approved,
 conflicts:()=>env.blocked,sample:()=>env.sample,events:async()=>env.events,profiles:()=>[],receipts:()=>{}}
 const svc=new RigStability(root,api)
 t.after(async()=>{await svc.stop();await rm(root,{recursive:true,force:true})})
 return {svc,env,api,root,file:join(root,'rig-stability-v1.json')}
}
test('limits, unavailable modes and critical safety readings',()=>{
 for(const patch of [{seconds:301},{warmup:0},{cooldown:0},{threads:3},{intensity:0},{seconds:16}])assert.throws(()=>validate({...initial,...patch}))
 const s=sample(),m={...initial,mode:'Memory integrity'} as const
 assert.deepEqual(gate(m,device,s,s.at,[]),[])
 for(const mode of ['CPU','GPU','Combined'] as const)assert.ok(gate({...initial,mode},device,s,s.at,[]).length)
 for(const patch of [{at:0},{windowsAt:0},{pageReads:2},{commitPercent:92},{memoryTotalBytes:2e9},{thermalThrottle:true},{gpuTemperatureC:92,gpuTemperatureLimitC:90}])assert.ok(safety({...s,...patch},m,s.at))
 assert.ok(safety(undefined,m,s.at))
 for(const patch of [{source:'battery'},{key:''},{drivers:[]}])assert.ok(gate(m,{...device,...patch},s,s.at,[]).length)
})
test('bounded CPU development permits and pattern readback release their workers',async()=>{
 assert.throws(()=>cpuGroup(3,1,100))
 assert.throws(()=>new SliceWorker(false,4,10))
 for(const w of [cpuGroup(2,1,2500),new SliceWorker(false,1,2500)]){
  try{
   for(let i=0;i<100&&!w.passes;i++){w.tick();await delay(10)}
   assert.equal(w.error,undefined);assert.ok(w.passes)
  }finally{await w.stop()}
  const n=w.passes;w.tick();assert.equal(w.passes,n)
 }
})
test('unavailable Windows logs block all compatibility entries before approval',async t=>{
 const {svc,api}=await setup(t)
 api.events=async()=>{throw Error('Denied')}
 const state=await svc.command(start)
 assert.equal(state.live,undefined)
 assert.ok(state.verification!.workloads.every(w=>w.blocked.includes('Windows event visibility unavailable')))
})
test('unexpected exit and independent deadline',async()=>{
 const w=new SliceWorker(false,1,3000)
 await (w as any).worker.terminate()
 assert.match(w.error!,/exit/);await w.stop()
 const z=new SliceWorker(false,1,10)
 await delay(40);z.tick();assert.equal((z as any).sent,0);await z.stop()
})
test('protected workloads, denied consent and changed profile during approval',async t=>{
 const {svc,env,api}=await setup(t)
 env.blocked=['Voice'];assert.deepEqual((await svc.command(start)).blocked,['Voice'])
 env.blocked=[];env.approved=false;assert.equal((await svc.command(start)).live,undefined)
 api.confirm=async()=>{env.device={...device,key:'changed'};return true}
 assert.match((await svc.command(start)).blocked.join(),/changed/)
 assert.equal(env.active,false)
})
test('cancellation, restart, privacy, deletion and interrupted checkpoint',async t=>{
 const {svc,env,api,file,root}=await setup(t)
 const r=(await svc.command(start)).live!
 assert.ok(env.active);await assert.rejects(svc.command(start))
 const checkpoint=await readFile(file)
 await svc.stop();assert.equal(env.active,false)
 const restored=new RigStability(root,api);await restored.initialize()
 assert.equal(restored.view().history[0].result,'User cancelled')
 assert.ok(!sanitized(r).includes(device.key))
 await restored.command({kind:'delete',id:r.id})
 for(const path of [file,file+'.bak'])assert.equal(JSON.parse(await readFile(path,'utf8')).records.length,0)
 await writeFile(file,checkpoint)
 await restored.initialize()
 assert.equal(restored.view().history[0].result,'Interrupted');assert.equal(restored.busy,false)
})
test('mid-run conflict and missing data stop supervision',async t=>{
 const {svc,env}=await setup(t)
 for(const missing of [false,true]){
  await svc.command(start)
  if(missing)env.sample=sample(0);else env.blocked=['Recording']
  ;(svc as any).tick();await svc.stop()
  assert.equal(svc.view().history[0].result,missing?'Insufficient telemetry':'Safety termination')
  env.blocked=[]
 }
})
test('time window filters system incidents and does not infer causality',async t=>{
 const {svc,env}=await setup(t)
 const r=(await svc.command(start)).live!
 env.events=[incident('Display',4101,r.start)!,incident('Application Error',1000,r.start-1)!]
 await svc.stop()
 assert.equal(r.events.length,1);assert.equal(r.events[0].id,4101)
 assert.match(incident('Microsoft-Windows-WHEA-Logger',19,1)!.kind,/corrected/)
 assert.equal(incident('Other',19,1),undefined)
 assert.equal(classify({...r,result:undefined,events:[{at:1,kind:'Memory mismatch'}]}),'Errors detected')
})
test('simulated monotonic deadline, coverage and identity invalidation',async t=>{
 const {svc,env}=await setup(t)
 for(const changed of [false,true]){
  const r=(await svc.command(start)).live!,ms=duration(initial)*1000+100
  r.start=Date.now()-ms
  r.points=Array.from({length:duration(initial)},(_,i)=>sample(r.start+i*1000))
  if(changed)env.device={...device,key:'other'}
  ;(svc as any).origin=performance.now()-ms
  ;(svc as any).tick();await svc.stop()
  assert.equal(r.result,changed?'Inconclusive':'Completed without detected errors')
  assert.equal(env.active,false)
 }
})
