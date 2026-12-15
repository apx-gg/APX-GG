import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {RigReceipts} from '../electron/studio/RigReceipts.ts'
import {RigGameBoostCoordinator,type RigGameSession} from '../src/rig/gameBoost.ts'
import {accumulate,treeReading} from '../src/rig/receiptMetrics.ts'
import {gameReceipt,labReceipt,measurements,shareReceipt,differences,deltaPercent,pairedComparison} from '../src/rig/performanceReceipt.ts'
import {compareLab} from '../src/rig/labComparison.ts'
import type {LabRun,LabConfig} from '../src/rig/lab.ts'
import {FrameSeries} from '../src/rig/boostMetrics.ts'
import {defaults} from '../src/rig/frameGuard.ts'

const session=(n=1):RigGameSession=>({id:String(n),gameName:'C:/Users/HiddenName/Game',profileId:'private-id',executables:['private-id'],pids:[3],state:'completed',startedAt:n,endedAt:1000+n,appliedActions:[],restoreStatus:'not-needed',autoApproved:false})
function frames(){
  const series=new FrameSeries(6000,undefined,100,defaults,11)
  series.ingest('ProcessID,SwapChainAddress,TimeInSeconds,MsBetweenPresents',1)
  for(let i=1;i<=1090;i++)series.ingest('1,a,'+i/100+',10',1)
  series.ingest('1,a,11,100',1)
  return series.summary()!
}
const data=frames()
function run(id:string,optimized=false):LabRun{
  return {config:{profileId:'private-id',game:'Game',original:'A',conditions:{version:'1'},objective:100} as LabConfig,id,at:optimized?2:1,endedAt:100,pid:1,
    status:'accepted',frames:data,sessionId:'1',samples:[],transaction:optimized?'plan-id':undefined,applied:optimized,
    restoration:optimized?'verified':'none',plan:optimized?{guid:'b',name:'High',active:false}:null}
}
test('session receipt retains real metric definitions and original event evidence',()=>{
  const s=session()
  assert.equal(gameReceipt({...s,endedAt:null}),undefined)
  const r=gameReceipt({...s,report:{frames:data}})!
  assert.equal(r.partial,false)
  const m=measurements(r)
  assert.equal(m['Median FPS'],100)
  assert.equal(m['Stutters/min (>50 ms)'],60/11)
  assert.equal(m['Guard events'],1)
  assert.equal(r.frames?.guard?.events[0]?.ms,100)
  assert.equal(gameReceipt({...s,report:{lifecycle:'cancelled'}})?.partial,true)
  assert.equal(measurements(gameReceipt(s)!)['Average FPS'],undefined)
  assert.equal(gameReceipt(s)?.restoration,'not-needed')
})
test('a crash uses last observation instead of restart time and cannot infer restoration',()=>{
  const c=new RigGameBoostCoordinator()
  c.restorePersisted([{...session(),state:'boost-active',endedAt:null,appliedActions:['owned'],report:{lastSeen:17}}],1e9)
  const r=gameReceipt(c.snapshot().sessions[0]!)!
  assert.equal(r.state,'interrupted')
  assert.equal(r.end,17)
  assert.ok(r.partial)
  assert.equal(r.restoration,'pending')
  assert.equal(r.actions[0]?.result,'unavailable')
  assert.equal(gameReceipt(c.finishRestoration('1','conflict')!)?.restoration,'conflict')
})
test('archive survives restarts, merges Lab transactions, respects retention and deletion',async()=>{
  const root=await mkdtemp(join(process.cwd(),'receipt-fixture-'))
  const store=async()=>{const a=new RigReceipts(root);await a.initialize();return a}
  try{
    const a=await store()
    const lab=run('abc',true)
    a.sessions([session()]);a.benchmarks([lab])
    await a.flush()
    const b=await store()
    const items=(await b.history()).items
    assert.equal(items.length,2)
    assert.equal(items.find(v=>v.source==='Gameplay')?.actions[0]?.id,'plan-id')
    await b.history({remove:'lab/abc'})
    const c=await store()
    c.benchmarks([lab]);c.sessions([session()])
    assert.equal((await c.history()).items.length,1)
    const backup=JSON.parse(await readFile(join(root,'rig-performance-receipts.json.bak'),'utf8'))
    assert.equal(backup.items.some((v:{id:string})=>v.id==='lab/abc'),false)
    const many=Array.from({length:14},(_,i)=>session(i+1))
    c.sessions(many)
    assert.equal((await c.history({keep:10})).items.length,10)
    await c.history({remove:'game/14'})
    const d=await store()
    d.sessions(many)
    assert.equal((await d.history()).items.length,9)
    await assert.rejects(d.history({keep:9999}))
  }finally{await rm(root,{recursive:true,force:true})}
})
test('paired comparisons require the selected validated Lab pair, never gameplay',()=>{
  const a=run('base'),b=run('test',true)
  b.comparison=compareLab([a,b],b,10)
  assert.equal(pairedComparison(labReceipt(a)!,labReceipt(b)!)?.outcome,'Insufficient evidence')
  assert.equal(pairedComparison(gameReceipt(session())!,labReceipt(b)!),undefined)
  assert.equal(pairedComparison(labReceipt({...a,status:'rejected'})!,labReceipt(b)!),undefined)
  const changed={...b,config:{...b.config,objective:60}}
  changed.comparison=compareLab([a,changed],changed,10)
  assert.equal(pairedComparison(labReceipt(a)!,labReceipt(changed)!),undefined)
  assert.ok(differences(labReceipt(a)!,labReceipt(changed)!).includes('objective'))
  assert.equal(deltaPercent(0,1),null)
  assert.equal(deltaPercent(50,-5),-10)
})
test('sanitized reports omit free text, paths, account names, identifiers and missing values',()=>{
  const r=gameReceipt({...session(),report:{message:'=HYPERLINK("HiddenName")',frames:data}})!
  r.context.machine={conditions:{scenario:'/home/HiddenName'}}
  for(const format of ['csv','json','txt'] as const){
    const result=shareReceipt(r,format)
    assert.doesNotMatch(result,/HiddenName|HYPERLINK|private-id|Users|home/)
    assert.match(result,/Median FPS/)
  }
  assert.equal(JSON.parse(shareReceipt(gameReceipt(session())!,'json'))['Average FPS'],null)
})
test('process accounting deduplicates children, excludes unrelated PIDs and handles churn and missing readings',()=>{
  const p=(id:number,parent:number,cpu:number)=>({id,parent,cpu,bytes:1048576,born:id,worker:'Electron'})
  const rows=[p(1,0,1),p(2,1,1),p(2,1,1),p(3,2,1),p(4,0,99)]
  const first=treeReading(rows,1,1000,4)!
  assert.equal(first.reading.count,3)
  assert.equal(first.reading.cpu,null)
  rows[0]!.cpu=2
  const second=treeReading(rows,1,2000,4,first)!
  assert.equal(second.reading.bytes,3*1048576)
  assert.equal(second.reading.cpu,25)
  assert.equal(treeReading([...rows,p(5,1,1)],1,3000,4,second)?.reading.cpu,null)
  const sample={at:2000,tree:second.reading,cpuPercent:null,memoryUsedBytes:null,memoryTotalBytes:null}
  const c=accumulate(undefined,[sample,{...sample,at:3000}],['Voice call'])
  assert.equal(c.totals['Tree CPU %']?.n,1)
  assert.equal(c.totals['Tree private MiB']?.peak,3)
  assert.equal(c.totals['GPU %'],undefined)
  assert.deepEqual(c.workloads,['Voice call'])
})
