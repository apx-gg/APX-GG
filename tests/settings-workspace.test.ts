import assert from 'node:assert/strict'
import test from 'node:test'
import { captureAccelerator } from '../src/overlay/keyCapture.ts'
import { findSettings } from '../src/pages/settingsCatalog.ts'

test('settings search locates functional categories by aliases and combined terms', () => {
  assert.ok(findSettings('hotkey').some((entry) => entry.id === 'keybinds'))
  assert.ok(findSettings('FPS encoder').some((entry) => entry.id === 'recording'))
  assert.ok(findSettings('do not disturb').some((entry) => entry.id === 'notifications'))
  assert.deepEqual(findSettings('packet duration quaternion'), [])
})

test('shortcut capture waits for a trigger and preserves modifiers', () => {
  const noModifiers = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }
  assert.equal(captureAccelerator({ ...noModifiers, key: 'Control', ctrlKey: true }), null)
  assert.equal(captureAccelerator({ ...noModifiers, key: 'x' }), null)
  assert.equal(captureAccelerator({ ...noModifiers, key: 'F7', ctrlKey: true, shiftKey: true }), 'Control+Shift+F7')
  assert.equal(captureAccelerator({ ...noModifiers, key: 'k', metaKey: true }), 'Command+K')
  assert.equal(captureAccelerator({ ...noModifiers, key: 'F7', repeat: true }), null)
})
