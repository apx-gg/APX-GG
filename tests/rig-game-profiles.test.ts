import test from 'node:test'
import assert from 'node:assert/strict'
import { detectRunningRigGames, normalizeRigGameProfiles, validateRigGameProfilesPatch } from '../src/rig/gameProfiles.ts'
import { selectGameBoostPowerPlan } from '../src/rig/gameBoost.ts'

const profile = { id: 'counter-strike-2', name: 'Counter-Strike 2', executableNames: ['cs2.exe'], preset: 'competitive', performanceGoal: 'competitive', autoBoostApproved: false }

test('game profile normalization is bounded, stable and defaults automatic actions to explicit opt-in', () => {
  assert.deepEqual(normalizeRigGameProfiles([profile]), [{ ...profile, executableNames: ['cs2'] }])
  assert.deepEqual(normalizeRigGameProfiles([{ ...profile, autoBoostApproved: undefined }, { ...profile, id: '../bad' }]), [])
  assert.throws(() => validateRigGameProfilesPatch([{ ...profile, executableNames: ['../../powershell'] }]), /invalid or duplicate/i)
})

test('game profile validation rejects duplicate IDs and invalid executable associations', () => {
  assert.throws(() => validateRigGameProfilesPatch([profile, profile]), /invalid or duplicate/i)
  assert.throws(() => validateRigGameProfilesPatch([{ ...profile, performanceGoal: 'unknown' }]), /invalid or duplicate/i)
})

test('manual registration metadata persists, validates local paths and matches executable path identity',()=>{
  const details={...profile,installationDirectory:'D:\\Games\\CS2',primaryExecutablePath:'D:\\Games\\CS2\\bin\\cs2.exe',associatedExecutablePaths:['D:\\Games\\CS2\\launcher-helper.exe'],launcherAssociations:[{launcher:'steam',id:'730'}],artworkDataUrl:'data:image/png;base64,aGVsbG8='}
  const [normalized]=normalizeRigGameProfiles([details])
  assert.equal(normalized?.installationDirectory,details.installationDirectory)
  assert.equal(normalized?.primaryExecutablePath,details.primaryExecutablePath)
  assert.deepEqual(normalized?.launcherAssociations,details.launcherAssociations)
  assert.equal(normalized?.artworkDataUrl,details.artworkDataUrl)
  assert.equal(detectRunningRigGames([normalized!],[{pid:5,name:'renamed.exe',startedAt:null,executablePath:details.primaryExecutablePath,parentPid:null,foreground:null,cpuPercent:null,workingSetBytes:null,privateBytes:null,category:'unknown',inaccessible:false}])[0]?.running,true)
  assert.equal(normalizeRigGameProfiles([{...details,primaryExecutablePath:'not-a-path'}])[0]?.primaryExecutablePath,undefined)
})

test('running game detection matches only explicit executable associations and does not infer foreground state', () => {
  const results = detectRunningRigGames(normalizeRigGameProfiles([profile]), [
    { pid: 12, name: 'cs2', startedAt: null, executablePath: null, parentPid: null, foreground: null, cpuPercent: 1, workingSetBytes: 2, privateBytes: null, category: 'game', inaccessible: true },
    { pid: 13, name: 'game-launcher', startedAt: null, executablePath: null, parentPid: null, foreground: null, cpuPercent: 1, workingSetBytes: 2, privateBytes: null, category: 'user', inaccessible: true },
  ])
  assert.equal(results[0]?.running, true)
})

