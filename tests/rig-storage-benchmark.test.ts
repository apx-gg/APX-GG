import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { validateRigStorageBenchmark } from '../src/rig/storageBenchmark.ts'
import { runRigStorageBenchmark } from '../electron/studio/RigStorageBenchmark.ts'

test('storage benchmark rejects active recording, unsupported sizes and insufficient space', () => {
  assert.match(validateRigStorageBenchmark(10 ** 9, 16 * 1024 ** 2, true)!, /Stop recording/)
  assert.match(validateRigStorageBenchmark(10 ** 9, 15 * 1024 ** 2, false)!, /supported/)
  assert.match(validateRigStorageBenchmark(100, 16 * 1024 ** 2, false)!, /free space/)
  assert.equal(validateRigStorageBenchmark(10 ** 9, 16 * 1024 ** 2, false), null)
})

test('storage benchmark measures temporary reads/writes and removes only its own file', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'apx-rig-benchmark-test-'))
  try {
    const result = await runRigStorageBenchmark(directory, 16 * 1024 ** 2, false, new AbortController().signal)
    assert.equal(result.sizeBytes, 16 * 1024 ** 2)
    assert.ok((result.writeMegabytesPerSecond ?? 0) > 0)
    assert.ok((result.readMegabytesPerSecond ?? 0) > 0)
    assert.deepEqual(await readdir(directory), [])
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('cancelled storage benchmark creates no file', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'apx-rig-benchmark-cancel-'))
  const controller = new AbortController()
  controller.abort()
  try {
    await assert.rejects(runRigStorageBenchmark(directory, 16 * 1024 ** 2, false, controller.signal), /abort/i)
    assert.deepEqual(await readdir(directory), [])
  } finally { await rm(directory, { recursive: true, force: true }) }
})
