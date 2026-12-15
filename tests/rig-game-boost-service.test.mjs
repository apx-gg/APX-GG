import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const profile = { id: 'counter-strike-2', name: 'Counter-Strike 2', executableNames: ['cs2'], preset: 'competitive', performanceGoal: 'competitive', autoBoostApproved: false }
const processInfo = { pid: 42, name: 'cs2', startedAt: null, executablePath: null, parentPid: null, foreground: true, cpuPercent: null,
  workingSetBytes: null, privateBytes: null, category: 'unknown', inaccessible: true }

async function createService() {
  const directory = await mkdtemp(path.join(tmpdir(), 'apx-rig-game-boost-'))
  const outfile = path.join(directory, 'RigGameBoostService.mjs')
  await build({ entryPoints: [path.resolve('electron/studio/RigGameBoostService.ts')], outfile, bundle: true, platform: 'node', format: 'esm', external: ['node:*'], logLevel: 'silent' })
  const { RigGameBoostService } = await import(`${pathToFileURL(outfile).href}?run=${Date.now()}-${Math.random()}`)
  let listener = null
  const monitor = { subscribe(fn) { listener = fn; return () => { listener = null } }, setActive() {}, snapshot() { return { available: true, stale: false, processes: [], sampledAt: Date.now() } },
    emit(processes) { listener?.({ available: true, stale: false, processes, sampledAt: Date.now() }) } }
  const restores = []
  const service = new RigGameBoostService(directory, monitor, { restorePowerPlan: async id => { restores.push(id); return { status: 'verified' } } })
  // Isolate the coordinator from hardware ranking. Real gate coverage is in rig-adaptive-engine.test.ts.
  service.actions.engine={
    mode:'Adaptive',disabled:false,settings:()=>({mode:'Adaptive',disabled:false,cooldown:0}),
    restore(){},prune(){},invalidate(){},block:()=>null,
    due:(_,blocked)=>!blocked&&service.snapshot().grants.length>0,
    async evaluate(profile,read,emit){
      const value=await service.actions.propose?.(profile)
      if(!value||!read())return null
      for(const phase of ['Evaluating objectives','Evaluating eligible actions','Recommendation available'])emit({phase,reason:value.reason})
      return {...value,valid:()=>!!read()}
    }
  }
  return { directory, service, monitor, restores }
}

test('session stop restores its owned optimization and reports verified completion', async () => {
  const ctx = await createService()
  try {
    await ctx.service.initialize()
    ctx.service.setProfiles([profile])
    ctx.monitor.emit([processInfo])
    await new Promise(resolve => setImmediate(resolve))
    await ctx.service.approve(profile.id, 'windows:power-plan:game-session')
    const stopped = await ctx.service.stop(profile.id)
    assert.deepEqual(ctx.restores, ['windows:power-plan:game-session'])
    assert.equal(stopped?.state, 'completed')
    assert.equal(stopped?.restoreStatus, 'verified')
  } finally { await ctx.service.close(); await rm(ctx.directory, { recursive: true, force: true }) }
})

test('recovery restores an interrupted session and leaves a failed restore recoverable', async () => {
  const ctx = await createService()
  try {
    await writeFile(path.join(ctx.directory, 'rig-game-sessions.json'), JSON.stringify({ schemaVersion: 1, sessions: [{
      id: 'counter-strike-2-100', profileId: profile.id, gameName: profile.name, executables: ['cs2'], pids: [42], startedAt: 100,
      endedAt: null, state: 'boost-active', autoApproved: false, appliedActions: ['windows:power-plan:crash'], restoreStatus: 'pending',
    }] }))
    ctx.service.actions.restorePowerPlan = async () => { throw new Error('external configuration conflict') }
    await ctx.service.initialize()
    await new Promise(resolve => setImmediate(resolve))
    const recovered = ctx.service.snapshot().sessions[0]
    assert.equal(recovered?.state, 'recovery-required')
    assert.equal(recovered?.restoreStatus, 'conflict')
    assert.deepEqual(recovered?.appliedActions, ['windows:power-plan:crash'])
  } finally { await ctx.service.close(); await rm(ctx.directory, { recursive: true, force: true }) }
})

