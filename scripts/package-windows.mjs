import { spawnSync } from 'node:child_process'
import { accessSync, constants, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const mode = process.argv[2] ?? 'development'
if (mode !== 'development' && mode !== 'production') {
  throw new Error('Choose either development or production packaging mode.')
}

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'))
const version = packageJson.desktopVersion
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
  throw new Error('package.json must define a valid desktopVersion before packaging.')
}

const buildId = new Date().toISOString().replace(/\D/g, '').slice(0, 14)
const outputDirectory = process.env.APX_WINDOWS_OUTPUT_DIR
  ?? (mode === 'production' ? 'release' : path.join('release', `installer-build-${buildId}`))
const engineSuffix = mode === 'production' ? 'engine' : 'unsigned-development-engine'
const engineArtifactName = `APX-${version}-win-x64-${engineSuffix}.exe`

const environment = {
  ...process.env,
  APX_SIGNING_MODE: mode,
  APX_DESKTOP_VERSION: version,
  APX_WINDOWS_OUTPUT_DIR: outputDirectory,
  APX_ENGINE_ARTIFACT_NAME: engineArtifactName,
}

function requiredValue(label, value) {
  if (!value || /^(?:replace|placeholder|<)/i.test(value)) {
    throw new Error(`Production Windows signing requires ${label}. Configure the protected signing environment.`)
  }
}

function requireFile(label, value) {
  requiredValue(label, value)
  try {
    accessSync(value, constants.R_OK)
  } catch {
    throw new Error(`Production Windows signing could not read ${label}.`)
  }
}

if (mode === 'production') {
  if (process.platform !== 'win32') throw new Error('Production Windows signing must run on a Windows machine.')

  for (const name of [
    'APX_EXPECTED_PUBLISHER', 'APX_SIGNING_ENDPOINT', 'APX_SIGNING_ACCOUNT', 'APX_CERTIFICATE_PROFILE',
  ]) requiredValue(name, environment[name])

  requireFile('APX_SIGNTOOL_PATH', environment.APX_SIGNTOOL_PATH)
  requireFile('APX_SIGNING_DLIB_PATH', environment.APX_SIGNING_DLIB_PATH)
  requireFile('APX_SIGNING_METADATA_PATH', environment.APX_SIGNING_METADATA_PATH)

  const metadata = JSON.parse(readFileSync(environment.APX_SIGNING_METADATA_PATH, 'utf8'))
  if (metadata.Endpoint !== environment.APX_SIGNING_ENDPOINT
    || metadata.CodeSigningAccountName !== environment.APX_SIGNING_ACCOUNT
    || metadata.CertificateProfileName !== environment.APX_CERTIFICATE_PROFILE) {
    throw new Error('Artifact Signing metadata does not match the protected signing environment.')
  }
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: process.cwd(),
    env: environment,
    stdio: 'inherit',
    shell: process.platform === 'win32' && (command === 'npm' || command.endsWith('.cmd')),
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(process.execPath, ['scripts/prepare-windows-installer.mjs', mode])

const windowsConfig = mode === 'production'
  ? 'electron-builder.windows-production.cjs'
  : 'electron-builder.windows-development.cjs'

console.info(mode === 'production'
  ? `Building signed APX Desktop for Windows ${version}.`
  : `Building an explicitly unsigned APX Desktop development installer for Windows ${version}.`)
console.info(`Windows installer output directory: ${outputDirectory}`)

run('npm', ['run', 'build'])
run('npm', ['run', 'desktop:check'])
run(process.execPath, ['scripts/build-electron.mjs'])
run(path.join('node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder'), [
  '--config', windowsConfig,
  '--win', 'nsis', '--x64', '--publish', 'never',
])

if (process.platform === 'win32') {
  run('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'windows/bootstrapper/Build-APXInstaller.ps1',
    '-OutputDirectory', outputDirectory, '-Version', version, '-Mode', mode,
  ])
} else {
  const { mkdir, copyFile } = await import('node:fs/promises')
  const stagedSource = path.join(outputDirectory, 'bootstrapper')
  await mkdir(stagedSource, { recursive: true })
  await Promise.all([
    copyFile('windows/bootstrapper/APXInstaller.cs', path.join(stagedSource, 'APXInstaller.cs')),
    copyFile('windows/bootstrapper/Build-APXInstaller.ps1', path.join(stagedSource, 'Build-APXInstaller.ps1')),
    copyFile('src/assets/apx-mark.png', path.join(stagedSource, 'APXInstaller.Mark.png')),
    copyFile('public/favicon.ico', path.join(stagedSource, 'APXInstaller.ico')),
  ])
  console.info('The NSIS engine and native WPF bootstrapper sources are staged. Run Build-APXInstaller.ps1 on Windows to produce the final installer executable.')
}
