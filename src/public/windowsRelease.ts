const RELEASE_API = 'https://api.github.com/repos/apx-gg/APX-GG/releases/latest'
const RELEASE_TAG_PREFIX = 'v'
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SHA256_PATTERN = /^[a-f0-9]{64}$/i
const MANIFEST_MARKER = /<!-- APX_WINDOWS_RELEASE_MANIFEST:\s*(\{[^\n]*\})\s*-->/

export type VerifiedWindowsRelease = {
  version: string
  tagName: string
  installerName: string
  sizeBytes: number
  sha256: string
  publisher: string
  releaseDate: string
  downloadUrl: string
  checksumsUrl: string
  releaseUrl: string
}

type JsonObject = Record<string, unknown>

function objectValue(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null
}

function safeAssetUrl(value: unknown, name: string, tag: string): string | null {
  if (typeof value !== 'string') return null
  const expected = `https://github.com/apx-gg/APX-GG/releases/download/${tag}/${name}`
  return value === expected ? value : null
}

/** Parses GitHub release data only when it carries the post-verification release marker. */
export function parseVerifiedWindowsRelease(value: unknown): VerifiedWindowsRelease | null {
  const release = objectValue(value)
  if (!release || release.draft !== false || release.prerelease !== false) return null

  const tagName = release.tag_name
  const body = release.body
  const publishedAt = release.published_at
  const releaseUrl = release.html_url
  if (typeof tagName !== 'string' || !tagName.startsWith(RELEASE_TAG_PREFIX)
    || typeof body !== 'string' || typeof publishedAt !== 'string' || typeof releaseUrl !== 'string') return null

  const version = tagName.slice(RELEASE_TAG_PREFIX.length)
  if (!VERSION_PATTERN.test(version) || releaseUrl !== `https://github.com/apx-gg/APX-GG/releases/tag/${tagName}`) return null
  if (!Number.isFinite(Date.parse(publishedAt))) return null

  const marker = MANIFEST_MARKER.exec(body)
  if (!marker) return null
  let manifest: JsonObject | null = null
  try { manifest = objectValue(JSON.parse(marker[1]!)) } catch { return null }
  if (!manifest || manifest.schemaVersion !== 1 || manifest.verified !== true
    || manifest.signatureVerified !== true || manifest.timestamped !== true
    || manifest.version !== version || manifest.tagName !== tagName) return null

  const installerName = `APX-${version}-win-x64.exe`
  if (manifest.installerName !== installerName || typeof manifest.publisher !== 'string'
    || !manifest.publisher.trim() || /[\r\n]/.test(manifest.publisher)
    || typeof manifest.sizeBytes !== 'number' || !Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes <= 0
    || typeof manifest.sha256 !== 'string' || !SHA256_PATTERN.test(manifest.sha256)) return null

  const assets = Array.isArray(release.assets) ? release.assets : []
  const installerAsset = assets.map(objectValue).find((asset) => asset?.name === installerName)
  const checksumAsset = assets.map(objectValue).find((asset) => asset?.name === 'SHA256SUMS.txt')
  const metadataAsset = assets.map(objectValue).find((asset) => asset?.name === 'apx-windows-release.json')
  const downloadUrl = safeAssetUrl(installerAsset?.browser_download_url, installerName, tagName)
  const checksumsUrl = safeAssetUrl(checksumAsset?.browser_download_url, 'SHA256SUMS.txt', tagName)
  const manifestUrl = safeAssetUrl(metadataAsset?.browser_download_url, 'apx-windows-release.json', tagName)
  if (!downloadUrl || !checksumsUrl || !manifestUrl || installerAsset?.size !== manifest.sizeBytes) return null

  return {
    version,
    tagName,
    installerName,
    sizeBytes: manifest.sizeBytes,
    sha256: manifest.sha256.toLowerCase(),
    publisher: manifest.publisher.trim(),
    releaseDate: publishedAt,
    downloadUrl,
    checksumsUrl,
    releaseUrl,
  }
}

export async function loadLatestVerifiedWindowsRelease(signal?: AbortSignal): Promise<VerifiedWindowsRelease | null> {
  const response = await fetch(RELEASE_API, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  })
  if (!response.ok) throw new Error(`GitHub release lookup returned ${response.status}.`)
  return parseVerifiedWindowsRelease(await response.json())
}

export function formatWindowsInstallerSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Size unavailable'
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
