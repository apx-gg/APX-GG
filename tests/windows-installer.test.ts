import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

const root = process.cwd()

test('installer preparation labels development builds unsigned and renders APX branding assets', async () => {
  const before = await readFile(path.join(root, 'build', 'icon.svg'), 'utf8')
  assert.match(before, /<svg/i)
  const result = spawnSync(process.execPath, ['scripts/prepare-windows-installer.mjs', 'development'], {
    cwd: root,
    env: { ...process.env, APX_DESKTOP_VERSION: '0.2.0' },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const include = await readFile(path.join(root, 'build', 'windows-installer.generated.nsh'), 'utf8')
  assert.match(include, /Development installer · unsigned/)
  assert.match(include, /Your game\. Your people\./)
  assert.match(include, /Create a desktop shortcut/)
  assert.match(include, /Create a Start menu shortcut/)
  assert.match(include, /IfFileExists \"\$SMPROGRAMS\\\$\{SHORTCUT_NAME\}\.lnk\"/)
  assert.match(include, /WriteRegStr HKCU .*\"StartMenuShortcut\"/)
  assert.match(include, /Launch APX when Windows starts/)
  assert.match(include, /APXOptionsDialog == error/)
  assert.match(include, /"StartMenuShortcut" \$APXStartMenuShortcutChoice/)
  assert.match(include, /"Startup" \$APXStartupChoice/)
  assert.match(include, /DeleteRegValue HKCU .*"APX"/)
  assert.match(include, /!macro customHeader[\s\S]*Function APXOptionsPageInit[\s\S]*!insertmacro MUI_HEADER_TEXT[\s\S]*Function APXOptionsPageLeave[\s\S]*!macroend/)
  assert.match(include, /!macro customHeader\s+!ifndef BUILD_UNINSTALLER[\s\S]*Function APXOptionsPageInit[\s\S]*Function APXOptionsPageLeave[\s\S]*!endif\s+!macroend/)
  assert.doesNotMatch(include.slice(0, include.indexOf('!macro customHeader')), /Function APXOptionsPageInit|MUI_HEADER_TEXT/)
  const bitmap = await readFile(path.join(root, 'build', 'installerSidebar.bmp'))
  assert.equal(bitmap.toString('ascii', 0, 2), 'BM')
  assert.equal(bitmap.readInt32LE(18), 164)
  assert.equal(bitmap.readInt32LE(22), 314)
})

test('production installer refuses to print a publisher without a real configured subject', () => {
  const result = spawnSync(process.execPath, ['scripts/prepare-windows-installer.mjs', 'production'], {
    cwd: root,
    env: { ...process.env, APX_DESKTOP_VERSION: '0.2.0', APX_EXPECTED_PUBLISHER: 'REPLACE_WITH_SUBJECT' },
    encoding: 'utf8',
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /expected publisher/i)
})

test('installer script rejects a malformed desktop version', async () => {
  const result = spawnSync(process.execPath, ['scripts/prepare-windows-installer.mjs', 'development'], {
    cwd: root,
    env: { ...process.env, APX_DESKTOP_VERSION: 'latest' },
    encoding: 'utf8',
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /valid version/i)
})
