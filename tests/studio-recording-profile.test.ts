import assert from 'node:assert/strict'
import test from 'node:test'
import { recommendStudioOutput } from '../src/studio/recordingProfile.ts'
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
