import assert from 'node:assert/strict'
import test from 'node:test'
import { createCaptureScene } from '../src/studio/studioScenes.ts'
import { decodeSceneArrangement, encodeSceneArrangement, normalizeSceneArrangement } from '../src/studio/studioScenePersistence.ts'

test('scene arrangements serialize to a versioned shape and round-trip all source transformations', () => {
  const scene = createCaptureScene('Gameplay')
  scene.layers[0] = { ...scene.layers[0], x: 88, y: 76, width: 460, height: 280, rotation: 12, opacity: 77,
    edges: { left: 8, top: 4, right: 2, bottom: 1 }, flipX: true, locked: true, visible: false }
  const arrangement = { active: scene.id, scenes: [scene] }
  const encoded = encodeSceneArrangement(arrangement)
  assert.equal(encoded.schemaVersion, 1)
  assert.deepEqual(decodeSceneArrangement(encoded), { ...arrangement, canvas: { width: 1920, height: 1080 } })
})

test('legacy localStorage scene configurations migrate without a schema marker', () => {
  const scene = createCaptureScene('Legacy')
  assert.deepEqual(decodeSceneArrangement({ active: scene.id, scenes: [scene] }), { active: scene.id, scenes: [scene], canvas: { width: 1920, height: 1080 } })
})

test('legacy duplicated scenes with reused layer IDs are migrated to independent source IDs', () => {
  const scene = createCaptureScene('First')
  const copy = structuredClone(scene)
  copy.id = 'second-scene'
  copy.name = 'Second'
  const migrated = normalizeSceneArrangement({ active: scene.id, scenes: [scene, copy] })
  assert.ok(migrated)
  assert.notEqual(migrated.scenes[0].layers[0].id, migrated.scenes[1].layers[0].id)
  assert.equal(migrated.scenes[1].layers[0].kind, 'video')
})

test('invalid scenes, duplicate IDs, invalid transforms, and unresolved active scene are rejected', () => {
  const scene = createCaptureScene('Gameplay')
  const valid = { active: scene.id, scenes: [scene] }
  assert.equal(normalizeSceneArrangement({ ...valid, active: 'missing' }), null)
  assert.equal(normalizeSceneArrangement({ ...valid, scenes: [scene, scene] }), null)
  assert.equal(normalizeSceneArrangement({ ...valid, scenes: [{ ...scene, layers: [{ ...scene.layers[0], x: Number.NaN }] }] }), null)
  assert.equal(normalizeSceneArrangement({ ...valid, scenes: [{ ...scene, layers: [{ ...scene.layers[0], opacity: 101 }] }] }), null)
  assert.equal(decodeSceneArrangement({ schemaVersion: 99, arrangement: valid }), null)
})

test('scene order and active scene are preserved as persistent configuration', () => {
  const first = createCaptureScene('First')
  const second = createCaptureScene('Second')
  const arrangement = { active: second.id, scenes: [second, first] }
  assert.deepEqual(decodeSceneArrangement(encodeSceneArrangement(arrangement)), { ...arrangement, canvas: { width: 1920, height: 1080 } })
})
