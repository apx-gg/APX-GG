import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const planA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const planB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function audit(activeGuid, extra = {}) {
  return {
    schemaVersion: 1, scannedAt: Date.now(), previousScanAt: null, changedSections: [],
    activePowerPlan: { status: 'available', value: { guid: activeGuid, name: activeGuid === planA ? 'Balanced' : 'High performance', active: true }, detail: null },
    availablePowerPlans: { status: 'available', value: [
      { guid: planA, name: 'Balanced', active: activeGuid === planA },
      { guid: planB, name: 'High performance', active: activeGuid === planB },
    ], detail: null },
    ...extra,
  }
}

async function loadService() {
  const directory = await mkdtemp(path.join(tmpdir(), 'apx-rig-opt-'))
  const outfile = path.join(directory, 'RigOptimizationService.mjs')
  await build({ entryPoints: [path.resolve('electron/studio/RigOptimizationService.ts')], outfile, bundle: true, platform: 'node', format: 'esm',
    external: ['node:*'], logLevel: 'silent' })
  const { RigOptimizationService } = await import(`${pathToFileURL(outfile).href}?run=${Date.now()}-${Math.random()}`)
  return { directory, Service: RigOptimizationService }
}

test('processor trial verifies before and after activation and restores the recorded original',async()=>{
  const { directory, Service } = await loadService()
  try {
    let active=planA
    const service=new Service(directory,async()=>audit(active),'win32',async guid=>{active=guid})
    const trial={original:planA,guid:planB,setting:'epp'}
    const checks=[]
    service.guardPlan=async(from,to,t)=>{checks.push([from,to,t])}
    const tx=await service.switchPowerPlan({guid:planB,trial},Date.now(),planA)
    assert.equal(tx.status,'verified')
    assert.deepEqual(checks,[[planA,planB,trial],[planA,planB,trial]])
    assert.equal((await service.restorePowerPlan(tx.id,Date.now())).status,'verified')
    assert.equal(active,planA)
    assert.deepEqual(checks.at(-1),[planB,planA,undefined])
  } finally {await rm(directory,{recursive:true,force:true})}
})

