import test from 'node:test'
import assert from 'node:assert/strict'
import {RigAdaptiveService} from '../electron/studio/RigAdaptiveService.ts'
import {appendDecision,evaluateActions,liveBlock,permitted,registry,grantLifetime,type Decision} from '../src/rig/decision.ts'
import {createOptimizationMemoryRecord} from '../src/rig/optimizationMemory.ts'
import {FrameSeries} from '../src/rig/boostMetrics.ts'
import {gameReceipt} from '../src/rig/performanceReceipt.ts'
import type {LabConfig,LabRun} from '../src/rig/lab.ts'
import type {RigGameSession} from '../src/rig/gameBoost.ts'

function setup(){
  const now=Date.now()
  const conditions={version:'1',scenario:'route',graphics:'high',cap:'off'}
  const profile={id:'game',name:'Demo',executableNames:['demo'],autoBoostApproved:true,collectFrames:true,
    performanceGoal:'competitive' as const,preset:'competitive' as const,conditions,target:144}
  const plans=[{guid:'a',name:'Balanced',active:true},{guid:'b',name:'High performance',active:false}]
  const config:LabConfig={game:profile.name,profileId:profile.id,conditions,goal:'competitive',executables:['demo'],cpu:'cpu',memory:100,source:'ac',
    original:'a',build:'1',target:144,objective:144,targetDisplayId:'m',windows:'11',settings:'[]',displays:'[]',drivers:'[]',workloads:[],
    hardwareFingerprint:{gpus:[{name:'gpu',driver:'d',dedicatedVramBytes:10}],displays:[{id:'m',label:'Primary',width:1920,height:1080,refreshRate:144}]},
    policies:plans.map(p=>({...p,cpu:null,digest:'policy'})),duration:30,warmup:5}
  function capture(fps:number){
    const f=new FrameSeries(6000,undefined,144,undefined,30)
    f.ingest('ProcessID,SwapChainAddress,msBetweenPresents',1)
    for(let i=0;i<fps*30;i++)f.ingest('1,x,'+1000/fps,1)
    return f.summary()!
  }
  const base=capture(100),optimized=capture(110)
  const runs:LabRun[]=Array.from({length:6},(_,i)=>({id:String(i),config,at:now-10000+i*1000,pid:1,status:'accepted',
    plan:i%2?plans[1]!:null,applied:!!(i%2),restoration:i%2?'verified':'none',samples:[],frames:i%2?optimized:base}))
  const memory=[createOptimizationMemoryRecord(runs,runs[5]!,now)!]
  const samples=Array.from({length:24},(_,i)=>({at:now-(23-i)*1000,cpuPercent:94,gpuPercent:40,memoryUsedBytes:30,memoryTotalBytes:100}))
  const session:RigGameSession={profileId:'game',gameName:'Demo',id:'s',pids:[1],executables:['demo'],startedAt:now-35000,endedAt:null,
    state:'monitoring',autoApproved:true,appliedActions:[],restoreStatus:'not-needed',report:{lastSeen:now,frames:base,
      objective:{target:144,refreshRate:144,displayId:'m',displayName:'Primary',displayResolution:'single-display'}}}
  const input={runs,config,profile,memory,samples,plans,achievement:0,platform:'win32',now}
  let occupied=false,pending=false,workloads:string[]=[]
  const providers={platform:'win32',runs:()=>runs,memory:()=>({schemaVersion:1 as const,records:memory,updatedAt:now}),
    context:async()=>({plans,config}),occupied:()=>occupied,pending:async()=>pending,workloads:()=>workloads}
  const engine=new RigAdaptiveService(providers)
  let history:Decision[]=[]
  const evaluate=()=>engine.evaluate(profile,()=>({session,samples}),d=>{
    history=appendDecision(history,{...d,mode:engine.mode,at:now,authorized:false})
    session.report!.decisions=history
  })
  return {engine,input,session,evaluate,history:()=>history,block:()=>occupied=true,conflict:()=>pending=true,voice:()=>workloads=['Voice call']}
}
test('single-index trials require matching fingerprint, power source and controlled evidence',()=>{
 const {input}=setup()
 const trial={guid:'b',name:'APX trial ac min 5 to 10',setting:'min' as const,source:'ac' as const,original:'a',value:10,before:5,digest:'digest',baseDigest:'original'}
 Object.assign(input.plans[1]!,{trial,name:trial.name})
 input.config.processorTrials=[trial]
 input.config.policies![1]!.name=trial.name
 assert.equal(evaluateActions(input).candidate,undefined)
 input.memory=[createOptimizationMemoryRecord(input.runs,input.runs[5]!,input.now)!]
 const candidate=evaluateActions(input).candidate
 assert.ok(candidate?.scope.includes('windows:processor-min'))
 assert.equal(evaluateActions({...input,config:{...input.config,source:'battery'}}).candidate,undefined)
 assert.equal(evaluateActions({...input,config:{...input.config,processorTrials:[{...trial,digest:'other'}]}}).candidate,undefined)
})

