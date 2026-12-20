import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_UPDATE_PREFERENCES, isStableUpdateBuild, safeReleaseNotes, validateUpdatePreferences } from '../src/updates/types.ts'

test('update preferences use stable, validated defaults', () => {
  assert.equal(DEFAULT_UPDATE_PREFERENCES.autoDownload, true)
  assert.equal(DEFAULT_UPDATE_PREFERENCES.deferDownloadsDuringGaming, true)
  assert.equal(validateUpdatePreferences({ ...DEFAULT_UPDATE_PREFERENCES, autoDownload: false })?.autoDownload, false)
  assert.deepEqual(validateUpdatePreferences(DEFAULT_UPDATE_PREFERENCES), DEFAULT_UPDATE_PREFERENCES)
  assert.equal(validateUpdatePreferences({ ...DEFAULT_UPDATE_PREFERENCES, autoDownload: 'yes' }), null)
  assert.equal(validateUpdatePreferences({ ...DEFAULT_UPDATE_PREFERENCES, schemaVersion: 2 }), null)
})

test('release notes are bounded and unsupported shapes are ignored', () => {
  assert.equal(safeReleaseNotes([{ note: 'Fixed an issue.' }, { note: 42 }]), 'Fixed an issue.')
  assert.equal(safeReleaseNotes({ note: 'untrusted' }), '')
  assert.equal(safeReleaseNotes('x'.repeat(13_000)).length, 12_000)
})

test('only packaged signed stable Windows x64 builds can use the update channel', () => {
  const stable = { packaged: true, channel: 'stable', version: '1.2.3', platform: 'win32', architecture: 'x64' }
  assert.equal(isStableUpdateBuild(stable), true)
  assert.equal(isStableUpdateBuild({ ...stable, packaged: false }), false)
  assert.equal(isStableUpdateBuild({ ...stable, channel: 'disabled' }), false)
  assert.equal(isStableUpdateBuild({ ...stable, version: '1.2.3-beta.1' }), false)
  assert.equal(isStableUpdateBuild({ ...stable, platform: 'darwin' }), false)
  assert.equal(isStableUpdateBuild({ ...stable, architecture: 'arm64' }), false)
})
