import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultOverlayPolicy, highlightConfirmationKey, interruptionSuppressed, mediaTimestamp, OverlayEventQueue, OverlaySpeakers, overlayPlacement, shortcutKey } from '../src/overlay/events.ts'
import { normalizeOverlaySettings } from '../src/overlay/types.ts'
import { highlightClipRange } from '../src/studio/editorModel.ts'
import type { EditorAsset } from '../src/studio/editorTypes.ts'

test('active speakers use 100 ms activation, 500 ms release and clear on voice disconnect', () => {
  const speakers = new OverlaySpeakers()
  speakers.update(['a', 'b', 'c'], ['a', 'b'], 0)
  assert.deepEqual(speakers.visible(99), [])
  assert.equal(speakers.nextChange(99), 100)
  assert.deepEqual(speakers.visible(100), ['a', 'b'])
  speakers.update(['a', 'b', 'c'], ['b', 'c'], 200)
  assert.deepEqual(speakers.visible(300), ['a', 'b', 'c'])
  assert.deepEqual(speakers.visible(700), ['b', 'c'])
  speakers.update([], [], 701)
  assert.deepEqual(speakers.visible(701), [])
  assert.equal(speakers.nextChange(701), Infinity)
})

test('speaker bursts shorter than activation do not wake the overlay', () => {
  const speakers = new OverlaySpeakers()
  speakers.update(['a'], ['a'], 0)
  speakers.update(['a'], [], 45)
  assert.deepEqual(speakers.visible(150), [])
  assert.deepEqual(speakers.visible(550), [])
})

test('queue suppresses interrupters without dropping history and critical warnings preempt', () => {
  const queue = new OverlayEventQueue()
  const info = { key: 'one', title: 'Saved', category: 'recording' as const, severity: 'info' as const }
  const critical = { key: 'failure', title: 'Recording failed', category: 'safety' as const, severity: 'critical' as const }
  queue.add(info, 1, 3000, true)
  assert.equal(queue.add(info, 20, 3000, true), false)
  queue.add({ ...info, key: 'two' }, 50, 3000, false)
  queue.add(critical, 100, 2000, true)
  assert.deepEqual(queue.active(100).map(({ key }) => key), ['failure'])
  assert.equal(queue.nextExpiry(100), 2100)
  assert.deepEqual(queue.active(2100).map(({ key }) => key), ['one'])
  assert.deepEqual(queue.active(3100), [])
  assert.equal(queue.history().length, 3)
})

test('timed DND, recording and gameplay suppress interruptions while critical warnings bypass preferences', () => {
  const manual = { ...defaultOverlayPolicy, dnd: 'on' as const, until: 100 }
  assert.equal(interruptionSuppressed(manual, 'message', { now: 99 }), true)
  assert.equal(interruptionSuppressed(manual, 'message', { now: 100 }), false)
  assert.equal(interruptionSuppressed(manual, 'speaker', { now: 50 }), false)
  assert.equal(interruptionSuppressed({ ...defaultOverlayPolicy, whileRecording: true }, 'team', { now: 0, recording: true }), true)
  const gaming = { ...defaultOverlayPolicy, dnd: 'gaming' as const }
  assert.equal(interruptionSuppressed(gaming, 'message', { now: 0, gaming: true }), true)
  assert.equal(interruptionSuppressed(gaming, 'highlight', { now: 0, gaming: true }), false)
  assert.equal(interruptionSuppressed({ ...manual, delivery: { safety: 'history' } }, 'safety', { now: 99, severity: 'critical' }), false)
})

test('each saved highlight refreshes its visible confirmation even when other notices are queued', () => {
  const queue = new OverlayEventQueue()
  const info = { key: 'start', title: 'Recording started', category: 'recording' as const, severity: 'info' as const }
  const highlight = { key: highlightConfirmationKey, title: 'Highlight marked.', category: 'highlight' as const, severity: 'info' as const }
  queue.add(info, 1, 3000, true)
  queue.add({ ...info, key: 'other' }, 2, 3000, true)
  queue.add({ ...highlight, detail: 'First timestamp' }, 3, 2500, true)
  assert.equal(queue.active(3)[0].detail, 'First timestamp')
  assert.equal(queue.add({ ...highlight, detail: 'Second timestamp' }, 500, 2500, true), true)
  assert.equal(queue.active(500)[0].detail, 'Second timestamp')
  assert.equal(queue.active(500, false).filter(({ key }) => key === highlightConfirmationKey).length, 1)
  assert.equal(queue.active(3000).some(({ key }) => key === highlightConfirmationKey), false)
  assert.equal(queue.history().filter(({ key }) => key === highlightConfirmationKey).length, 2)
})

test('highlight accelerator aliases detect conflicts and remain distinct from replay', () => {
  const settings = normalizeOverlaySettings(null)
  assert.equal(settings.voiceHudMode, 'compact')
  const replay = shortcutKey('CommandOrControl+Shift+F10', false)
  assert.equal(shortcutKey('Shift+F10+Ctrl', false), replay)
  assert.notEqual(shortcutKey(settings.shortcuts.markHighlight.accelerator, false), replay)
  assert.equal(shortcutKey('Cmd+Shift+F10', true), shortcutKey('CommandOrControl+Shift+F10', true))
  assert.equal(mediaTimestamp(5144.9), '01:25:44')
})

test('highlight ranges remain source-relative and exclude recovered-out timestamps', () => {
  const asset = { durationSeconds: 38, highlightEdits: { 35: { before: 5, after: 8 } } } as EditorAsset
  assert.deepEqual(highlightClipRange(asset, 35), { sourceStartSeconds: 30, sourceEndSeconds: 38 })
  assert.equal(highlightClipRange(asset, 38), null)
  assert.equal(highlightClipRange(asset, -1), null)
  assert.deepEqual(highlightClipRange({ ...asset, highlightEdits: {} }, 6, { before: 2, after: 4 }),
    { sourceStartSeconds: 4, sourceEndSeconds: 10 })
  assert.deepEqual(highlightClipRange(asset, 35, { before: 1, after: 1 }), { sourceStartSeconds: 30, sourceEndSeconds: 38 })
})

test('overlay placement uses monitor device-independent coordinates even at negative origins', () => {
  const secondary = { x: -1536, y: 120, width: 1536, height: 824 }
  assert.deepEqual(overlayPlacement(secondary, { width: 360, height: 320 }, 1, 1), { x: -360, y: 624, width: 360, height: 320 })
  assert.deepEqual(overlayPlacement(secondary, { width: 1600, height: 1000 }, 0, 0), secondary)
})
