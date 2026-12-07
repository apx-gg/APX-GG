import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createStudioExportFile, planStudioExport } from '../electron/studio/StudioExportFile.ts'

test('Studio export only publishes finalized bytes and leaves the source intact', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'apx-export-test-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const source = join(folder, 'recording.mp4')
  const destination = join(folder, 'export.mp4')
  await writeFile(source, 'original')
  await assert.rejects(createStudioExportFile(source, 'mp4'), /already exists/)
  const output = await createStudioExportFile(destination, 'mp4')
  await output.write(Buffer.from('first'))
  await output.write(Buffer.from('second'))
  await assert.rejects(output.publish(), /not been finalized/)
  await assert.rejects(readFile(destination), { code: 'ENOENT' })
  assert.equal((await output.seal()).size, 11)
  await assert.rejects(readFile(destination), { code: 'ENOENT' })
  await output.publish()
  assert.equal(await readFile(destination, 'utf8'), 'firstsecond')
  assert.equal(await readFile(source, 'utf8'), 'original')
  assert.deepEqual((await readdir(folder)).sort(), ['export.mp4', 'recording.mp4'])
})

test('Studio export cleans up cancellations and protects a destination created mid-export', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'apx-export-test-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const destination = join(folder, 'export.webm')
  const cancelled = await createStudioExportFile(destination, 'webm')
  await assert.rejects(cancelled.seal(), /empty/)
  await cancelled.write(Buffer.from('partial'))
  await cancelled.abort()
  assert.deepEqual(await readdir(folder), [])
  const output = await createStudioExportFile(destination, 'webm')
  await output.write(Buffer.from('rendered'))
  await output.seal()
  await writeFile(destination, 'created while rendering')
  await assert.rejects(output.publish(), /already exists/)
  await output.abort()
  assert.equal(await readFile(destination, 'utf8'), 'created while rendering')
  assert.deepEqual(await readdir(folder), ['export.webm'])
})

test('Studio resolves duplicate names and invalid destinations in preflight', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'apx-export-plan-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  await writeFile(join(folder, 'clip.mp4'), 'one')
  await writeFile(join(folder, 'clip (2).mp4'), 'two')
  assert.equal(await planStudioExport(folder, 'clip.mp4', 1, true), join(folder, 'clip (3).mp4'))
  await assert.rejects(planStudioExport(folder, 'clip.mp4', 1, false), /filename is taken/)
  await assert.rejects(planStudioExport(folder, 'CON.mp4', 1, false), /valid filename/)
  await assert.rejects(planStudioExport(join(folder, 'missing'), 'clip.mp4', 1, true), { code: 'ENOENT' })
  await assert.rejects(planStudioExport(folder, 'clip.mp4', Number.MAX_SAFE_INTEGER, true), /lacks space/)
})

test('Studio rechecks replacement authorization before exchanging complete files', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'apx-export-replace-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const destination = join(folder, 'clip.mp4')
  await writeFile(destination, 'verified export')
  const verify = async () => {
    if (await readFile(destination, 'utf8') !== 'verified export') throw new Error('Output changed')
  }
  const rejected = await createStudioExportFile(destination, 'mp4', verify)
  await rejected.write(Buffer.from('replacement'))
  await rejected.seal()
  await writeFile(destination, 'changed')
  await assert.rejects(rejected.publish(), /Output changed/)
  await rejected.abort()
  assert.equal(await readFile(destination, 'utf8'), 'changed')

  await writeFile(destination, 'verified export')
  const output = await createStudioExportFile(destination, 'mp4', verify)
  await output.write(Buffer.from('replacement'))
  await output.seal()
  await output.publish()
  assert.equal(await readFile(destination, 'utf8'), 'replacement')
})
