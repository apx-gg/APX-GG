import assert from 'node:assert/strict'
import test from 'node:test'
import { identifyClipContainer } from '../src/lib/clipUpload.ts'

function mp4(brand = 'isom') {
  const header = new Uint8Array(16)
  header.set([0, 0, 0, 16], 0)
  header.set([...brand].map((character) => character.charCodeAt(0)), 8)
  header.set([...`ftyp`].map((character) => character.charCodeAt(0)), 4)
  return header
}

test('recognizes MP4 bytes and does not rely only on the file extension', () => {
  assert.deepEqual(identifyClipContainer('match.mp4', 'video/mp4', mp4()), { mimeType: 'video/mp4', extension: 'mp4' })
  assert.throws(() => identifyClipContainer('match.webm', 'video/webm', mp4()), /does not match/)
})

test('recognizes WebM EBML signature', () => {
  const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82])
  assert.deepEqual(identifyClipContainer('match.webm', 'video/webm', bytes), { mimeType: 'video/webm', extension: 'webm' })
})

test('rejects MOV containers and unsupported or incomplete signatures', () => {
  assert.throws(() => identifyClipContainer('capture.mov', 'video/quicktime', mp4('qt  ')), /MOV files/)
  assert.throws(() => identifyClipContainer('unknown.bin', '', new Uint8Array([1, 2, 3, 4])), /not a supported/)
})
