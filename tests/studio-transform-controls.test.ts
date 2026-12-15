import assert from 'node:assert/strict'
import test from 'node:test'
import { createCaptureScene, layerCrop, patchSceneLayer, readSceneArrangement, sceneStorageKey, type CaptureLayer } from '../src/studio/studioScenes.ts'
import { snapRotation, snapSourceAlignment, transformSource } from '../src/studio/studioSourceTransform.ts'
import { StudioTransformHistory } from '../src/studio/studioTransformHistory.ts'

function camera(patch: Partial<CaptureLayer> = {}): CaptureLayer {
  return { id: 'cam', kind: 'camera', cameraRole: 'webcam', deviceId: 'physical-cam', visible: true, locked: false,
    x: 50, y: 50, scale: 100, width: 400, height: 240, ...patch } as CaptureLayer
}

test('crop input and interactive crop remain valid and never remove the whole source', () => {
  const original = camera()
  const cropped = transformSource(original, 'w', { x: 0, y: 0 }, { x: 10_000, y: 0 }, undefined, false, true)
  const edges = layerCrop(cropped)
  assert.equal(edges.left + edges.right, 98)
  assert.ok((1 - (edges.left + edges.right) / 100) > 0)
  assert.deepEqual(layerCrop(camera({ edges: { left: 120, right: 120, top: -3, bottom: 110 } })),
    { left: 98, right: 0, top: 0, bottom: 98 })
  assert.deepEqual(layerCrop({ ...createCaptureScene('Legacy').layers[0], crop: 100 } as CaptureLayer),
    { left: 49, right: 49, top: 49, bottom: 49 })
})

test('rotation snaps near 15 degree increments and supports free rotation', () => {
  assert.equal(snapRotation(44), 45)
  assert.equal(snapRotation(41), 41)
  const source = camera()
  const snapped = transformSource(source, 'rotate', { x: 960, y: 440 }, { x: 1033, y: 472 })
  const free = transformSource(source, 'rotate', { x: 960, y: 440 }, { x: 1033, y: 472 }, undefined, true, false, false)
  assert.equal(snapped.rotation, 45)
  assert.ok(Math.abs((free.rotation ?? 0) - 47) < 1)
})

test('aspect-ratio locking constrains edge resizing unless Shift is held', () => {
  const source = camera({ aspectLocked: true })
  const locked = transformSource(source, 'e', { x: 0, y: 0 }, { x: 100, y: 0 })
  const free = transformSource(source, 'e', { x: 0, y: 0 }, { x: 100, y: 0 }, undefined, true)
  assert.equal((locked.width ?? 0) / (locked.height ?? 1), 400 / 240)
  assert.equal(locked.y, source.y)
  assert.equal(free.width, 500)
  assert.equal(free.height, 240)
})

test('alignment snapping targets canvas edges and other sources, and Ctrl bypasses it', () => {
  const source = camera({ x: 209 * 100 / 1920, y: 300 * 100 / 1080 })
  const canvasSnap = snapSourceAlignment([source], source, undefined, 12)
  assert.ok(Math.abs(canvasSnap.layer.x * 1920 / 100 - 200) < 1e-8)
  assert.equal(canvasSnap.guides.x, 0)

  const peer = camera({ id: 'peer', x: 500 * 100 / 1920, y: 300 * 100 / 1080 })
  const nearPeer = { ...source, x: (peer.x * 1920 / 100 + 200 + 9) * 100 / 1920 }
  const peerSnap = snapSourceAlignment([peer, nearPeer], nearPeer, undefined, 12)
  assert.ok(Math.abs(peerSnap.layer.x * 1920 / 100 - (peer.x * 1920 / 100 + 200)) < 1e-8)
  assert.equal(peerSnap.guides.x, peer.x * 1920 / 100)
  const bypass = snapSourceAlignment([source], source, undefined, 12, true)
  assert.equal(bypass.layer, source)
  assert.deepEqual(bypass.guides, {})
  assert.equal(snapSourceAlignment([source], source, undefined, 0).layer, source)
})

test('mirror, opacity, aspect lock, position and crop values survive scene serialization', (t) => {
  const scene = createCaptureScene('Gameplay')
  scene.layers = [{ ...camera({ flipX: true, flipY: true, opacity: 63, aspectLocked: true, x: 22.5,
    edges: { left: 8, right: 4, top: 3, bottom: 2 }, rotation: -34 }), id: 'camera' }]
  const stored = { active: scene.id, scenes: [scene] }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => key === sceneStorageKey ? JSON.stringify(stored) : null,
  } })
  t.after(() => previous ? Object.defineProperty(globalThis, 'localStorage', previous) : Reflect.deleteProperty(globalThis, 'localStorage'))
  const restored = readSceneArrangement().scenes[0].layers[0]
  assert.equal(restored.flipX, true)
  assert.equal(restored.flipY, true)
  assert.equal(restored.opacity, 63)
  assert.equal(restored.aspectLocked, true)
  assert.equal(restored.rotation, -34)
  assert.deepEqual(layerCrop(restored), { left: 8, right: 4, top: 3, bottom: 2 })
})

test('transform inspector patches synchronize the selected layer composition values', () => {
  const original = camera()
  const layers = [original, camera({ id: 'other', x: 20 })]
  const updated = patchSceneLayer(layers, 'cam', { x: 14.25, width: 512, height: 288, rotation: 30,
    opacity: 72, edges: { left: 10, right: 5, top: 2, bottom: 3 }, flipX: true })
  assert.equal(updated[0].x, 14.25)
  assert.equal(updated[0].width, 512)
  assert.equal(updated[0].height, 288)
  assert.equal(updated[0].rotation, 30)
  assert.equal(updated[0].opacity, 72)
  assert.equal(updated[0].flipX, true)
  assert.deepEqual(layerCrop(updated[0]), { left: 10, right: 5, top: 2, bottom: 3 })
  assert.equal(updated[1], layers[1])
  assert.equal(original.x, 50)
})

test('bounded transform history undoes and redoes one committed interaction at a time', () => {
  const history = new StudioTransformHistory<CaptureLayer[]>(2)
  const first = [camera({ x: 10 })]
  const second = [camera({ x: 20 })]
  const third = [camera({ x: 30 })]
  history.record(first)
  history.record(second)
  history.record(third)
  assert.equal(history.canUndo, true)
  const undone = history.undo([camera({ x: 40 })])
  assert.deepEqual(undone, third)
  const redone = history.redo(undone!)
  assert.deepEqual(redone, [camera({ x: 40 })])
  history.record([camera({ x: 50 })])
  assert.equal(history.canRedo, false)
})
