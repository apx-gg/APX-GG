import assert from 'node:assert/strict'
import test from 'node:test'
import { formatWindowsInstallerSize, parseVerifiedWindowsRelease } from '../src/public/windowsRelease.ts'

const version = '0.2.0'
const tag = `v${version}`
const installerName = `APX-${version}-win-x64.exe`
const sha256 = 'a'.repeat(64)
const manifest = {
  schemaVersion: 1,
  verified: true,
  signatureVerified: true,
  timestamped: true,
  publisher: 'CN=APX, O=Example Organization',
  version,
  tagName: tag,
  installerName,
  sizeBytes: 123456,
  sha256,
}
type FixtureAsset = { name: string; size: number; browser_download_url: string }
type ReleaseFixture = {
  draft: boolean
  prerelease: boolean
  tag_name: string
  published_at: string
  html_url: string
  body: string
  assets: FixtureAsset[]
}

function release(overrides: Partial<ReleaseFixture> = {}): ReleaseFixture {
  return {
    draft: false,
    prerelease: false,
    tag_name: tag,
    published_at: '2026-12-05T12:00:00Z',
    html_url: `https://github.com/apx-gg/APX-GG/releases/tag/${tag}`,
    body: `Windows release.\n<!-- APX_WINDOWS_RELEASE_MANIFEST: ${JSON.stringify(manifest)} -->`,
    assets: [
      { name: installerName, size: manifest.sizeBytes, browser_download_url: `https://github.com/apx-gg/APX-GG/releases/download/${tag}/${installerName}` },
      { name: 'SHA256SUMS.txt', size: 88, browser_download_url: `https://github.com/apx-gg/APX-GG/releases/download/${tag}/SHA256SUMS.txt` },
      { name: 'apx-windows-release.json', size: 200, browser_download_url: `https://github.com/apx-gg/APX-GG/releases/download/${tag}/apx-windows-release.json` },
    ],
    ...overrides,
  }
}

test('accepts only a published, signed, timestamped release matching the installer asset', () => {
  const parsed = parseVerifiedWindowsRelease(release())
  assert.ok(parsed)
  assert.equal(parsed.version, version)
  assert.equal(parsed.installerName, installerName)
  assert.equal(parsed.sha256, sha256)
  assert.equal(parsed.publisher, manifest.publisher)
  assert.equal(parsed.sizeBytes, manifest.sizeBytes)
})

test('rejects unverified, draft, or prerelease releases', () => {
  assert.equal(parseVerifiedWindowsRelease(release({ draft: true })), null)
  assert.equal(parseVerifiedWindowsRelease(release({ prerelease: true })), null)
  assert.equal(parseVerifiedWindowsRelease(release({ body: 'unsigned' })), null)
  const body = `<!-- APX_WINDOWS_RELEASE_MANIFEST: ${JSON.stringify({ ...manifest, timestamped: false })} -->`
  assert.equal(parseVerifiedWindowsRelease(release({ body })), null)
})

test('rejects publisher, version, size, hash, and asset URL mismatches', () => {
  const wrongSize = release({ assets: [
    { name: installerName, size: manifest.sizeBytes + 1, browser_download_url: `https://github.com/apx-gg/APX-GG/releases/download/${tag}/${installerName}` },
    ...release().assets.slice(1),
  ] })
  assert.equal(parseVerifiedWindowsRelease(wrongSize), null)
  const wrongUrl = release({ assets: release().assets.map((asset, index) => index === 0 ? { ...asset, browser_download_url: 'https://evil.example/apx.exe' } : asset) })
  assert.equal(parseVerifiedWindowsRelease(wrongUrl), null)
  const wrongTag = release({ tag_name: 'v9.9.9' })
  assert.equal(parseVerifiedWindowsRelease(wrongTag), null)
  const invalidManifest = `<!-- APX_WINDOWS_RELEASE_MANIFEST: ${JSON.stringify({ ...manifest, sha256: 'nope' })} -->`
  assert.equal(parseVerifiedWindowsRelease(release({ body: invalidManifest })), null)
})

test('formats installer size without inventing missing measurements', () => {
  assert.equal(formatWindowsInstallerSize(1024 * 1024), '1.0 MB')
  assert.equal(formatWindowsInstallerSize(-1), 'Size unavailable')
})
