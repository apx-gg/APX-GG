import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fingerprint,adapters,VendorAdapter,RigTuning} from '../electron/studio/RigTuning.ts'
import {ids,blockers,compatible,kinds,readings,validValue,validateProfile,transition,type Transaction,type Checks} from '../src/rig/tuning.ts'
import {registry} from '../src/rig/decision.ts'
import {parseNvidiaSmiLine,parseWindowsCounterValues} from '../src/rig/windowsTelemetry.ts'
import {pressure} from '../src/rig/boostMetrics.ts'

const system:any={cpuModel:'AMD Example',gpuAdapters:[{name:'NVIDIA Example',driver:'1'}],memoryTotalBytes:100,hardwareDetails:{memoryModules:[{capacityBytes:100,configuredSpeedMHz:123}]}}
const inspect={kind:'inspect'} as const
const range={min:1,max:3,step:1,source:'simulated unitless fixture'}
const c:Checks={id:'gpu.adjustClock',status:'Supported writable',identity:'a',expected:'a',original:1,requested:2,range,conflict:'clear',
 sensorAt:10,maxAge:5,temperature:1,vendorCeiling:2,ownerFree:true,emergency:false,cancelled:false,restorable:true}
c.authorization=JSON.stringify([c.id,'a',1,2,range])
const tx:Transaction={id:'fixture',phase:'review',at:10,checks:c}
async function fixture(t:any){
 const root=await mkdtemp(join(process.cwd(),'.tuning-test-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 return {root,store:new RigTuning(root)}
}
test('vendor adapter init is idempotent, bounded and releases pending probes',async()=>{
 let count=0
 const adapter=new VendorAdapter(async()=>{count++;return true})
 const read=()=>adapter.initialize('test','file',true,true)
 assert.equal((await Promise.all([read(),read()]))[0]?.status,'Detected')
 assert.equal(count,1)
 adapter.shutdown();await read();assert.equal(count,2);adapter.shutdown()
 const stuck=new VendorAdapter(()=>new Promise(()=>{}),10)
 const result=stuck.initialize('test','file',true,true)
 stuck.shutdown()
 assert.equal((await result).status,'Unavailable')
 assert.equal((await stuck.initialize('test','file',true,true)).status,'Error')
 stuck.shutdown()
})
test('missing, inaccessible, failing or unsupported providers do not create capabilities',async()=>{
 for(const [code,status] of [['ENOENT','Missing'],['EACCES','Denied'],['OTHER','Error']]){
  const info=await adapters(system,async()=>{throw {code}})
  assert.equal(info[0]?.status,status)
  assert.equal(info[2]?.status,'Not applicable')
 }
 assert.equal((await adapters({...system,gpuAdapters:[{name:'NVIDIA Test',driver:null}]},async()=>true))[0]?.status,'Unavailable')
 assert.ok(readings(system,0).every(v=>v.status!=='Supported writable'))
 assert.ok(ids.every(id=>!registry.has(id)))
})
test('per-adapter NVIDIA readings, signed margin, missing sensors and stale data',()=>{
 const n=parseNvidiaSmiLine('NVIDIA Test, 0, gpu-x, pci, 6, 2, 4, 0, 0, 43, -1, Active, Not Active, Active, Active, 876, 65, 234, 105, 0, 90, 110, 100')!
 assert.equal(n.temperatureLimitC,null)
 assert.equal(n.marginC,-1)
 assert.equal(n.limitWatts,105)
 const t={nvidiaAdapters:[{...n,observedAt:10}],nvidiaSmiAvailable:true}
 const data=(now:number)=>readings({...system,rigTelemetry:t},0,now)
 assert.equal(data(12).find(r=>r.id==='gpu.range')?.value,'90–110 W · driver data only')
 assert.equal(data(12).find(r=>r.id==='gpu.fan')?.value,'0%')
 assert.equal(data(12).find(r=>r.id==='gpu.memory')?.value,'234 MHz')
 assert.ok(!data(6000).find(r=>r.id==='gpu.clock')?.value)
 assert.ok(!data(1).find(r=>r.id==='gpu.clock')?.value)
 assert.ok(pressure([{at:10,gpuThermalMarginC:-1} as any],11).suspected.includes('thermal pressure'))
})
test('reported processor counters do not become effective clocks',()=>{
 const m=parseWindowsCounterValues({sampledAt:20,counters:[{path:'\\Processor Information(0,0)\\Processor Frequency',value:3000}]})
 const r=readings({...system,rigTelemetry:{...m,windowsAt:20,windowsCountersAvailable:true}},0,25)
 assert.equal(r.find(v=>v.id==='cpu.frequency')?.value,'0,0 · 3000 MHz')
 assert.equal(r.find(v=>v.id==='cpu.effective')?.value,undefined)
})
test('fail closed on invalid ranges, identity, approval, pressure and missing telemetry',()=>{
 for(const r of [{max:1},{min:4},{step:0},{step:NaN},{source:''}])assert.equal(validValue(2,{...range,...r}),false)
 for(const n of [0,4,1.1,Infinity,NaN])assert.equal(validValue(n,range),false)
 assert.deepEqual(blockers(c,11),[])
 for(const bad of [{expected:'b'},{id:'ram.xmp'},{status:'Unknown'},{temperature:null},{sensorAt:12},{sensorAt:1},{temperature:2},
  {vendorCeiling:null},{authorization:''},{requested:3},{conflict:'unknown'},{ownerFree:false},{restorable:false},{cancelled:true},{emergency:true}]){
  assert.ok(blockers({...c,...bad} as Checks,11).length)
 }
 assert.equal(transition(tx,'cancel',11).phase,'cancelled')
 assert.equal(transition({...tx,phase:'applying'},'verify',11,3,'a').phase,'recovery')
 assert.equal(transition({...tx,phase:'restoring'},'confirm',11,3,'a').phase,'conflict')
})
test('intent-only profiles persist, reject arbitrary proposals and require review after driver or hardware changes',async t=>{
 const {store,root}=await fixture(t)
 const expected=fingerprint(system).key
 for(const type of kinds)await store.command({kind:'save',expected,type,name:type},system,false)
 const next=new RigTuning(root);await next.initialize()
 const view=await next.command(inspect,system,false)
 assert.equal(view.archive.profiles.length,5)
 const p=view.archive.profiles[0]!
 assert.ok(compatible(p,view.hardware))
 assert.ok(!compatible(p,fingerprint({...system,cpuModel:'different'})))
 assert.ok(!compatible(p,fingerprint({...system,gpuAdapters:[{name:'NVIDIA Example',driver:'2'}]})))
 assert.ok(!validateProfile({...p,settings:{'ram.xmp':2}}))
 assert.ok(!validateProfile({...p,settings:{'gpu.adjustClock':2}}))
 await assert.rejects(next.command({kind:'save',expected,type:'Custom',name:'x',settings:{unsafe:1}} as any,system,false))
 await assert.rejects(next.command({kind:'apply'} as any,system,false))
})
test('simulated authorization, write observation, interruption, restoration and persistent recovery',async t=>{
 const {store,root}=await fixture(t)
 await store.checkpoint(tx)
 await assert.rejects(store.advance('fixture','approve',11,1,'a',true))
 assert.equal(await store.advance('fixture','approve',11,1,'a',false),'authorized')
 assert.equal(await store.advance('fixture','begin',12,1,'a',false),'applying')
 assert.equal(await store.advance('fixture','verify',13,2,'a',false),'verified')
 const second=new RigTuning(root);await second.initialize()
 assert.ok(second.pending)
 assert.equal((await second.command(inspect,system,false)).archive.transactions[0]?.phase,'recovery')
 await second.command({kind:'disable'},system,true)
 await assert.rejects(second.command({kind:'reset'},system,false))
 assert.equal(await second.advance('fixture','restore',20,2,'a',false),'restoring')
 assert.equal(await second.advance('fixture','confirm',21,1,'a',false),'restored')
 const third=new RigTuning(root);await third.initialize()
 assert.equal(third.pending,false)
 assert.ok((await third.command(inspect,system,false)).archive.disabled)
})
test('emergency disable, cancellation and external conflict never trigger writes',async t=>{
 const {store}=await fixture(t)
 await store.checkpoint(tx)
 assert.equal((await store.command({kind:'cancel'},system,true)).archive.transactions[0]?.phase,'cancelled')
 await store.command({kind:'disable'},system,false)
 await assert.rejects(store.checkpoint({...tx,id:'other'}))
 assert.equal(transition({...tx,phase:'verified'},'restore',13,3,'a').phase,'conflict')
 assert.equal(transition({...tx,phase:'verified'},'restore',13,2,'other').phase,'conflict')
})
test('unknown journal version is preserved and locked without crashing startup',async t=>{
 const {store,root}=await fixture(t)
 await writeFile(join(root,'rig-tuning-v1.json'),'{"version":9}')
 await store.initialize()
 assert.ok(store.unavailable)
 await assert.rejects(store.command(inspect,system,false))
})