test('registry and deterministic matching require actual beneficial Memory and reviewed controlled pairs',()=>{
  const {input}=setup()
  assert.deepEqual([...registry.values()].filter(a=>a.automatic).map(a=>a.id),['windows:power-plan',...['min','max','boost','epp'].map(k=>'windows:processor-'+k)])
  const result=evaluateActions(input)
  assert.equal(result.candidate?.plan.guid,'b',JSON.stringify(result.rejected))
  assert.equal(result.runs.length,6)
  assert.deepEqual(evaluateActions(input),result)
  assert.equal(evaluateActions({...input,platform:'linux'}).candidate,undefined)
  assert.equal(evaluateActions({...input,memory:[]}).candidate,undefined)
  assert.equal(evaluateActions({...input,achievement:100}).candidate,undefined)
  assert.equal(evaluateActions({...input,runs:input.runs.slice(0,4)}).candidate,undefined)
  assert.equal(evaluateActions({...input,now:input.now+grantLifetime+1}).candidate,undefined)
  assert.equal(evaluateActions({...input,config:{...input.config,drivers:'new'}}).candidate,undefined)
  assert.equal(evaluateActions({...input,config:{...input.config,build:'new'}}).candidate,undefined)
  const record=input.memory[0]!
  assert.match(evaluateActions({...input,memory:[{...record,classification:'performance regression'}]}).reason,/regression/)
  assert.equal(evaluateActions({...input,memory:[{...record,classification:'requires revalidation'}]}).candidate,undefined)
  assert.equal(evaluateActions({...input,memory:[{...record,restorationOutcome:'mixed'}]}).candidate,undefined)
  input.runs[1]!.frames!.coveragePercent=50
  assert.equal(evaluateActions(input).candidate,undefined)
})
test('exact consent expires, never overrides disabled or Observe, and Recommend requires a fresh manual decision',()=>{
  const grant={plan:'test',signature:'x',expires:200}
  assert.ok(!permitted('Observe',false,true,'x',grant,100))
  assert.ok(!permitted('Recommend',false,false,'x',grant,100))
  assert.ok(permitted('Recommend',false,true,'x',undefined,100))
  assert.ok(!permitted('Adaptive',true,true,'x',grant,100))
  assert.ok(!permitted('Adaptive',false,false,'x',grant,200))
  assert.ok(!permitted('Adaptive',false,false,'changed',grant,100))
  assert.ok(permitted('Adaptive',false,false,'x',grant,100))
})
test('Observe default, staged evaluation, invalidation, emergency stop and receipt evidence',async()=>{
  const {engine,evaluate,history,session,input}=setup()
  assert.equal(await evaluate(),null)
  engine.change({mode:'Recommend'})
  const candidate=await evaluate()
  assert.ok(candidate?.valid(),JSON.stringify(history()))
  assert.deepEqual(history().slice(-3).map(d=>d.phase),['Evaluating objectives','Evaluating eligible actions','Recommendation available'])
  assert.equal(gameReceipt({...session,endedAt:Date.now()})?.decisions?.at(-1)?.memory,input.memory[0]!.id)
  input.memory[0]!.classification='requires revalidation'
  assert.ok(!candidate.valid())
  assert.equal(await evaluate(),null)
  engine.change({disabled:true})
  assert.equal(await evaluate(),null)
  assert.throws(()=>engine.change({mode:'bad' as never}))
  engine.restore({mode:'Adaptive',disabled:true,cooldown:123})
  assert.equal(engine.disabled,true)
  assert.equal(engine.cooldown,123)
})
test('ownership, protected activity, missing telemetry, stale frames and target achievement block decisions',async()=>{
  for(const key of ['block','voice','conflict'] as const){
    const s=setup()
    s.engine.change({mode:'Adaptive'})
    s[key]()
    assert.equal(await s.evaluate(),null)
  }
  const {input,session}=setup()
  assert.match(liveBlock(session.report,[],input.now)!,/Fresh/)
  assert.match(liveBlock(undefined,input.samples,input.now)!,/coverage/)
  session.report!.frames!.rolling.target!.percent=98
  assert.match(liveBlock(session.report,input.samples,input.now)!,/meeting/)
})
test('eligibility hysteresis resets on missing data and bounded state transitions reject out-of-order execution',()=>{
  const {engine}=setup()
  assert.equal(engine.due('x',false,0),false)
  assert.equal(engine.due('x',true,9999),false)
  assert.equal(engine.due('x',false,10000),false)
  assert.equal(engine.due('x',false,20000),true)
  assert.equal(engine.due('x',false,30000),false)
  const decision:Decision={phase:'Applying authorized action',at:10,mode:'Adaptive',authorized:true,reason:'test'}
  let history=appendDecision([],decision)
  assert.equal(history.length,0)
  for(let i=0;i<90;i++)history=appendDecision(history,{...decision,phase:'Maintaining configuration',reason:String(i)})
  assert.equal(history.length,48)
})

