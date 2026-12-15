import assert from 'node:assert/strict'
import test from 'node:test'
import { moveSceneEntry, type CaptureLayer } from '../src/studio/studioScenes.ts'
import { releaseUnusedResources, sceneResourceIds, sharePendingInitialization, visibleSceneLayers } from '../src/studio/studioSceneResources.ts'

function layer(id: string, patch: Partial<CaptureLayer> = {}): CaptureLayer {
  return { id, kind: 'video', visible: true, locked: false, x: 50, y: 50, scale: 100, crop: 0, grayscale: false, ...patch } as CaptureLayer
}

test('simultaneous scene composition keeps visible layer order and skips hidden or transparent sources', () => {
  const layers = [layer('game'), layer('cam', { kind: 'camera', deviceId: 'cam-1', cameraRole: 'webcam', x: 80, y: 80 }),
    layer('off', { visible: false }), layer('clear', { opacity: 0 })]
  assert.deepEqual(visibleSceneLayers(layers).map(({ id }) => id), ['game', 'cam'])
  assert.deepEqual(moveSceneEntry(layers, 1, 1).map(({ id }) => id), ['game', 'off', 'cam', 'clear'])
  assert.deepEqual(visibleSceneLayers(moveSceneEntry(layers, 1, 1)).map(({ id }) => id), ['game', 'cam'])
})

test('hidden layers retain capture resources while removing the last reference releases them', () => {
  const hiddenCamera = layer('camera-layer', { kind: 'camera', deviceId: 'physical-1', cameraRole: 'webcam', visible: false })
  const duplicateCamera = layer('camera-copy', { kind: 'camera', deviceId: 'physical-1', cameraRole: 'handcam' })
  const capture = layer('capture-layer', { kind: 'capture', captureId: 'capture-1', captureType: 'window' })
  const retained = sceneResourceIds([hiddenCamera, duplicateCamera, capture], 'camera')
  assert.deepEqual([...retained], ['physical-1'])
  assert.deepEqual([...sceneResourceIds([capture], 'capture')], ['capture-1'])

  const resources = new Map([['physical-1', { stopped: false }], ['unused', { stopped: false }]])
  const released: string[] = []
  releaseUnusedResources(resources, retained, (resource) => { resource.stopped = true; released.push('unused') })
  assert.deepEqual([...resources.keys()], ['physical-1'])
  assert.deepEqual(released, ['unused'])
  assert.equal(resources.get('physical-1')?.stopped, false)
})

test('concurrent requests for the same physical camera share one initialization', async () => {
  const pending = new Map<string, Promise<{ deviceId: string }>>()
  let attempts = 0
  const initialize = async () => { attempts++; await Promise.resolve(); return { deviceId: 'physical-1' } }
  const [first, second] = await Promise.all([
    sharePendingInitialization('physical-1', pending, initialize),
    sharePendingInitialization('physical-1', pending, initialize),
  ])
  assert.equal(first, second)
  assert.equal(attempts, 1)
  assert.equal(pending.size, 0)
})

test('failed source initialization propagates its error and remains retryable', async () => {
  const pending = new Map<string, Promise<string>>()
  const expected = new Error('permission denied')
  await assert.rejects(sharePendingInitialization('camera-2', pending, async () => { throw expected }), expected)
  assert.equal(pending.size, 0)
  assert.equal(await sharePendingInitialization('camera-2', pending, async () => 'connected'), 'connected')
})

test('removing one source leaves unrelated camera and capture resource references intact', () => {
  const camera = layer('camera-layer', { kind: 'camera', deviceId: 'camera-1', cameraRole: 'webcam' })
  const capture = layer('capture-layer', { kind: 'capture', captureId: 'display-1', captureType: 'display' })
  const afterRemove = [camera, capture].filter(({ id }) => id !== 'capture-layer')
  assert.deepEqual([...sceneResourceIds(afterRemove, 'camera')], ['camera-1'])
  assert.deepEqual([...sceneResourceIds(afterRemove, 'capture')], [])
})
