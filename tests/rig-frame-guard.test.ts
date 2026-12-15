import test from 'node:test'
import assert from 'node:assert/strict'
import {parseWindowsCounterValues} from '../src/rig/windowsTelemetry.ts'
import {shouldNotify,FrameGuard,defaults,guardDefaults,guardMessage,factors,validGuard} from '../src/rig/frameGuard.ts'
import {FrameSeries} from '../src/rig/boostMetrics.ts'
import {RigGameBoostCoordinator} from '../src/rig/gameBoost.ts'
import {evaluateObjective} from '../src/rig/targets.ts'
import {validateRigDashboardPreferencePatch,normalizeRigDashboardPreferences} from '../src/rig/dashboard.ts'

function setup(){
  const g=new FrameGuard(defaults,1000/60)
  let at=0
  function add(ms:number,n=1){for(let i=0;i<n;i++)g.add(ms,at+=ms)}
  add(10,500)
  return {g,add}
}
test('guard separates isolated peaks from alternating microstutters and sustained changes',()=>{
  const {g,add}=setup()
  add(80);add(10)
  for(let i=0;i<3;i++){add(18);add(10)}
  assert.deepEqual(g.summary().events.map(e=>e.kind),['stutter','microstutter'])
  assert.equal(g.summary().degraded,false)
  assert.equal(g.summary().events[0]?.delta,70)
  assert.match(guardMessage(g.summary(),5200),/Occasional/)
  const other=setup()
  other.g.applied(5000);other.add(20,250)
  const [event]=other.g.summary().events
  assert.equal(event?.afterPlan,true)
  assert.equal(event?.duration,5000)
  assert.equal(other.g.summary().points.at(-1)?.met,0)
  other.add(10,100)
  assert.equal(other.g.summary().degraded,false)
})
test('guard uses nearest observations, expires individual stale sources and keeps unknowns unavailable',()=>{
  const {g,add}=setup()
  add(90)
  const s={at:5000,cpuPercent:30,cpuCorePercent:[99],gpuPercent:100,gpuAt:1000,memoryTotalBytes:null,memoryUsedBytes:null}
  g.correlate([{...s,at:2000}])
  assert.equal(g.summary().events[0]?.sample,undefined)
  g.correlate([s,{...s,at:5100}])
  const sample=g.summary().events[0]?.sample
  assert.equal(sample?.at,5100)
  assert.equal(sample?.gpuPercent,null)
  assert.deepEqual(factors(sample),['CPU limitation'])
  assert.deepEqual(factors(),[])
})
test('bounded timeline, sensitivity, severity, persistence and silent defaults',()=>{
  const {g,add}=setup()
  assert.ok(guardDefaults.silent)
  const prefs={...guardDefaults,sensitivity:80,retention:10}
  assert.deepEqual(normalizeRigDashboardPreferences({rigGuard:prefs}).rigGuard,prefs)
  assert.throws(()=>validateRigDashboardPreferencePatch({rigGuard:{...prefs,retention:10000}}))
  assert.equal(validGuard({...prefs,links:Array(61).fill({run:'a',session:'b'})}),false)
  g.configure(defaults,prefs);add(45)
  assert.equal(g.summary().total,1)
  g.configure(defaults,{...prefs,minimum:3});add(75)
  assert.equal(g.summary().total,1)
  for(let i=0;i<200;i++){add(10,100);add(120)}
  const snap=g.summary()
  assert.equal(snap.points.length,120)
  assert.equal(snap.events.length,10)
  const c=new RigGameBoostCoordinator()
  c.restorePersisted(JSON.parse(JSON.stringify([{id:'x',profileId:'g',gameName:'game',executables:['x'],pids:[1],startedAt:1,appliedActions:[],state:'monitoring',report:{frames:{guard:snap}}}])))
  assert.equal(c.snapshot().sessions[0]?.report?.frames?.guard?.events.length,10)
})
test('alerts require fresh distinct events, explicit opt-in and elapsed cooldown',()=>{
  const {g,add}=setup()
  add(10,12000);add(80)
  const snap=g.summary(),opt={...guardDefaults,silent:false}
  assert.ok(shouldNotify(snap,0,opt,0,125100))
  assert.ok(!shouldNotify(snap,0,guardDefaults,0,125100))
  assert.ok(!shouldNotify(snap,1,opt,0,125100))
  assert.ok(!shouldNotify(snap,0,opt,125000,125100))
  assert.ok(!shouldNotify(snap,0,opt,0,130000))
})
test('Windows frequency is optional and must be positive',()=>{
  const frequency=(value:number)=>parseWindowsCounterValues({sampledAt:1,counters:[{path:'\\\\HOST\\Processor Information(_Total)\\Processor Frequency',value}]}).cpuClockMHz
  assert.equal(frequency(3801),3801)
  assert.equal(frequency(0),null)
})
test('changing target preserves the timeline and separates target windows',()=>{
  const s=new FrameSeries(6000,undefined,60,defaults)
  s.retarget(60,60)
  s.ingest('ProcessID,SwapChainAddress,TimeInSeconds,MsBetweenPresents',1)
  s.ingest('1,a,0.08,80',1)
  s.retarget(120,120)
  s.ingest('1,a,0.09,10',1)
  const f=s.summary()!
  assert.equal(f.guard?.events[0]?.objective,60)
  assert.equal(f.target?.budget,1000/120)
  assert.equal(f.rolling.count,1)
})
test('invalid timing, focus loss and discontinuities cannot sustain a diagnosis',()=>{
  const series=new FrameSeries(6000,undefined,60,defaults,10)
  series.ingest('ProcessID,SwapChainAddress,TimeInSeconds,MsBetweenPresents',1)
  for(let i=1;i<=500;i++)series.ingest('1,a,'+i/100+',10',1)
  const before=series.summary()!
  assert.equal(before.coveragePercent,50)
  assert.equal(before.guard?.baseline,100)
  assert.equal(evaluateObjective({target:'refresh',frames:before}).budgetMs,1000/60)
  series.ingest('1,a,,80',1)
  series.ingest('1,a,9,4000',1)
  series.setForeground(false)
  series.ingest('1,a,9.2,200',1)
  const f=series.summary()!
  assert.equal(f.count,500)
  assert.equal(f.guard?.total,0)
  assert.match(guardMessage(f.guard),/Insufficient/)
  assert.equal(f.current,null)
  series.configureGuard(defaults,{...guardDefaults,enabled:false})
  assert.equal(series.summary()?.guard,undefined)
})
