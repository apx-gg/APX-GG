import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { verifyUpdateAssets } from '../scripts/verify-update-assets.mjs'

test('verifies stable updater feed against the installer hash and block map', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'apx-update-assets-'))
  try {
    const version = '1.2.3'
    const name = `APX-${version}-win-x64-engine.exe`
    const bytes = Buffer.from('signed installer fixture')
    const sha512 = createHash('sha512').update(bytes).digest('base64')
    await writeFile(path.join(directory, name), bytes)
    await writeFile(`${path.join(directory, name)}.blockmap`, 'blockmap')
    await writeFile(path.join(directory, 'latest.yml'), `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: ${sha512}\n    size: ${bytes.length}\npath: ${name}\nsha512: ${sha512}\n`)
    assert.equal((await verifyUpdateAssets(version, directory)).installerName, name)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('rejects feeds with a mismatched installer digest', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'apx-update-assets-'))
  try {
    const version = '1.2.3'
    const name = `APX-${version}-win-x64-engine.exe`
    await writeFile(path.join(directory, name), 'installer')
    await writeFile(`${path.join(directory, name)}.blockmap`, 'blockmap')
    await writeFile(path.join(directory, 'latest.yml'), `version: ${version}\nfiles:\n  - url: ${name}\n    sha512: wrong\n    size: 9\npath: ${name}\nsha512: wrong\n`)
    await assert.rejects(verifyUpdateAssets(version, directory), /does not match/)
  } finally { await rm(directory, { recursive: true, force: true }) }
})