const automatic = { ...profile, autoBoostApproved: true, performanceGoal: 'battery-efficiency' }
const proposal = {valid:()=>true,original:'original',plan:{guid:'balanced',name:'Balanced'},reason:'Efficiency'}
function adapters(ctx) {
  const applied = []
  ctx.service.actions.sample = active => active ? {samples:[],cpu:1,memory:1234} : undefined
  ctx.service.actions.propose = async () => proposal
  ctx.service.actions.apply = async (_,id) => {
    const { readFile } = await import('node:fs/promises')
    const journal = JSON.parse(await readFile(path.join(ctx.directory,'rig-game-sessions.json'),'utf8'))
    assert.ok(journal.sessions.at(-1).appliedActions.includes(id))
    applied.push(id)
    return {id,status:'verified'}
  }
  return applied
}
test('grant persists before repeat sessions, ownership precedes mutation and exit restores exactly once', async () => {
  const ctx = await createService()
  try {
    const applied = adapters(ctx)
    await ctx.service.initialize()
    ctx.service.setProfiles([automatic])
    ctx.monitor.emit([processInfo])
    assert.equal(applied.length,0)
    const first = ctx.service.snapshot().sessions[0]
    await ctx.service.execute(first.id,automatic,proposal,true)
    assert.equal(applied.length,1)
    ctx.monitor.emit([])
    await ctx.service.restoreSession(first.id)
    assert.deepEqual(ctx.restores,applied)
    const action=ctx.service.snapshot().sessions[0].report.actions[0]
    assert.equal(action.original,'original')
    assert.equal(action.requested,'balanced')
    assert.equal(action.result,'verified')
    assert.equal(action.restoration,'verified')
    assert.equal(action.permission,'Manual approval')
    assert.ok(action.restoredAt>=action.verifiedAt&&action.verifiedAt>=action.attemptedAt)
    await ctx.service.initialize()
    ctx.service.setProfiles([automatic])
    ctx.monitor.emit([processInfo])
    await new Promise(resolve=>setImmediate(resolve))
    await ctx.service.applying
    assert.equal(applied.length,2)
    assert.notEqual(applied[0],applied[1])
    assert.equal(ctx.service.snapshot().sessions.at(-1).report.actions[0].permission,'Previously authorized exact transition')
    await ctx.service.stop(profile.id)
    ctx.monitor.emit([processInfo])
    assert.equal(ctx.service.snapshot().sessions.length,2)
    ctx.monitor.emit([])
    ctx.service.setProfiles([{...automatic,allowPlan:false}])
    ctx.monitor.emit([processInfo])
    assert.deepEqual(ctx.service.snapshot().grants,[])
    assert.deepEqual(ctx.restores,applied)
  } finally { await ctx.service.close(); await rm(ctx.directory,{recursive:true,force:true}) }
})

test('different preview, competing games and a stale session cannot authorize execution', async () => {
  const ctx = await createService()
  try {
    const applied = adapters(ctx)
    await ctx.service.initialize()
    ctx.service.setProfiles([automatic,{...automatic,id:'other',executableNames:['other']}])
    ctx.monitor.emit([processInfo])
    const id = ctx.service.snapshot().sessions[0].id
    assert.equal(await ctx.service.execute(id,automatic,{...proposal,original:'changed'}),null)
    ctx.monitor.emit([processInfo,{...processInfo,pid:64,name:'other'}])
    assert.equal(await ctx.service.execute(id,automatic,proposal),null)
    ctx.monitor.emit([])
    assert.equal(await ctx.service.execute(id,automatic,proposal),null)
    assert.equal(applied.length,0)
  } finally { await ctx.service.close(); await rm(ctx.directory,{recursive:true,force:true}) }
})

test('exit while verification is pending waits for apply then restores', async () => {
  const ctx = await createService()
  try {
    adapters(ctx)
    await ctx.service.initialize()
    ctx.service.setProfiles([automatic])
    ctx.monitor.emit([processInfo])
    const id = ctx.service.snapshot().sessions[0].id
    const started = Promise.withResolvers(), done = Promise.withResolvers()
    ctx.service.actions.apply = async (_,id) => { started.resolve(); await done.promise; return {id,status:'verified'} }
    const applying = ctx.service.execute(id,automatic,proposal)
    await started.promise
    ctx.monitor.emit([])
    assert.equal(ctx.restores.length,0)
    done.resolve()
    await applying
    await ctx.service.restoreSession(id)
    assert.equal(ctx.restores.length,1)
    assert.equal(ctx.service.snapshot().sessions[0].restoreStatus,'verified')
  } finally { await ctx.service.close(); await rm(ctx.directory,{recursive:true,force:true}) }
})

test('actual transaction service recovers a verified game change after a simulated crash', async () => {
  const ctx = await createService()
  try {
    const outfile = path.join(ctx.directory,'optimization.mjs')
    await build({entryPoints:[path.resolve('electron/studio/RigOptimizationService.ts')],outfile,bundle:true,platform:'node',format:'esm'})
    const {RigOptimizationService} = await import(pathToFileURL(outfile).href)
    const a = {guid:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name:'High performance'}
    const b = {guid:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'Balanced'}
    const target = {original:a.guid,plan:b,reason:'Efficiency'}
    let active = a
    const changes = []
    const scan = async () => ({activePowerPlan:{status:'available',value:active},availablePowerPlans:{status:'available',value:[a,b]}})
    const make = () => new RigOptimizationService(ctx.directory,scan,'win32',async guid => {
      changes.push(guid)
      active = guid === a.guid ? a : b
    })
    let service = make()
    Object.assign(ctx.service.actions,{
      propose:async()=>target, history:()=>service.listHistory(),
      apply:(p,id)=>service.switchPowerPlan(p.plan,Date.now(),p.original,id),
      restorePowerPlan:(id,at)=>service.restorePowerPlan(id,at)
    })
    await ctx.service.initialize()
    ctx.service.setProfiles([automatic])
    ctx.monitor.emit([processInfo])
    const result = await ctx.service.execute(ctx.service.snapshot().sessions[0].id,automatic,{...target,valid:()=>true})
    assert.equal(result.appliedActions[0],(await service.listHistory())[0].id)
    assert.equal(active,b)
    service = make()
    await ctx.service.initialize()
    assert.equal(active,a)
    assert.deepEqual(changes,[b.guid,a.guid])
    const recovered=ctx.service.snapshot().sessions[0].report
    assert.equal(recovered.lifecycle,'recovered')
    assert.equal(recovered.actions[0].restoration,'verified')
    assert.equal(ctx.service.snapshot().sessions[0].restoreStatus,'verified')
    assert.deepEqual((await service.listHistory()).map(t=>t.status),['verified','verified'])
  } finally {await ctx.service.close(); await rm(ctx.directory,{recursive:true,force:true})}
})
