import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSystemConfigurationSnapshot } from '../src/rig/systemAudit.ts'

test('system audit preserves supported, unsupported and unavailable states without fabricating values', () => {
  const snapshot = normalizeSystemConfigurationSnapshot({
    gameMode: { status: 'available', value: { enabled: true, autoGameMode: false } },
    gpuScheduling: { status: 'unsupported', value: 'enabled', detail: 'Provider unavailable.' },
    memoryPressurePercent: { status: 'available', value: 0 },
    storageContention: { status: 'unavailable', value: { readBytesPerSecond: 0, writeBytesPerSecond: 0, activePercent: 0 } },
  }, 100)
  assert.deepEqual(snapshot.gameMode.value, { enabled: true, autoGameMode: false })
  assert.equal(snapshot.gpuScheduling.value, null)
  assert.equal(snapshot.gpuScheduling.status, 'unsupported')
  assert.equal(snapshot.memoryPressurePercent.value, 0)
  assert.equal(snapshot.storageContention.value, null)
})

test('system audit rejects malformed values and reports unknown fields unavailable', () => {
  const snapshot = normalizeSystemConfigurationSnapshot({
    activePowerPlan: { status: 'available', value: { guid: 3, name: 'bad', active: true } },
    startupApplications: { status: 'available', value: [{ name: 'broken', enabled: 'yes' }] },
    pendingSystemRestart: { status: 'mystery', value: true },
  }, 200)
  assert.equal(snapshot.activePowerPlan.value, null)
  assert.equal(snapshot.startupApplications.value, null)
  assert.equal(snapshot.pendingSystemRestart.status, 'unavailable')
  assert.equal(snapshot.pendingSystemRestart.value, null)
})

test('startup audit can list entries without claiming their enabled state is known', () => {
  const snapshot = normalizeSystemConfigurationSnapshot({ startupApplications: { status: 'available', value: [
    { name: 'Example', publisher: null, location: 'HKCU Run', command: 'example.exe', user: 'Current user', enabled: null },
  ] } }, 250)
  assert.equal(snapshot.startupApplications.status, 'available')
  assert.equal(snapshot.startupApplications.value?.[0]?.enabled, null)
})

test('manual rescans report changes to configuration sections but ignore live telemetry changes', () => {
  const first = normalizeSystemConfigurationSnapshot({
    gameMode: { status: 'available', value: { enabled: true, autoGameMode: true } },
    backgroundResources: { status: 'available', value: { apxCpuPercent: 2, apxWorkingSetBytes: 100, sampleIntervalMs: 1000 } },
  }, 1000)
  const next = normalizeSystemConfigurationSnapshot({
    gameMode: { status: 'available', value: { enabled: false, autoGameMode: true } },
    backgroundResources: { status: 'available', value: { apxCpuPercent: 4, apxWorkingSetBytes: 200, sampleIntervalMs: 1000 } },
  }, 2000, first)
  assert.deepEqual(next.changedSections, ['gameMode'])
  assert.equal(next.previousScanAt, 1000)
})

test('system audit snapshot is versioned and malformed roots normalize to unavailable readings', () => {
  const snapshot = normalizeSystemConfigurationSnapshot(null, 3000)
  assert.equal(snapshot.schemaVersion, 1)
  assert.equal(snapshot.scannedAt, 3000)
  assert.equal(snapshot.gameMode.status, 'unavailable')
  assert.equal(snapshot.gameMode.value, null)
})
