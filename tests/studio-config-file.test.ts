import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readRecoverableJson, writeRecoverableJson } from '../electron/studio/studioConfigFile.ts'

test('Studio configuration writes replace atomically and preserve a previous valid backup', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'apx-studio-config-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'studio-settings.json')
  await writeRecoverableJson(file, { version: 1 })
  await writeRecoverableJson(file, { version: 2 })
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version: 2 })
  assert.deepEqual(JSON.parse(await readFile(`${file}.bak`, 'utf8')), { version: 1 })
})

test('Studio configuration recovers a corrupted primary file from its valid backup', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'apx-studio-recovery-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'studio-settings.json')
  await writeRecoverableJson(file, { version: 1 })
  await writeRecoverableJson(file, { version: 2 })
  await writeFile(file, '{broken')
  assert.deepEqual(await readRecoverableJson(file), { version: 1 })
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version: 1 })
})

test('corrupted configuration without a valid backup is quarantined for recovery', async (t) => {
  const directory = await mkdtemp(path.join(tmpdir(), 'apx-studio-corrupt-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = path.join(directory, 'studio-settings.json')
  await writeFile(file, '{broken')
  assert.equal(await readRecoverableJson(file), null)
  await assert.rejects(readFile(file))
  const files = await (await import('node:fs/promises')).readdir(directory)
  assert.ok(files.some((name) => name.startsWith('studio-settings.json.corrupt-')))
})
