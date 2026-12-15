import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_RIG_GAME_DISCOVERY, normalizeRigGameDiscoverySettings, validateRigGameDiscoverySettings } from '../src/rig/gameDiscoverySettings.ts'

test('discovery preferences default to local manual scans and preserve bounded settings',()=>{
  assert.deepEqual(normalizeRigGameDiscoverySettings(null),DEFAULT_RIG_GAME_DISCOVERY)
  const settings=validateRigGameDiscoverySettings({...DEFAULT_RIG_GAME_DISCOVERY,automaticQuickScan:true,libraryLocations:['D:\\Games','invalid'],maximumDirectories:6000,maximumDepth:8})
  assert.equal(settings.automaticQuickScan,true)
  assert.deepEqual(settings.libraryLocations,['D:\\Games'])
  assert.equal(settings.maximumDirectories,6000)
})

test('discovery preference validation rejects unsafe limits and unknown launcher adapters',()=>{
  assert.throws(()=>validateRigGameDiscoverySettings({...DEFAULT_RIG_GAME_DISCOVERY,maximumDirectories:50000}),/maximum directory/i)
  assert.throws(()=>validateRigGameDiscoverySettings({...DEFAULT_RIG_GAME_DISCOVERY,enabledLaunchers:['made-up']}),/unknown game launcher/i)
  assert.throws(()=>validateRigGameDiscoverySettings({...DEFAULT_RIG_GAME_DISCOVERY,liveNotifications:'yes'}),/liveNotifications/i)
})
