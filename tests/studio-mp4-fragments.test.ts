import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { completeStudioMp4Length } from '../electron/studio/StudioMp4Fragments.ts'

function box(kind: string, size = 0, extended = false) {
  const header = extended ? 16 : 8
  const data = Buffer.alloc(header + size)
  data.writeUInt32BE(extended ? 1 : data.length)
  data.write(kind, 4, 'ascii')
  if (extended) data.writeBigUInt64BE(BigInt(data.length), 8)
  return data
}

test('finds complete MP4 fragments without accepting an interrupted tail', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'apx-fragments-'))
  try {
    const file = join(directory, 'capture.mp4')
    const initialized = Buffer.concat([box('ftyp'), box('moov')])
    const fragment = Buffer.concat([box('moof'), box('mdat', 24, true)])
    await writeFile(file, Buffer.concat([initialized, fragment, fragment, fragment.subarray(0, -1)]))
    assert.equal(await completeStudioMp4Length(file), initialized.length + fragment.length * 2)
    await writeFile(file, Buffer.concat([initialized, box('mdat', 24), box('moof')]))
    assert.equal(await completeStudioMp4Length(file), 0)
  } finally {
    await rm(directory, { recursive: true })
  }
})
