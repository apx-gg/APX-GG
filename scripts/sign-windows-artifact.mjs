import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

function required(name) {
  const value = process.env[name]?.trim()
  if (!value || /^(?:replace|placeholder|<)/i.test(value)) {
    throw new Error(`Missing protected Windows signing setting: ${name}`)
  }
  return value
}

export default async function signWindowsArtifact(configuration) {
  if (process.env.APX_SIGNING_MODE !== 'production') {
    throw new Error('The production signing hook cannot run outside production packaging mode.')
  }

  const version = required('APX_DESKTOP_VERSION')
  const expectedPublisher = required('APX_EXPECTED_PUBLISHER')
  const signingTool = required('APX_SIGNTOOL_PATH')
  const signingDlib = required('APX_SIGNING_DLIB_PATH')
  const metadataPath = required('APX_SIGNING_METADATA_PATH')
  const metadata = JSON.parse(readFileSync(metadataPath, 'utf8'))
  if (metadata.Endpoint !== required('APX_SIGNING_ENDPOINT')
    || metadata.CodeSigningAccountName !== required('APX_SIGNING_ACCOUNT')
    || metadata.CertificateProfileName !== required('APX_CERTIFICATE_PROFILE')) {
    throw new Error('Artifact Signing metadata does not match the protected signing environment.')
  }

  const target = path.resolve(configuration.path)
  const relativePath = path.relative(process.cwd(), target).split(path.sep).join('/').toLowerCase()
  const ownArtifacts = new Set([
    'release/win-unpacked/apx.exe',
    `release/apx-${version}-win-x64.exe`,
    `release/apx-${version}-win-x64.__uninstaller.exe`,
  ])

  // Electron Builder visits bundled executables too. Only sign APX-owned outputs;
  // vendor-signed helpers remain byte-for-byte untouched.
  if (!ownArtifacts.has(relativePath)) return
  if (configuration.hash && configuration.hash.toLowerCase() !== 'sha256') {
    throw new Error(`Unexpected signing digest requested for ${path.basename(target)}.`)
  }

  const result = spawnSync(signingTool, [
    'sign', '/v', '/fd', 'SHA256',
    '/tr', 'http://timestamp.acs.microsoft.com', '/td', 'SHA256',
    '/dlib', signingDlib, '/dmdf', metadataPath, target,
  ], { encoding: 'utf8', stdio: 'inherit', windowsHide: true })

  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`Microsoft Artifact Signing failed for ${path.basename(target)}.`)
  }

  // The builder verifies the installer against this exact identity, and the
  // release verifier independently checks all three APX-owned executables.
  if (!expectedPublisher) throw new Error('Expected publisher identity is required.')
}
