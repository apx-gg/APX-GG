import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_OVERLAY_SETTINGS, normalizeOverlaySettings } from '../src/overlay/types.ts'

test('overlay is disabled until the user enables it', () => {
  const settings = normalizeOverlaySettings(null)
  assert.equal(settings.enabled, false)
  assert.equal(settings.voiceHudEnabled, true)
  assert.equal(settings.competitiveIntegrityMode, true)
  assert.equal(settings.shortcuts.emergencyClose.accelerator, 'Shift+Escape')
})

test('stored layout values are clamped and invalid display modes use safe defaults', () => {
  const settings = normalizeOverlaySettings({
    enabled: true,
    opacity: 4,
    scale: -3,
    positionX: -1,
    positionY: 8,
    voiceHudMode: 'live-tactics',
    monitorId: 'x'.repeat(100),
  })
  assert.equal(settings.enabled, true)
  assert.equal(settings.opacity, 1)
  assert.equal(settings.scale, 0.75)
  assert.equal(settings.positionX, 0)
  assert.equal(settings.positionY, 1)
  assert.equal(settings.voiceHudMode, 'standard')
  assert.equal(settings.monitorId, 'primary')
})

test('shortcut updates merge with defaults and cap untrusted shortcut strings', () => {
  const settings = normalizeOverlaySettings({
    shortcuts: {
      muteMicrophone: { enabled: false, accelerator: '   ' },
      emergencyClose: { accelerator: 'A'.repeat(100) },
    },
  })
  assert.equal(settings.shortcuts.muteMicrophone.enabled, false)
  assert.equal(settings.shortcuts.muteMicrophone.accelerator, '   ')
  assert.equal(settings.shortcuts.emergencyClose.enabled, DEFAULT_OVERLAY_SETTINGS.shortcuts.emergencyClose.enabled)
  assert.equal(settings.shortcuts.emergencyClose.accelerator.length, 40)
  assert.equal(settings.shortcuts.toggleHud.accelerator, DEFAULT_OVERLAY_SETTINGS.shortcuts.toggleHud.accelerator)
})
