import {guardDefaults} from '../src/rig/frameGuard.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRigDashboardPreferences, rigMetricPath, rigMetricValue, selectRigGraphSamples, summarizeRigMetric, validateRigDashboardPreferencePatch } from '../src/rig/dashboard.ts'

const samples = [
  { at: 10_000, cpuPercent: 25, memoryUsedBytes: 25, memoryTotalBytes: 100 },
  { at: 20_000, cpuPercent: null, memoryUsedBytes: 50, memoryTotalBytes: 100 },
  { at: 30_000, cpuPercent: 75, memoryUsedBytes: null, memoryTotalBytes: 100 },
]

test('Rig graph history selects the requested bounded time window', () => {
  assert.deepEqual(selectRigGraphSamples(samples, 15, 30_000).map(sample => sample.at), [20_000, 30_000])
  assert.deepEqual(selectRigGraphSamples(samples, 900, 30_000, 25_000).map(sample => sample.at), [30_000])
})

test('Rig graph metrics preserve missing readings and summarize measured values', () => {
  assert.equal(rigMetricValue(samples[1], 'cpu'), null)
  assert.equal(rigMetricValue(samples[2], 'memory'), null)
  assert.deepEqual(summarizeRigMetric(samples, 'cpu'), { current: 75, minimum: 25, maximum: 75, average: 50 })
  assert.deepEqual(summarizeRigMetric(samples, 'memory'), { current: 50, minimum: 25, maximum: 50, average: 37.5 })
})

test('Rig graph paths break across unavailable intervals rather than plotting zero', () => {
  assert.equal(rigMetricPath(samples, 'cpu'), 'M0.0 75.0 M300.0 25.0')
  assert.equal(rigMetricPath([], 'cpu'), '')
})

test('extended Rig graphs retain unavailable gaps and normalize throughput to the visible window peak', () => {
  const readings = [
    { at: 1000, cpuPercent: 1, memoryUsedBytes: 1, memoryTotalBytes: 2, gpuPercent: 25, vramUsedBytes: 2, vramTotalBytes: 4,
      encoderPercent: null, gpuTemperatureC: 50, diskReadBytesPerSecond: 1024, diskWriteBytesPerSecond: 1024,
      networkReceiveBytesPerSecond: 0, networkSendBytesPerSecond: 0 },
    { at: 2000, cpuPercent: 1, memoryUsedBytes: 1, memoryTotalBytes: 2, gpuPercent: null, vramUsedBytes: null, vramTotalBytes: null,
      encoderPercent: 0, gpuTemperatureC: null, diskReadBytesPerSecond: 4096, diskWriteBytesPerSecond: 0,
      networkReceiveBytesPerSecond: null, networkSendBytesPerSecond: null },
  ]
  assert.equal(rigMetricValue(readings[0], 'gpu'), 25)
  assert.equal(rigMetricValue(readings[1], 'gpu'), null)
  assert.equal(rigMetricValue(readings[0], 'vram'), 50)
  assert.equal(rigMetricValue(readings[0], 'encoder'), null)
  assert.equal(rigMetricValue(readings[0], 'network'), 0)
  assert.equal(rigMetricValue(readings[1], 'network'), null)
  assert.equal(rigMetricPath(readings, 'disk'), 'M0.0 50.0 L300.0 0.0')
  assert.equal(rigMetricPath(readings, 'temperature'), 'M0.0 58.3')
})

