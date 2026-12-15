import assert from 'node:assert/strict'
import test from 'node:test'
import { measuredCounterFps } from '../src/studio/studioMetrics.ts'

test('native counter telemetry reports measured frame rate from the media clock', () => {
  assert.equal(measuredCounterFps(0, 60, 0, 10_000_000), 60)
  assert.equal(measuredCounterFps(120, 150, 10_000_000, 15_000_000), 60)
})

test('native counter telemetry leaves missing, backwards, and paused clock intervals unavailable', () => {
  assert.equal(measuredCounterFps(0, 1, 0, 0), null)
  assert.equal(measuredCounterFps(10, 9, 0, 10_000_000), null)
  assert.equal(measuredCounterFps(10, 10, 10_000_000, 10_000_000), null)
  assert.equal(measuredCounterFps(Number.NaN, 10, 0, 10_000_000), null)
})
