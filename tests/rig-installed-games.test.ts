import test from 'node:test'
import assert from 'node:assert/strict'
import { installationIdentity, mergeInstalledGames, parseEpicManifest, parseSteamAppManifest, parseSteamInstallDir, parseSteamLibraryFolders } from '../src/rig/installedGames.ts'

test('Steam library metadata discovers default and additional libraries without evaluating VDF', () => {
  const text = '"libraryfolders" {\n "0" {\n "path" "C:\\\\Steam"\n }\n "1" {\n "path" "D:\\\\Games Library"\n }\n}'
  assert.deepEqual(parseSteamLibraryFolders(text, 'C:\\Steam'), ['C:\\Steam', 'D:\\Games Library'])
})

test('Steam manifests provide stable title and installation identity and reject malformed entries', () => {
  const manifest = '"AppState" { "appid" "12345" "name" "Sample Game" "installdir" "Sample Game" }'
  const game = parseSteamAppManifest(manifest, 'D:\\Steam\\common\\Sample Game')!
  assert.equal(game.id, 'steam-12345'); assert.equal(game.name, 'Sample Game'); assert.equal(game.launcher, 'steam')
  assert.equal(game.installationId, installationIdentity('steam-12345', 'D:\\Steam\\common\\Sample Game'))
  assert.deepEqual(game.launchers, [{launcher:'steam',id:'12345'}]); assert.equal(game.installVerified, false)
  assert.equal(parseSteamInstallDir(manifest), 'Sample Game')
  assert.equal(parseSteamAppManifest('"name" "missing id"', 'x'), null)
  assert.equal(parseSteamInstallDir('"installdir" "../outside"'), '../outside')
})

test('Epic item metadata is parsed conservatively and rejects incomplete installs and traversal paths', () => {
  const good = JSON.stringify({AppName:'sample',DisplayName:'Sample Epic Game',InstallLocation:'D:\\Games\\Sample',CatalogItemId:'catalog',CatalogNamespace:'ns',ArtifactId:'artifact',LaunchExecutable:'Binaries\\Win64\\sample.exe'})
  const parsed = parseEpicManifest(good)!
  assert.equal(parsed.launcher, 'epic'); assert.equal(parsed.name, 'Sample Epic Game')
  assert.equal(parsed.executableCandidates[0]?.path, 'D:\\Games\\Sample\\Binaries\\Win64\\sample.exe')
  assert.equal(parseEpicManifest('{bad'), null)
  assert.equal(parseEpicManifest(JSON.stringify({AppName:'x',InstallLocation:'D:\\x',CatalogItemId:'id',bIsIncompleteInstall:true})),null)
  const traversal=parseEpicManifest(JSON.stringify({AppName:'x',InstallLocation:'D:\\x',CatalogItemId:'id',LaunchExecutable:'..\\outside.exe'}))!
  assert.equal(traversal.executableCandidates.length,0)
})

test('merge deduplicates one install path but preserves separate installs of the same title', () => {
  const steam = parseSteamAppManifest('"appid" "2" "name" "Beta"', 'D:\\Beta')!
  const epic = parseEpicManifest(JSON.stringify({AppName:'beta',DisplayName:'Beta',InstallLocation:'d:/beta/',CatalogItemId:'catalog'}))!
  const secondInstall = {...steam, installPath:'E:\\Beta', installationId:installationIdentity(steam.id,'E:\\Beta')}
  const merged = mergeInstalledGames([steam,epic,secondInstall])
  assert.equal(merged.length,2)
  assert.equal(merged[0]!.launchers.length,2)
  assert.notEqual(merged[0]!.installationId,merged[1]!.installationId)
})
