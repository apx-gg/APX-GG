import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nativeReplaySegments } from '../electron/studio/StudioNativeReplay.ts'

test('native replay keeps the completed segments that overlap the requested window', () => {
  const manifest = [
    'segment-00000000.mp4,0,2',
    'segment-00000001.mp4,2,4',
    'segment-00000002.mp4,4,6',
    'segment-00000003.mp4,6,8',
    'segment-00000004.mp4,8,10',
  ].join('\r\n')
  assert.deepEqual(nativeReplaySegments(manifest, 4), [
    { name: 'segment-00000003.mp4', start: 6, end: 8 },
    { name: 'segment-00000004.mp4', start: 8, end: 10 },
  ])
  assert.equal(nativeReplaySegments(manifest, 5)[0].start, 4)
})

test('native replay ignores unfinished segments and paths outside its workspace', () => {
  assert.deepEqual(nativeReplaySegments([
    '../segment-00000000.mp4,0,2',
    'segment-00000001.mp4,2,4',
    'segment-00000002.mp4,4,',
    'segment-00000003.mp4,,18',
    'segment-00000004.mp4,5,5',
  ].join('\n'), 15), [{ name: 'segment-00000001.mp4', start: 2, end: 4 }])
})
