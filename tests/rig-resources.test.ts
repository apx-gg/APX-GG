import test from 'node:test'
import assert from 'node:assert/strict'
import {Coordinator,LeasePool,defaults,preferences,profiles,type Inputs} from '../src/rig/resources.ts'
import {accumulate} from '../src/rig/receiptMetrics.ts'

const active:Inputs={visible:true,focused:true,minimized:false,game:false,battery:false,ram:45,route:'Rig',locks:{}}
test('all profile overrides are reversible and invalid persisted values fail to defaults',()=>{
 const c=new Coordinator()
 for(const preferred of profiles){
  c.prefs=preferences({preferred,automatic:false})
  assert.equal(c.evaluate({...active,game:true,battery:true},1).policy.profile,preferred)
 }
 c.prefs=preferences({preferred:'unsafe',interval:0,automatic:0})
 assert.deepEqual(c.prefs,defaults)
 assert.equal(c.evaluate(active,10,true).policy.profile,'Balanced')
})
test('sustained pressure, cooldown, hysteresis and lost focus do not flap profiles',()=>{
 const c=new Coordinator()
 c.evaluate({...active,cpu:90},0)
 assert.equal(c.evaluate({...active,cpu:80},4999).policy.profile,'Balanced')
 assert.equal(c.evaluate({...active,cpu:80},5000).policy.profile,'Low Resource')
 c.evaluate(active,6000)
 assert.equal(c.evaluate(active,12000).policy.profile,'Low Resource')
 assert.equal(c.evaluate(active,20000).policy.profile,'Balanced')
 assert.equal(c.evaluate({...active,battery:true},21000,true).policy.profile,'Battery Saver')
 assert.equal(c.evaluate({...active,minimized:true},22000,true).policy.optional,false)
 assert.equal(c.states.Rig,'Suspended')
})
test('protected workload ownership survives hidden gameplay, editor deferral and recovery',()=>{
 const c=new Coordinator()
 c.prefs.deferExports=true
 const game={...active,game:true,minimized:true,locks:{Voice:['call'],Studio:['audio','recording'],Replay:['buffer'],Telemetry:['Lab'],Recovery:['restore']}}
 const r=c.evaluate(game,0,true)
 assert.equal(r.policy.profile,'Gaming Priority')
 assert.equal(r.policy.deferExports,true)
 for(const key of ['Voice','Studio','Replay','Telemetry','Recovery'] as const)assert.equal(c.states[key],'Protected')
 assert.equal(r.protected.length,6)
 c.evaluate({...active,locks:{Recovery:['restore']}},10000,true)
 assert.equal(c.states.Voice,'Dormant')
 assert.equal(c.states.Recovery,'Protected')
 c.evaluate(active,20000)
 assert.equal(c.states.Recovery,'Dormant')
 assert.equal(c.states.Rig,'Active')
})
test('one shared worker, idempotent owner releases and failed startup can retry',()=>{
 let starts=0,stops=0
 const pool=new LeasePool(()=>{if(++starts===1)throw Error('unavailable')},()=>stops++)
 assert.throws(()=>pool.set('ui',true))
 assert.equal(pool.count,0)
 for(const key of ['ui','ui','monitor','lab','game'])pool.set(key,true)
 assert.equal(starts,2)
 for(const key of ['ui','monitor','ui','game'])pool.set(key,false)
 assert.equal(stops,0)
 assert.equal(pool.count,1)
 pool.clear();pool.clear()
 assert.equal(stops,1)
})
test('long navigation and receipt history stay bounded, repeat tree readings count once',()=>{
 const c=new Coordinator()
 for(let i=0;i<10000;i++)c.evaluate({...active,route:i%2?'Rig':'Editor'},i)
 const management=c.evaluate(active,10000)
 assert.equal(management.events.length,64)
 const tree={at:10000,cpu:1,bytes:1048576,count:2,workers:['Electron']}
 const s={management,at:10000,tree,cpuPercent:null,memoryUsedBytes:null,memoryTotalBytes:null}
 const r=accumulate(undefined,[s,{...s,at:11000}],[],9990)
 assert.equal(r.totals['Tree private MiB']?.n,1)
 assert.equal(r.totals['Tree CPU %']?.mean,1)
 assert.ok(r.management!.events.every(t=>t.at>=9990))
})

test('monitor and discovery leases transition independently of gameplay protection',()=>{
 const c=new Coordinator()
 c.stage('Telemetry','Loading',1)
 c.evaluate({...active,observing:true,discovering:true},2)
 assert.equal(c.states.Telemetry,'Active')
 assert.equal(c.states['Game discovery'],'Active')
 c.evaluate({...active,discovering:true,game:true,locks:{Telemetry:['game']}},3)
 assert.equal(c.states.Telemetry,'Protected')
 assert.equal(c.states['Game discovery'],'Suspended')
 c.evaluate(active,4)
 assert.equal(c.states.Telemetry,'Dormant')
 c.stage('Telemetry','Error',5)
 c.evaluate(active,6)
 assert.equal(c.states.Telemetry,'Error')
 c.evaluate({...active,observing:true},7)
 assert.equal(c.states.Telemetry,'Active')
})
test('automatic game control needs dwell, handles release and preserves user override',()=>{
 const c=new Coordinator()
 c.evaluate({...active,game:true},0)
 assert.equal(c.evaluate({...active,game:true},4999).policy.profile,'Balanced')
 assert.equal(c.evaluate({...active,game:true},5000).policy.profile,'Gaming Priority')
 c.evaluate(active,6000)
 assert.equal(c.evaluate(active,20000).policy.profile,'Balanced')
 c.prefs=preferences({automatic:false,preferred:'Full Experience',refresh:false})
 const report=c.evaluate({...active,game:true},21000)
 assert.equal(report.policy.profile,'Full Experience')
 assert.equal(report.policy.optional,false)
})