test('main service journals consent, refuses overlapping writes, verifies, restores and revokes across modes',async t=>{
  // Keep synthetic telemetry fresh across real asynchronous journal writes.
  t.mock.timers.enable({apis:['Date'],now:Date.now()})
  const {build}=await import('esbuild')
  const {mkdtemp,rm}=await import('node:fs/promises')
  const {join}=await import('node:path')
  const {pathToFileURL}=await import('node:url')
  const dir=await mkdtemp(join(process.cwd(),'adaptive-fixture-'))
  const outfile=join(dir,'boost.mjs')
  await build({entryPoints:['electron/studio/RigGameBoostService.ts'],bundle:true,outfile,platform:'node',format:'esm'})
  const {RigGameBoostService}=await import(pathToFileURL(outfile).href)
  const {engine,input,session}=setup()
  const {profile}=input
  const writes:string[]=[],restores:string[]=[]
  const monitor={subscribe:()=>()=>{},setActive(){},snapshot:()=>({available:true,stale:false,processes:[]})}
  let blockBeforeWrite=false
  const boost=new RigGameBoostService(dir,monitor,{engine,
    apply:async(_:unknown,id:string,allowed:()=>boolean,verifying:()=>void)=>{
      if(blockBeforeWrite)engine.change({disabled:true})
      if(!allowed())throw Error('Gate closed')
      assert.throws(()=>boost.execute('s',profile),/Another change/)
      writes.push(id);verifying()
      return {id,status:'verified'}
    },restorePowerPlan:async(id:string)=>{restores.push(id);return {status:'verified'}}})
  try{
    await boost.initialize()
    boost.setProfiles([profile])
    const start=(at:number)=>{
      const result=boost.coordinator.update([profile],[{pid:1,name:'demo'}],at)
      const id=result.snapshot.sessions.at(-1).id
      boost.readings.set(id,input.samples)
      boost.coordinator.record(id,{...session.report,lastSeen:Date.now()})
      return id
    }
    let id=start(session.startedAt)
    assert.equal(await boost.preview(id,profile),null)
    await boost.control({mode:'Recommend'})
    assert.equal(await boost.execute(id,profile),null)
    const offer=await boost.preview(id,profile)
    assert.ok(offer)
    boost.review(id,offer)
    await boost.execute(id,profile,offer,true)
    assert.equal(writes.length,1)
    assert.deepEqual(boost.snapshot().grants,['game'])
    const phases=boost.snapshot().sessions.at(-1).report.decisions.map((d:Decision)=>d.phase)
    assert.deepEqual(phases.slice(-3),['Applying authorized action','Verifying configuration','Monitoring outcome'])
    const {FrameGuard}=await import('../src/rig/frameGuard.ts')
    const guard=new FrameGuard()
    const at=Date.now()
    for(let i=1;i<=500;i++)guard.add(10,at-5000+i*10)
    guard.applied(at)
    for(let i=1;i<=150;i++)guard.add(20,at+i*20)
    const series=new FrameSeries(6000,undefined,144)
    boost.actions.sample=()=>({samples:input.samples,displays:[{id:'m',refreshRate:144}]})
    boost.captures.set(id,{pid:1,fps:144,objective:144,series,stream:{
      read:()=>({frames:{...session.report!.frames,guard:guard.summary()},provider:'fixture'}),stop:async()=>{}
    }})
    boost.sample(boost.snapshot().sessions)
    const warned=boost.snapshot().sessions.at(-1).report.decisions.at(-1)
    assert.equal(warned.phase,'Monitoring outcome')
    assert.equal(warned.guardAt,at+3000)
    assert.match(warned.reason,/cannot establish cause/)
    assert.equal(restores.length,0)
    assert.equal(input.memory[0]!.classification,'beneficial')
    boost.captures.delete(id)
    boost.actions.sample=undefined
    await boost.stop('game')
    assert.deepEqual(restores,writes)
    await boost.initialize()
    assert.equal(engine.mode,'Recommend')
    assert.deepEqual(boost.snapshot().grants,['game'])
    boost.coordinator.update([profile],[],Date.now())
    id=start(Date.now())
    assert.equal(await boost.execute(id,profile),null)
    engine.cooldown=0
    assert.equal(await boost.execute(id,profile),null)
    await boost.control({mode:'Adaptive'})
    await boost.execute(id,profile)
    assert.equal(writes.length,2)
    await boost.stop('game')
    assert.deepEqual(restores,writes)
    boost.coordinator.update([profile],[],Date.now())
    id=start(Date.now()+1)
    engine.cooldown=0
    blockBeforeWrite=true
    await assert.rejects(boost.execute(id,profile),/Gate closed/)
    assert.equal(writes.length,2)
    await boost.control({disabled:true})
    assert.deepEqual(boost.snapshot().grants,[])
  }finally{await boost.close();await rm(dir,{recursive:true,force:true})}
})
