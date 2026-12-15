import assert from 'node:assert/strict'
import test from 'node:test'
import { createCaptureScene, needsComposition, readSceneArrangement, sceneStorageKey } from '../src/studio/studioScenes.ts'
import { clientToComposition, finishSourceTransform, layerBounds, nudgeSource, sourceAtPoint, transformSource } from '../src/studio/studioSourceTransform.ts'

test('legacy scenes retain direct capture and saved transforms activate composition', (t) => {
  const scene = createCaptureScene('Gameplay')
  const video = scene.layers[0]
  assert.equal(needsComposition([video]), false)
  assert.equal(needsComposition([{ ...video, name: 'Game window' }]), false)
  assert.equal(needsComposition([{ ...video, rotation: 25 }]), true)
  assert.equal(needsComposition([{ ...video, opacity: 0 }]), true)
  assert.equal(needsComposition([{ ...video, rotation: 0, opacity: 100 }]), false)

  scene.layers = [{ ...video, name: 'Game window', rotation: -12, opacity: 72 },
    { id: 'cam', kind: 'camera', cameraRole: 'webcam', deviceId: 'test-camera', visible: true, locked: false,
      x: 85, y: 82, scale: 100, width: 480, height: 270 }]
  const stored = { active: scene.id, scenes: [scene, createCaptureScene('Camera', 'camera')] }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key: string) => key === sceneStorageKey ? JSON.stringify(stored) : null },
  })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  const restored = readSceneArrangement()
  assert.equal(restored.active, stored.active)
  assert.deepEqual(restored.scenes, stored.scenes)
  assert.deepEqual(restored.canvas, { width: 1920, height: 1080 })
})

test('corner resizing holds the opposite corner and preserves aspect ratio unless Shift is held', () => {
  const source = { ...createCaptureScene('Test').layers[0], width: 480, height: 270 }
  const fixed = transformSource(source, 'se', { x: 0, y: 0 }, { x: 240, y: 0 })
  const free = transformSource(source, 'se', { x: 0, y: 0 }, { x: 240, y: 0 }, undefined, true)
  assert.equal(fixed.width, 720)
  assert.equal(fixed.height, 405)
  assert.equal(fixed.x * 19.2 - 360, 720)
  assert.equal(fixed.y * 10.8 - 202.5, 405)
  assert.equal(free.width, 720)
  assert.equal(free.height, 270)
})

test('screen coordinates account for preview scale, position, and letterboxing', () => {
  const compositionPoint = { x: 960, y: 540 }
  const normalPreview = { a: .5, b: 0, c: 0, d: .5, e: 100, f: 60 }
  const zoomedPreview = { a: .625, b: 0, c: 0, d: .625, e: 70, f: 25 }
  const normalClient = { x: compositionPoint.x * normalPreview.a + normalPreview.e, y: compositionPoint.y * normalPreview.d + normalPreview.f }
  const zoomedClient = { x: compositionPoint.x * zoomedPreview.a + zoomedPreview.e, y: compositionPoint.y * zoomedPreview.d + zoomedPreview.f }
  assert.deepEqual(clientToComposition(normalClient, normalPreview), compositionPoint)
  assert.deepEqual(clientToComposition(zoomedClient, zoomedPreview), compositionPoint)
  assert.equal(clientToComposition({ x: 1, y: 1 }, { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0 }), null)
})

test('preview hit testing selects the uppermost visible source and skips hidden sources', () => {
  const background = { ...createCaptureScene('Test').layers[0], id: 'background', width: 1000, height: 700 }
  const webcam = { id: 'webcam', kind: 'camera' as const, cameraRole: 'webcam' as const, deviceId: 'cam', visible: true,
    locked: false, x: 50, y: 50, scale: 100, width: 300, height: 200 }
  const hidden = { ...webcam, id: 'hidden', visible: false, width: 500, height: 400 }
  assert.equal(sourceAtPoint([background, webcam], { x: 960, y: 540 })?.id, 'webcam')
  assert.equal(sourceAtPoint([background, hidden], { x: 960, y: 540 })?.id, 'background')
  assert.equal(sourceAtPoint([background], { x: 1500, y: 900 }), null)
})

test('keyboard nudging moves one or ten canvas pixels and respects locked sources', () => {
  const source = { ...createCaptureScene('Test').layers[0], width: 300, height: 200 }
  const one = nudgeSource(source, 'right')
  const ten = nudgeSource(source, 'down', 10)
  const dragged = transformSource(source, 'move', { x: 500, y: 400 }, { x: 620, y: 280 })
  assert.ok(Math.abs((one.x - source.x) * 1920 / 100 - 1) < 1e-9)
  assert.ok(Math.abs((ten.y - source.y) * 1080 / 100 - 10) < 1e-9)
  assert.ok(Math.abs((dragged.x - source.x) * 1920 / 100 - 120) < 1e-9)
  assert.ok(Math.abs((dragged.y - source.y) * 1080 / 100 + 120) < 1e-9)
  const locked = { ...source, locked: true }
  assert.equal(nudgeSource(locked, 'left'), locked)
})

test('minimum resizing prevents negative dimensions and transforms can be cancelled', () => {
  const source = { ...createCaptureScene('Test').layers[0], width: 480, height: 270 }
  const shrunk = transformSource(source, 'nw', { x: 0, y: 0 }, { x: 10_000, y: 10_000 })
  assert.ok((shrunk.width ?? 0) >= 16)
  assert.ok((shrunk.height ?? 0) >= 16)
  const outside = transformSource(source, 'move', { x: 0, y: 0 }, { x: 2500, y: 1300 })
  assert.ok(outside.x > 100 && outside.y > 100)
  assert.equal(finishSourceTransform(source, outside, true), source)
  assert.equal(finishSourceTransform(source, outside, false), outside)
})

test('Alt edge cropping changes only that edge and rotation respects the source center', () => {
  const source = { ...createCaptureScene('Test').layers[0], width: 480, height: 270 }
  const crop = transformSource(source, 'w', { x: 0, y: 0 }, { x: 120, y: 0 }, undefined, false, true)
  assert.deepEqual(layerBounds(crop), { x: -120, y: -135, width: 360, height: 270 })
  assert.equal(crop.x, 50)
  const rotated = transformSource(crop, 'rotate', { x: 960, y: 430 }, { x: 1070, y: 540 })
  assert.equal(rotated.rotation, 90)
  assert.equal(rotated.edges?.left, 25)
  assert.equal(source.edges, undefined)

  for (const unchanged of [{ ...rotated, locked: true }, { ...rotated, visible: false }]) {
    assert.equal(transformSource(unchanged, 'move', { x: 0, y: 0 }, { x: 100, y: 50 }), unchanged)
    assert.equal(transformSource(unchanged, 'w', { x: 0, y: 0 }, { x: 100, y: 50 }, undefined, false, true), unchanged)
  }
})