test('Rig dashboard preferences migrate old settings, validate updates and keep graph choices local', () => {
  assert.deepEqual(normalizeRigDashboardPreferences({}), {
    rigInterfaceMode: 'simple', rigAdvancedLayout: 'dashboard', rigGraphHistorySeconds: 60, rigVisibleGraphs: ['cpu', 'memory'],
    rigGraphUpdateSeconds: 1, rigGraphOrder: ['cpu', 'memory', 'gpu', 'vram', 'encoder', 'temperature', 'disk', 'network'], rigGraphColors: {
      cpu: '#dc143c', memory: '#7ea7ff', gpu: '#ef4444', vram: '#a78bfa', encoder: '#f59e0b', temperature: '#fb7185', disk: '#38bdf8', network: '#34d399' },
    rigDashboardDensity: 'comfortable', rigDashboardOrder: ['processor', 'graphics', 'memory', 'storage', 'studio', 'configuration', 'thermals'],
    rigCardSizes: {}, rigTemperatureUnit: 'celsius', rigShowGrid: true, rigShowTooltips: true, rigBackgroundMonitoring: false,
    rigGuard:guardDefaults, rigPerformanceTarget: 'uncapped', rigPerformanceDisplayId: null, rigAutoEvidenceCollection: true,
    rigPerformanceGoal: 'balanced', rigDismissedRecommendations: [], rigIntentionalRecommendations: [],
  })
  assert.deepEqual(validateRigDashboardPreferencePatch({ rigInterfaceMode: 'advanced', rigAdvancedLayout: 'hybrid', rigGraphHistorySeconds: 900, rigVisibleGraphs: ['memory'] }), {
    rigInterfaceMode: 'advanced', rigAdvancedLayout: 'hybrid', rigGraphHistorySeconds: 900, rigVisibleGraphs: ['memory'],
  })
  assert.throws(() => validateRigDashboardPreferencePatch({ rigGraphHistorySeconds: 120 }), /history duration/)
  assert.throws(() => validateRigDashboardPreferencePatch({ rigVisibleGraphs: ['cpu', 'cpu'] }), /graph visibility/)
  assert.deepEqual(validateRigDashboardPreferencePatch({ rigGraphUpdateSeconds: 5, rigDashboardDensity: 'compact', rigTemperatureUnit: 'fahrenheit', rigShowGrid: false,
    rigDashboardOrder: ['thermals', 'processor'], rigCardSizes: { thermals: 'wide' }, rigGraphColors: { cpu: '#123456' } }), {
    rigGraphUpdateSeconds: 5, rigDashboardDensity: 'compact', rigTemperatureUnit: 'fahrenheit', rigShowGrid: false,
    rigDashboardOrder: ['thermals', 'processor', 'graphics', 'memory', 'storage', 'studio', 'configuration'], rigCardSizes: { thermals: 'wide' }, rigGraphColors: { cpu: '#123456' },
  })
  assert.throws(() => validateRigDashboardPreferencePatch({ rigGraphUpdateSeconds: 3 }), /update frequency/)
  assert.throws(() => validateRigDashboardPreferencePatch({ rigGraphColors: { cpu: 'red' } }), /graph colors/)
  assert.throws(() => validateRigDashboardPreferencePatch({ rigDashboardOrder: ['processor', 'processor'] }), /dashboard order/)
  const extended = validateRigDashboardPreferencePatch({ rigVisibleGraphs: ['gpu', 'temperature', 'disk'], rigGraphOrder: ['temperature', 'gpu', 'disk'] })
  assert.deepEqual(extended.rigVisibleGraphs, ['gpu', 'temperature', 'disk'])
  assert.deepEqual(extended.rigGraphOrder?.slice(0, 3), ['temperature', 'gpu', 'disk'])
})

test('Rig performance goals and recommendation decisions persist through validated local settings', () => {
  const settings = normalizeRigDashboardPreferences({
    rigPerformanceGoal: 'battery-efficiency',
    rigDismissedRecommendations: ['pressure:memory', 'pressure:memory', 3],
    rigIntentionalRecommendations: ['power-plan:quiet'],
  })
  assert.equal(settings.rigPerformanceGoal, 'battery-efficiency')
  assert.deepEqual(settings.rigDismissedRecommendations, ['pressure:memory'])
  assert.deepEqual(settings.rigIntentionalRecommendations, ['power-plan:quiet'])
  assert.throws(() => validateRigDashboardPreferencePatch({ rigPerformanceGoal: 'unlimited-fps' }), /performance goal/i)
  assert.throws(() => validateRigDashboardPreferencePatch({ rigDismissedRecommendations: ['x', 'x'] }), /preference/i)
})