test('power plan service verifies an audited option and persists the transaction locally', async () => {
  const { directory, Service } = await loadService()
  try {
    let active = planA
    const service = new Service(directory, async () => audit(active), 'win32', async guid => { active = guid })
    assert.deepEqual(service.listActions().map(action => action.id), ['windows:power-plan', 'windows:user-startup'])
    const result = await service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now())
    assert.equal(active, planB)
    assert.equal(result.status, 'verified')
    const history = await service.listHistory()
    assert.equal(history.length, 1)
    assert.equal(history[0].original, planA)
    assert.equal(history[0].proposed, planB)
    assert.equal(history[0].status, 'verified')
    const file = JSON.parse(await readFile(path.join(directory, 'rig-optimization-history.json'), 'utf8'))
    assert.equal(file.schemaVersion, 1)
    assert.equal(file.transactions[0].status, 'verified')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('power plan service rejects stale targets, restores the original value, and records rollback', async () => {
  const { directory, Service } = await loadService()
  try {
    let active = planA
    const missingPlanAudit = () => audit(active, { availablePowerPlans: { status: 'available', value: [
      { guid: planA, name: 'Balanced', active: true },
    ], detail: null } })
    const service = new Service(directory, missingPlanAudit, 'win32', async guid => { active = guid })
    await assert.rejects(service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now()), /no longer present/i)
    assert.equal(active, planA)
    const [entry] = await service.listHistory()
    assert.equal(entry.status, 'rolled-back')
    assert.equal(entry.original, planA)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('power plan service restores the original value when verification does not match', async () => {
  const { directory, Service } = await loadService()
  try {
    let active = planA
    let hideAppliedPlanOnce = false
    const scan = async () => {
      if (hideAppliedPlanOnce && active === planB) { hideAppliedPlanOnce = false; return audit(planA) }
      return audit(active)
    }
    const service = new Service(directory, scan, 'win32', async guid => { active = guid; if (guid === planB) hideAppliedPlanOnce = true })
    await assert.rejects(service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now()), /original value was restored/i)
    assert.equal(active, planA)
    assert.equal((await service.listHistory())[0].status, 'rolled-back')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('power plan service rejects non-Windows requests without invoking the system adapter', async () => {
  const { directory, Service } = await loadService()
  try {
    let invoked = false
    const service = new Service(directory, async () => audit(planA), 'linux', async () => { invoked = true })
    await assert.rejects(service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now()), /invalid windows power-plan request/i)
    assert.equal(invoked, false)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('restoring a transaction verifies that no external power-plan change replaced its result', async () => {
  const { directory, Service } = await loadService()
  try {
    let active = planA
    let calls = 0
    const service = new Service(directory, async () => audit(active), 'win32', async guid => { calls += 1; active = guid })
    const applied = await service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now())
    active = planA // Simulate a Windows change made outside APX after the approved action.
    const callsBeforeRestore = calls
    await assert.rejects(service.restorePowerPlan(applied.id, Date.now()), /did not overwrite the newer setting/i)
    assert.equal(calls, callsBeforeRestore)
    assert.equal(active, planA)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('verified power-plan actions can be individually restored and the restore is also verified', async () => {
  const { directory, Service } = await loadService()
  try {
    let active = planA
    const service = new Service(directory, async () => audit(active), 'win32', async guid => { active = guid })
    const applied = await service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now())
    const restored = await service.restorePowerPlan(applied.id, Date.now())
    assert.equal(active, planA)
    assert.equal(restored.status, 'verified')
    assert.equal(restored.original, planB)
    assert.equal(restored.proposed, planA)
    assert.equal((await service.listHistory()).length, 2)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('power plan service leaves a third-party change untouched when execution conflicts', async () => {
  const { directory, Service } = await loadService()
  try {
    let active = planA
    const externalPlan = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const service = new Service(directory, async () => audit(active), 'win32', async guid => {
      active = guid === planB ? externalPlan : guid
    })
    await assert.rejects(service.switchPowerPlan({ guid: planB, name: 'High performance', active: false }, Date.now()), /manual recovery is required/i)
    assert.equal(active, externalPlan)
    assert.equal((await service.listHistory())[0].status, 'recovery-required')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('history reconciliation verifies a crash-left action from the current plan without applying changes', async () => {
  const { directory, Service } = await loadService()
  try {
    let writes = 0
    await import('node:fs/promises').then(({ writeFile }) => writeFile(path.join(directory, 'rig-optimization-history.json'), JSON.stringify({ schemaVersion: 1, transactions: [{
      id: 'windows:power-plan:crash', actionId: 'windows:power-plan', createdAt: Date.now(), status: 'pending', original: planA, proposed: planB, error: null, rollbackError: null,
    }] })))
    const service = new Service(directory, async () => audit(planB), 'win32', async () => { writes += 1 })
    const [entry] = await service.listHistory()
    assert.equal(entry.status, 'verified')
    assert.match(entry.error, /recovered after restart/i)
    assert.equal(writes, 0)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('history reconciliation leaves unrelated external power-plan changes untouched', async () => {
  const { directory, Service } = await loadService()
  const externalPlan = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  try {
    const { writeFile } = await import('node:fs/promises')
    await writeFile(path.join(directory, 'rig-optimization-history.json'), JSON.stringify({ schemaVersion: 1, transactions: [{
      id: 'windows:power-plan:crash', actionId: 'windows:power-plan', createdAt: Date.now(), status: 'pending', original: planA, proposed: planB, error: null, rollbackError: null,
    }] }))
    let writes = 0
    const service = new Service(directory, async () => audit(externalPlan), 'win32', async () => { writes += 1 })
    const [entry] = await service.listHistory()
    assert.equal(entry.status, 'recovery-required')
    assert.match(entry.error, /left the external change untouched/i)
    assert.equal(writes, 0)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('startup entries can be disabled, verified, and restored from the saved command', async () => {
  const { directory, Service } = await loadService()
  try {
    let entries = [{ name: 'Discord', command: '"C:\\Users\\tester\\Discord.exe" --startup', publisher: 'Discord Inc.', executableAvailable: true }]
    const service = new Service(directory, async () => audit(planA), 'win32', async () => {}, {
      list: async () => structuredClone(entries),
      write: async state => { entries = state.enabled ? [{ name: state.name, command: state.command, publisher: 'Discord Inc.', executableAvailable: true }] : [] },
    })
    const [discord] = await service.listStartupEntries()
    assert.equal(discord.canChange, true)
    const disabled = await service.setStartupEnabled('Discord', false, Date.now())
    assert.equal(disabled.status, 'verified')
    assert.deepEqual(entries, [])
    const disabledView = await service.listStartupEntries()
    assert.equal(disabledView[0].enabled, false)
    assert.equal(disabledView[0].command, '"C:\\Users\\tester\\Discord.exe" --startup')
    const restored = await service.restoreStartupChange(disabled.id, Date.now())
    assert.equal(restored.status, 'verified')
    assert.equal(entries[0].command, '"C:\\Users\\tester\\Discord.exe" --startup')
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('startup manager refuses unknown entries and preserves external changes during rollback', async () => {
  const { directory, Service } = await loadService()
  try {
    let entries = [{ name: 'Unknown Helper', command: 'unknown.exe', publisher: null, executableAvailable: null }]
    const adapter = { list: async () => structuredClone(entries), write: async () => { throw new Error('must not write') } }
    const service = new Service(directory, async () => audit(planA), 'win32', async () => {}, adapter)
    await assert.rejects(service.setStartupEnabled('Unknown Helper', false, Date.now()), /protected/i)
    assert.equal(entries.length, 1)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('startup transaction leaves a concurrently changed registry value untouched', async () => {
  const { directory, Service } = await loadService()
  try {
    const original = { name: 'Discord', command: 'discord.exe', publisher: 'Discord Inc.', executableAvailable: true }
    let entries = [original]
    const service = new Service(directory, async () => audit(planA), 'win32', async () => {}, {
      list: async () => structuredClone(entries),
      write: async () => { entries = [{ ...original, command: 'external-change.exe' }] },
    })
    await assert.rejects(service.setStartupEnabled('Discord', false, Date.now()), /manual recovery is required/i)
    assert.equal(entries[0].command, 'external-change.exe')
    assert.equal((await service.listHistory())[0].status, 'recovery-required')
  } finally { await rm(directory, { recursive: true, force: true }) }
})
