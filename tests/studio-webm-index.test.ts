import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createStudioExportFile } from '../electron/studio/StudioExportFile.ts'
import { withRecordedWebmDuration } from '../src/studio/webmDuration.ts'

test('WebM finalization indexes SimpleBlock and BlockGroup keyframes', async (t) => {
  const folder = await mkdtemp(path.join(tmpdir(), 'apx-webm-index-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const destination = path.join(folder, 'index.webm')
  const output = await createStudioExportFile(destination, 'webm')
  const bytes = Buffer.from([
    '1a45dfa380', '1853806701ffffffffffffff',
    '1549a966872ad7b1830f4240', '1654ae6b88ae86d78101838101',
    '1f43b67501ffffffffffffff', 'e78100', 'a38481000080',
    '1f43b67501ffffffffffffff', 'e78201f4', 'a086a18481000000',
  ].join(''), 'hex')
  const recording = await withRecordedWebmDuration(new Blob([bytes]), 0.6, true)
  await output.write(new Uint8Array(await recording.arrayBuffer()))
  await output.seal(true)
  await output.publish()
  const finalized = await readFile(destination)
  assert.equal(finalized.subarray(17, 21).toString('hex'), '114d9b74')
  assert.equal(finalized.indexOf(Buffer.from('01ffffffffffffff', 'hex')), -1)
  const cues = finalized.lastIndexOf(Buffer.from('1c53bb6b', 'hex'))
  assert.ok(cues > 145)
  assert.ok(finalized.subarray(cues).includes(Buffer.from('b38100', 'hex')))
  assert.ok(finalized.subarray(cues).includes(Buffer.from('b38201f4', 'hex')))
})
