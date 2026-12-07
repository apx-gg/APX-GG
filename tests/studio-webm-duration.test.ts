import assert from 'node:assert/strict'
import test from 'node:test'
import { withRecordedWebmDuration } from '../src/studio/webmDuration.ts'

test('adds stream duration to Chromium WebM without changing cluster bytes', async () => {
  const prefix = Uint8Array.of(
    0x1a, 0x45, 0xdf, 0xa3, 0x80,
    0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
    0x15, 0x49, 0xa9, 0x66, 0x87,
    0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40,
  )
  const cluster = Uint8Array.of(0x1f, 0x43, 0xb6, 0x75, 0x80)
  const original = new Blob([prefix, cluster], { type: 'video/webm' })
  const fixed = await withRecordedWebmDuration(original, 7260.125)
  const bytes = new Uint8Array(await fixed.arrayBuffer())
  assert.equal(fixed.size, original.size + 11)
  assert.equal(bytes[21], 0x92)
  assert.deepEqual(bytes.slice(prefix.length, prefix.length + 3), Uint8Array.of(0x44, 0x89, 0x88))
  assert.equal(new DataView(bytes.buffer).getFloat64(prefix.length + 3), 7_260_125)
  assert.deepEqual(bytes.slice(-cluster.length), cluster)
  assert.equal(await withRecordedWebmDuration(fixed, 8), fixed)
})
