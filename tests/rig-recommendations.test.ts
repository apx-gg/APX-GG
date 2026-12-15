import test from 'node:test'
import assert from 'node:assert/strict'
import { buildRigRecommendations, type RigRecommendationContext, type RigRecommendation } from '../src/rig/recommendations.ts'
import { normalizeSystemConfigurationSnapshot } from '../src/rig/systemAudit.ts'

const snapshot = normalizeSystemConfigurationSnapshot({
  gameMode: { status: 'available', value: { enabled: true, autoGameMode: true } },
  activePowerPlan: { status: 'available', value: { guid: 'balanced-id', name: 'Balanced', active: true } },
  availablePowerPlans: { status: 'available', value: [
    { guid: 'balanced-id', name: 'Balanced', active: true },
    { guid: 'high-id', name: 'High performance', active: false },
  ] },
  memoryPressurePercent: { status: 'available', value: 0 },
}, 10)

const context = (patch: Partial<RigRecommendationContext> = {}): RigRecommendationContext => ({
  goal: 'competitive', system: snapshot, cpuPercent: null, cpuSamples: [], memoryAvailableBytes: null,
  memoryTotalBytes: null, gpuPercent: null, gpuName: null, dedicatedGpuMemoryUsedBytes: null,
  dedicatedGpuMemoryCapacityBytes: null, diskActivePercent: null, batteryPower: false, ...patch,
})

function assertCompleteRecommendation(item: RigRecommendation) {
  assert.ok(item.id)
  assert.ok(item.condition)
  assert.ok(item.evidence.length)
  assert.ok(item.currentConfiguration)
  assert.ok(item.proposedConfiguration)
  assert.ok(item.expectedBenefit)
  assert.ok(item.disadvantages.length)
  assert.ok(['low', 'medium', 'high'].includes(item.confidence))
  assert.ok(item.requiredPermissions)
  assert.ok(typeof item.reversible === 'boolean')
  assert.ok(item.verificationMethod)
}

test('recommendations are specific to supported hardware configuration and avoid guaranteed gains', () => {
  const [item] = buildRigRecommendations(context())
  assert.equal(item.id, 'power-plan:high-id')
  assert.equal(item.currentConfiguration, 'Balanced')
  assert.equal(item.proposedConfiguration, 'High performance')
  assertCompleteRecommendation(item)
  assert.match(item.expectedBenefit, /has no benchmark evidence/i)
  assert.ok(!JSON.stringify(item).match(/guaranteed|\+\d+% fps/i))
})

test('does not recommend a battery-oriented power plan while on AC or when already active', () => {
  assert.deepEqual(buildRigRecommendations(context({ goal: 'battery-efficiency', batteryPower: false })), [])
  const battery = normalizeSystemConfigurationSnapshot({
    activePowerPlan: { status: 'available', value: { guid: 'high-id', name: 'High performance', active: true } },
    availablePowerPlans: { status: 'available', value: [
      { guid: 'high-id', name: 'High performance', active: true },
      { guid: 'balanced-id', name: 'Balanced', active: false },
    ] },
  }, 10)
  const items = buildRigRecommendations(context({ goal: 'battery-efficiency', system: battery, batteryPower: true }))
  assert.equal(items.length, 1)
  assert.equal(items[0].proposedConfiguration, 'Balanced')
})

test('resource recommendations require sustained or clearly measured pressure', () => {
  const shortSpike = buildRigRecommendations(context({ gpuPercent: 99, gpuName: 'Adapter A' }))
  const gpu = shortSpike.find(item => item.id === 'resource:gpu-saturation')
  assert.ok(gpu)
  assert.equal(gpu.confidence, 'low')
  assert.ok(gpu.evidence[0].includes('Adapter A'))
  assert.ok(gpu.expectedBenefit.includes('may'))

  const sustained = buildRigRecommendations(context({ memoryAvailableBytes: 500, memoryTotalBytes: 10_000,
    cpuSamples: Array.from({ length: 30 }, (_, index) => index < 20 ? 97 : 40) }))
  assert.ok(sustained.some(item => item.id === 'resource:memory-cpu-pressure'))
  assert.ok(!buildRigRecommendations(context({ memoryAvailableBytes: 0, memoryTotalBytes: 10_000, cpuSamples: [100] }))
    .some(item => item.id === 'resource:memory-cpu-pressure'))
})

test('unsupported and unavailable audit values remain unavailable and do not create false recommendations', () => {
  const unavailable = normalizeSystemConfigurationSnapshot({
    gameMode: { status: 'unsupported', value: { enabled: true, autoGameMode: true } },
    activePowerPlan: { status: 'unavailable', value: { guid: 'x', name: 'High performance', active: true } },
    availablePowerPlans: { status: 'unavailable', value: [{ guid: 'y', name: 'High performance', active: false }] },
  }, 10)
  const items = buildRigRecommendations(context({ system: unavailable }))
  assert.ok(items.some(item => item.id === 'configuration:game-mode-unavailable'))
  assert.ok(!items.some(item => item.id.startsWith('power-plan:')))
  items.forEach(assertCompleteRecommendation)
})

test('VRAM guidance requires a valid measured capacity and stays advisory', () => {
  assert.equal(buildRigRecommendations(context({ dedicatedGpuMemoryUsedBytes: 99, dedicatedGpuMemoryCapacityBytes: 0 })).length, 1)
  const result = buildRigRecommendations(context({ dedicatedGpuMemoryUsedBytes: 99, dedicatedGpuMemoryCapacityBytes: 100 }))
  const vram = result.find(item => item.id === 'resource:vram-pressure')
  assert.ok(vram)
  assert.equal(vram.status, 'informational')
  assertCompleteRecommendation(vram)
})