test('game boost matches only a unique explicit executable and safely handles approval and exit', async () => {
  const { matchRunningGameProfiles, RigGameBoostCoordinator } = await import('../src/rig/gameBoost.ts')
  const shared = { ...profile, executableNames: ['game.exe'] }
  const other = { ...profile, id: 'another-game', name: 'Another', executableNames: ['other.exe'] }
  const process = (pid: number, name: string) => ({ pid, name, startedAt: null, executablePath: null, parentPid: null, foreground: null, cpuPercent: null, workingSetBytes: null, privateBytes: null, category: 'unknown' as const, inaccessible: true })
  const ambiguous = matchRunningGameProfiles([shared, { ...other, executableNames: ['game'] }], [process(1, 'game')])
  assert.deepEqual(ambiguous.ambiguous, ['game'])
  assert.equal(ambiguous.matches.size, 0)
  const coordinator = new RigGameBoostCoordinator()
  const detected = coordinator.update([shared, other], [process(1, 'game'), process(2, 'other')], 1000)
  assert.equal(detected.snapshot.sessions.length, 2)
  assert.equal(detected.snapshot.sessions[0]?.state, 'game-detected')
  assert.equal(coordinator.approve(shared.id, 1100)?.state, 'monitoring')
  assert.deepEqual(coordinator.update([shared, other], [process(2, 'other')], 2000).snapshot.sessions.find(item => item.profileId === shared.id)?.appliedActions, [])
})

test('approved power-plan ownership remains attached until restoration is verified', async () => {
  const { RigGameBoostCoordinator } = await import('../src/rig/gameBoost.ts')
  const coordinator = new RigGameBoostCoordinator()
  const process = { pid: 77, name: 'cs2', startedAt: null, executablePath: null, parentPid: null, foreground: true,
    cpuPercent: null, workingSetBytes: null, privateBytes: null, category: 'unknown' as const, inaccessible: true }
  coordinator.update([profile], [process], 1_000)
  const approved = coordinator.approve(profile.id, 1_001)!
  const active = coordinator.attachAction(profile.id, 'windows:power-plan:approved-session')!
  assert.equal(active.state, 'boost-active')
  assert.deepEqual(active.appliedActions, ['windows:power-plan:approved-session'])
  const exited = coordinator.update([profile], [], 2_000).snapshot.sessions[0]!
  assert.equal(exited.state, 'restoring')
  assert.equal(exited.restoreStatus, 'pending')
  assert.equal(coordinator.finishRestoration(approved.id, 'verified', 2_001)?.state, 'completed')
  assert.equal(coordinator.snapshot().sessions[0]?.restoreStatus, 'verified')
})

test('failed restoration remains recoverable instead of reporting a completed boost', async () => {
  const { RigGameBoostCoordinator } = await import('../src/rig/gameBoost.ts')
  const coordinator = new RigGameBoostCoordinator()
  const process = { pid: 78, name: 'cs2', startedAt: null, executablePath: null, parentPid: null, foreground: true,
    cpuPercent: null, workingSetBytes: null, privateBytes: null, category: 'unknown' as const, inaccessible: true }
  coordinator.update([profile], [process], 1_000)
  const session = coordinator.approve(profile.id, 1_001)!
  coordinator.attachAction(profile.id, 'windows:power-plan:conflict')
  coordinator.stop(profile.id, 1_100)
  assert.equal(coordinator.finishRestoration(session.id, 'conflict', 1_101)?.state, 'recovery-required')
  assert.equal(coordinator.snapshot().sessions[0]?.appliedActions[0], 'windows:power-plan:conflict')
})

test('Game Boost proposes power plans only from the selected goal and fresh measurements', () => {
  const plans = [
    { guid: 'balanced-guid', name: 'Balanced', active: true },
    { guid: 'performance-guid', name: 'High performance', active: false },
  ]
  const now = 100_000
  const samples = Array.from({ length: 30 }, (_, index) => ({ at: now - index * 1_000, cpuPercent: 90, memoryUsedBytes: 1,
    memoryTotalBytes: 2 }))
  assert.equal(selectGameBoostPowerPlan({ goal: 'competitive', plans, activePlan: plans[0]!, samples, now })?.plan.guid, 'performance-guid')
  assert.equal(selectGameBoostPowerPlan({ goal: 'competitive', plans, activePlan: plans[0]!, samples: samples.map(sample => ({ ...sample, at: sample.at - 60_000 })), now }), null)
  assert.equal(selectGameBoostPowerPlan({ goal: 'balanced', plans, activePlan: plans[0]!, samples, now }), null)
  assert.equal(selectGameBoostPowerPlan({ goal: 'battery-efficiency', plans, activePlan: plans[1]!, samples: [], now })?.plan.guid, 'balanced-guid')
})
