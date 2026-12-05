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
  assert.match(include, /A new home for the way you play\./)
  assert.match(include, /Making yourself at home\./)
  assert.match(include, /You're all set\./)
  assert.match(include, /Enter APX now/)
  assert.match(include, /MUI_WELCOMEPAGE_TITLE "Welcome to APX"/)
  assert.match(include, /WM_SETTEXT} 0 "STR:Install APX"/)
  assert.match(include, /Function APXWelcomePagePre[\s\S]*UAC_IsInnerInstance/)
  assert.match(include, /!macro customInstallMode[\s\S]*isForceCurrentInstall/)
  assert.match(include, /APXAdvancedRequested != "1"[\s\S]*Abort/)
  assert.match(include, /PageCallbacks APXOptionsPageInit APXOptionsPageLeave/)
  const builderConfig = await readFile(path.join(root, 'electron-builder.yml'), 'utf8')
  assert.match(builderConfig, /allowToChangeInstallationDirectory: false/)
  assert.match(include, /VersionCompare/)
  assert.match(include, /already installed\. This installer is/)
  assert.match(include, /older or ambiguously ordered prerelease/)
  assert.match(include, /ESTIMATED_SIZE/)
  assert.match(include, /GetRoot.*\$APXInstallDirectory/)
  assert.match(include, /DriveSpace/)
  assert.match(include, /Create a desktop shortcut/)
  assert.match(include, /Create a Start menu shortcut/)
  assert.match(include, /IfFileExists "\$SMPROGRAMS\\\$\{SHORTCUT_NAME\}\.lnk"/)
  assert.match(include, /WriteRegStr HKCU .*"StartMenuShortcut"/)
  assert.match(include, /Launch APX when Windows starts/)
  assert.match(include, /APXOptionsDialog == error/)
  assert.match(include, /"StartMenuShortcut" \$APXStartMenuShortcutChoice/)
  assert.match(include, /"Startup" \$APXStartupChoice/)
  assert.match(include, /"Bootstrapper"/)
  assert.match(include, /"StatusPath"/)
  assert.match(include, /WriteINIStr "\$APXBootstrapperStatusPath" "Install" "phase" "Preparing"/)
  assert.match(include, /WriteINIStr "\$APXBootstrapperStatusPath" "Install" "phase" "Finishing"/)
  assert.match(include, /WriteINIStr "\$APXBootstrapperStatusPath" "Install" "phase" "Complete"/)
  assert.match(include, /DeleteRegValue HKCU .*"APX"/)
  assert.match(include, /DeleteRegKey HKCU .*InstallerPending/)
  assert.match(include, /!macro customHeader[\s\S]*Function APXOptionsPageInit[\s\S]*!insertmacro MUI_HEADER_TEXT[\s\S]*Function APXOptionsPageLeave[\s\S]*!macroend/)
  assert.match(include, /!macro customHeader\s+!ifndef BUILD_UNINSTALLER[\s\S]*Function APXOptionsPageInit[\s\S]*Function APXOptionsPageLeave[\s\S]*!endif\s+!macroend/)
  assert.doesNotMatch(include.slice(0, include.indexOf('!macro customHeader')), /Function APXOptionsPageInit|MUI_HEADER_TEXT/)
  const bitmap = await readFile(path.join(root, 'build', 'installerSidebar.bmp'))
  assert.equal(bitmap.toString('ascii', 0, 2), 'BM')
  assert.equal(bitmap.readInt32LE(18), 164)
  assert.equal(bitmap.readInt32LE(22), 314)
  const header = await readFile(path.join(root, 'build', 'installerHeader.bmp'))
  assert.equal(header.toString('ascii', 0, 2), 'BM')
  assert.equal(header.readInt32LE(18), 150)
  assert.equal(header.readInt32LE(22), 57)
})

test('the distributed Windows setup is a native WPF shell around the existing signed NSIS engine', async () => {
  const bootstrapper = await readFile(path.join(root, 'windows', 'bootstrapper', 'APXInstaller.cs'), 'utf8')
  assert.match(bootstrapper, /WindowStyle = WindowStyle\.None/)
  assert.match(bootstrapper, /#0B0B0D/)
  assert.match(bootstrapper, /Your game\. Your people\./)
  assert.match(bootstrapper, /A new home for the way you play\./)
  assert.match(bootstrapper, /Install APX/)
  assert.match(bootstrapper, /Making yourself at home\./)
  assert.match(bootstrapper, /You're all set\./)
  assert.match(bootstrapper, /Enter APX/)
  assert.match(bootstrapper, /AutomationProperties\.SetName/)
  assert.match(bootstrapper, /Arguments = "\/S"/)
  assert.match(bootstrapper, /process\.WaitForExit\(\)/)
  assert.match(bootstrapper, /SHA256\.Create\(\)/)
  assert.match(bootstrapper, /resources", "app\.asar/)
  assert.match(bootstrapper, /File\.Exists\(Path\.Combine\(installDirectory, AppExe\)\)/)
  assert.match(bootstrapper, /InstallationOptions/)
  assert.doesNotMatch(bootstrapper, /Thread\.Sleep|DispatcherTimer.*TimeSpan\.FromSeconds/)

  const windowsBuild = await readFile(path.join(root, 'windows', 'bootstrapper', 'Build-APXInstaller.ps1'), 'utf8')
  assert.match(windowsBuild, /Microsoft\.NET\\Framework64\\v4\.0\.30319/)
  assert.match(windowsBuild, /PresentationFramework\.dll/)
  assert.match(windowsBuild, /target:winexe/)
  assert.match(windowsBuild, /EngineSha256/)
  assert.match(windowsBuild, /sign-windows-bootstrapper\.mjs/)

  const packager = await readFile(path.join(root, 'scripts', 'package-windows.mjs'), 'utf8')
  assert.match(packager, /Build-APXInstaller\.ps1/)
  assert.match(packager, /native WPF bootstrapper sources are staged/)
  const signingHook = await readFile(path.join(root, 'scripts', 'sign-windows-artifact.mjs'), 'utf8')
  assert.match(signingHook, /engineSuffix/)
  assert.match(signingHook, /bootstrapperName/)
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
