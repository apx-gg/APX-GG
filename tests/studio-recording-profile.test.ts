import assert from 'node:assert/strict'
import test from 'node:test'
import { recommendStudioOutput, studioBackgroundPolicy, studioMediaBudget } from '../src/studio/recordingProfile.ts'
import { DEFAULT_STUDIO_SETTINGS } from '../src/studio/types.ts'
import type { StudioSystemInfo } from '../src/studio/types.ts'

const desktop: StudioSystemInfo = {
  platform: 'win32',
  operatingSystem: 'Windows',
  cpuModel: null,
  logicalCores: 16,
  memoryTotalBytes: 32 * 1024 ** 3,
  memoryAvailableBytes: null,
  hardwareVideoEncoding: true,
  displays: [{ id: '1', label: 'Display 1', width: 2560, height: 1440, refreshRate: 144, scaleFactor: 1.5, primary: true }],
}

test('uses physical display resolution on a high-DPI Windows rig', () => {
  assert.deepEqual(recommendStudioOutput(desktop, 'quality-first'), {
    height: 2160, frameRate: 60, bitrateMbps: 55, codec: 'auto',
  })
})

test('limits recording load on low-memory or limited-core PCs', () => {
  assert.deepEqual(recommendStudioOutput({ ...desktop, logicalCores: 4, hardwareVideoEncoding: false }, 'quality-first'), {
    height: 720, frameRate: 30, bitrateMbps: 8, codec: 'auto',
  })
})

test('respects gameplay-first mode and avoids targeting 60 fps on a 30 Hz display', () => {
  assert.equal(recommendStudioOutput(desktop, 'gameplay-first').frameRate, 30)
  const display = { ...desktop.displays[0], refreshRate: 30 }
  assert.equal(recommendStudioOutput({ ...desktop, displays: [display] }, 'balanced').frameRate, 30)
})

test('uses the selected source rather than upscaling a small capture to the primary display target', () => {
  const window = { width: 1280, height: 720 }
  assert.equal(recommendStudioOutput(desktop, 'quality-first', window).height, 720)
})

test('replay estimates honor manual bitrate and measure the configured duration without changing it', () => {
  const recommended = recommendStudioOutput(desktop, 'balanced')
  const settings = { ...DEFAULT_STUDIO_SETTINGS, replayDurationSeconds: 90, output: { ...recommended, bitrateMbps: 20 } }
  const budget = studioMediaBudget(settings, recommended)
  assert.equal(budget.videoMbps, 20)
  assert.ok(budget.replayBytes > 225_000_000)
  assert.ok(budget.replayBytes < 240_000_000)
  assert.equal(settings.replayDurationSeconds, 90)
  const native = { ...settings, recordingBackend: 'native', nativeAudio: 'system+mic' } as const
  assert.equal(studioMediaBudget(native, recommended).videoMbps, 8)
  assert.ok(studioMediaBudget(native, recommended).replayBytes > studioMediaBudget({ ...native, nativeAudio: 'none' }, recommended).replayBytes)
})

test('gameplay scheduling lowers only the optional waveform workload and respects manual output', () => {
  assert.deepEqual(studioBackgroundPolicy(false, 'gameplay-first', false, true, false),
    { protectGameplay: true, waveformThreads: 1, waveformQueueLimit: 4 })
  assert.equal(studioBackgroundPolicy(false, 'gameplay-first', true, true, false).protectGameplay, false)
  assert.equal(studioBackgroundPolicy(true, 'balanced', true, false, false).protectGameplay, true)
})
