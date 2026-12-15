import {test} from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {costs} from '../scripts/rig-resource-report.mjs'

const b=await build({entryPoints:['electron/studio/RigLab.ts'],platform:'node',bundle:true,format:'esm',write:false})
const {RigLab}=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].contents).toString('base64'))
const request={profileId:'abc',duration:60,warmup:5,plan:'b'}
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'apx-controlled-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const file=join(root,'rig-lab.json')
  const p={id:'abc',name:'Example',collectFrames:true,conditions:{graphics:'high'}}
  const studio={getRigGameProfiles:async()=>[p],sampleBoost:()=>({samples:[{at:Date.now()}]})}
  const boost={busy:false,fresh:true,snapshot:()=>({sessions:[{profileId:p.id,state:'monitoring',pids:[45]}]})}
  const tx=[]
  let active='a'
  const service={listHistory:async()=>tx,
    switchPowerPlan:async(plan,at,original,id)=>{
      const journal=JSON.parse(await readFile(file,'utf8'))
      assert.equal(journal.runs.at(-1).transaction,id)
      tx.push({id,actionId:'windows:power-plan',original,proposed:plan.guid,status:'verified'})
      active=plan.guid
      return tx.at(-1)
    },
    restorePowerPlan:async id=>{
      assert.equal(id,tx.at(-1).id)
      if(active!=='b')throw Error('External conflict')
      active='a'
      return {status:'verified'}
    }}
  const context=async()=>({plans:[{guid:'b',name:'High performance'}],config:{original:active,source:'ac',profileId:p.id}})
  const make=()=>new RigLab(root,studio,boost,service,context)
  return {lab:make(),make,tx,file,active:()=>active,change:v=>{active=v}}
}
test('Lab requires manual approval, supports repeated baseline and plan trials, review and persistence',async t=>{
  const x=await fixture(t)
  const lab=x.lab
  lab.measure=async()=>{}
  await lab.command(request,async()=>false)
  assert.equal(x.tx.length,0)
  await lab.command({...request,plan:null},async()=>true)
  await lab.command(request,async()=>true)
  const [a,b]=lab.snapshot().runs
  assert.equal(a.restoration,'none')
  assert.equal(b.restoration,'verified')
  assert.equal(x.active(),'a')
  await lab.command({review:a.id,accept:false})
  await lab.command({review:b.id,accept:true})
  const next=x.make()
  await next.initialize()
  assert.deepEqual(next.snapshot().runs.map(r=>r.status),['rejected','accepted'])
})
test('Lab cancellation restores its plan and rejects concurrent work',async t=>{
  const x=await fixture(t)
  const entered=Promise.withResolvers(),finish=Promise.withResolvers()
  x.lab.measure=async()=>{entered.resolve();await finish.promise}
  const task=x.lab.command(request,async()=>true)
  await entered.promise
  await assert.rejects(x.lab.command(request,async()=>true),/already running/)
  const cancellation=x.lab.cancel()
  finish.resolve()
  await Promise.all([task,cancellation])
  assert.equal(x.active(),'a')
  assert.equal(x.lab.snapshot().runs[0].status,'cancelled')
})
test('Lab journal recovers interrupted changes and refuses external replacement',async t=>{
  const x=await fixture(t)
  let saved
  x.lab.measure=async()=>{saved=await readFile(x.file);throw Error('Provider failed')}
  await x.lab.command(request,async()=>true)
  assert.equal(x.lab.snapshot().runs[0].status,'failed')
  for(const external of [false,true]){
    await writeFile(x.file,saved)
    x.change(external?'c':'b')
    const restart=x.make()
    await restart.initialize()
    const run=restart.snapshot().runs[0]
    assert.equal(run.status,'interrupted')
    assert.equal(run.restoration,external?'conflict':'verified')
    assert.equal(x.active(),external?'c':'a')
  }
})
test('process tree cost excludes startup and rejects sparse measurements',()=>{
  const rows=Array.from({length:16},(_,seconds)=>({seconds,apx:{workingMiB:seconds?200:400,cpuPct:1,pids:[1,2,3,4]}}))
  assert.equal(costs(rows).workingMiB,200)
  assert.throws(()=>costs(rows.slice(0,2)),/Incomplete/)
})
test('Lab stores separate reviewed runs and their comparison across restart',async t=>{
  const x=await fixture(t)
  x.lab.measure=async r=>{
    r.frames={average:r.plan?110:100,count:3300,seconds:30,low1:90,low01:80,p50:10,p95:11,p99:12,stutters:0,deviation:1}
    r.samples=[{at:1,memoryUsedBytes:50,memoryTotalBytes:100,vramUsedBytes:30,vramTotalBytes:100}]
  }
  for(const plan of [null,'b',null,'b',null,'b']){
    await x.lab.command({...request,plan},async()=>true)
    const r=x.lab.snapshot().runs.at(-1)
    assert.equal(r.status,'review')
    await x.lab.command({review:r.id,accept:true})
  }
  const next=x.make()
  await next.initialize()
  const runs=next.snapshot().runs
  assert.equal(runs.filter(r=>r.plan).length,3)
  assert.equal(runs.filter(r=>!r.plan).length,3)
  assert.equal(runs.at(-1).comparison.outcome,'Measurable improvement')
  assert.equal(runs.at(-1).comparison.pairs.length,3)
  assert.equal(runs.at(-1).comparison.metrics.find(r=>r.label==='VRAM %').base,30)
  assert.equal(x.active(),'a')
})
