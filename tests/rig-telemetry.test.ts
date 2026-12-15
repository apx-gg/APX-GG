import test from 'node:test'
import assert from 'node:assert/strict'
import { appendBoundedSample, calculateCpuReading } from '../src/rig/telemetry.ts'

test('CPU telemetry calculates aggregate and per-core utilization from valid deltas', () => {
  const reading = calculateCpuReading([{ idle: 20, total: 100 }, { idle: 30, total: 100 }],
    [{ idle: 30, total: 200 }, { idle: 40, total: 200 }])
  assert.equal(reading.totalPercent, 90)
  assert.deepEqual(reading.perCorePercent, [90, 90])
})

test('CPU telemetry leaves first, changed-topology and invalid intervals unavailable', () => {
  assert.deepEqual(calculateCpuReading(null, [{ idle: 1, total: 2 }]), { totalPercent: null, perCorePercent: [] })
  assert.equal(calculateCpuReading([{ idle: 1, total: 2 }], [{ idle: 2, total: 3 }, { idle: 2, total: 3 }]).totalPercent, null)
  assert.equal(calculateCpuReading([{ idle: 3, total: 2 }], [{ idle: 2, total: 3 }]).totalPercent, null)
})

test('resource history stays bounded', () => {
  assert.deepEqual(appendBoundedSample([1, 2, 3], 4, 3), [2, 3, 4])
  assert.deepEqual(appendBoundedSample([1], 2, 0), [2])
})
