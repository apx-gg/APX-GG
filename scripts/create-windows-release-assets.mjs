import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const version = process.argv[2]
const publisher = process.env.APX_EXPECTED_PUBLISHER?.trim()
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? '')) throw new Error('Pass the packaged desktop version.')
if (!publisher || /^(?:replace|placeholder|<)/i.test(publisher) || /[\r\n]/.test(publisher)) {
  throw new Error('The exact verified publisher subject is required to create release metadata.')
}

const packageJson = JSON.parse(await readFile('package.json', 'utf8'))
if (packageJson.desktopVersion !== version) throw new Error('Release version does not match package.json desktopVersion.')
const verification = JSON.parse(await readFile('release/signature-verification.json', 'utf8'))
if (verification.verified !== true || verification.timestamped !== true
  || verification.version !== version || verification.publisher !== publisher || !Array.isArray(verification.files)) {
  throw new Error('The matching Authenticode verification attestation is missing or invalid.')
}
const expectedSignedFiles = new Set([
  'APX.exe',
  `APX-${version}-win-x64.exe`,
  `APX-${version}-win-x64-engine.exe`,
  `APX-${version}-win-x64-engine.__uninstaller.exe`,
])
const attestedSignedFiles = verification.files.filter((file) => file?.timestamped === true
  && file.publisher === publisher && /^[a-f0-9]{64}$/i.test(file.sha256 ?? '')
  && expectedSignedFiles.delete(file.name))
if (expectedSignedFiles.size !== 0 || attestedSignedFiles.length !== 4) {
  throw new Error('The app, public installer, updater installer, and uninstaller must all have matching signed-file attestations.')
}
const installerName = `APX-${version}-win-x64.exe`
const installerPath = path.join('release', installerName)
const installerInfo = await stat(installerPath)
if (!installerInfo.isFile() || installerInfo.size <= 0) throw new Error('Verified Windows installer is missing or empty.')

const hash = createHash('sha256')
for await (const chunk of createReadStream(installerPath)) hash.update(chunk)
const installerHash = hash.digest('hex')
const installerAttestation = verification.files.find((file) => file?.name === installerName)
if (!installerAttestation || installerAttestation.timestamped !== true
  || installerAttestation.publisher !== publisher || installerAttestation.sha256?.toLowerCase() !== installerHash) {
  throw new Error('The installer no longer matches the signed and timestamped file that was verified.')
}
const manifest = {
  schemaVersion: 1,
  verified: true,
  signatureVerified: true,
  timestamped: true,
  publisher,
  version,
  tagName: `v${version}`,
  installerName,
  sizeBytes: installerInfo.size,
  sha256: installerHash,
  generatedAt: new Date().toISOString(),
  sourceCommit: process.env.APX_SOURCE_COMMIT ?? process.env.GITHUB_SHA ?? null,
}

await mkdir('release', { recursive: true })
await writeFile('release/SHA256SUMS.txt', `${manifest.sha256}  ${installerName}\n`)
await writeFile('release/apx-windows-release.json', `${JSON.stringify(manifest, null, 2)}\n`)
const marker = `<!-- APX_WINDOWS_RELEASE_MANIFEST: ${JSON.stringify(manifest)} -->`
const notes = [
  `# APX Desktop ${version}`,
  '',
  'Windows x64 installer. This release was published after Authenticode signature, publisher identity, and timestamp verification.',
  '',
  `Publisher: ${publisher}`,
  `SHA-256: ${manifest.sha256}`,
  `Installer size: ${manifest.sizeBytes} bytes`,
  '',
  'See `SHA256SUMS.txt` for the installer checksum.',
  '',
  marker,
  '',
].join('\n')
await writeFile('release/release-notes.md', notes)
console.info(`Generated post-verification release metadata for ${installerName}.`)
