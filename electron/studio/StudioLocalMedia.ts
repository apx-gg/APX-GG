import { createHash } from 'node:crypto'
import { mkdir, open, readFile, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { app } from 'electron'

const mediaTypes = new Map([
  ['.mp4', 'video/mp4'], ['.m4v', 'video/mp4'], ['.webm', 'video/webm'],
  ['.mov', 'video/quicktime'], ['.mkv', 'video/x-matroska'], ['.ogv', 'video/ogg'],
  ['.mp3', 'audio/mpeg'], ['.wav', 'audio/wav'], ['.ogg', 'audio/ogg'], ['.opus', 'audio/ogg'],
  ['.m4a', 'audio/mp4'], ['.aac', 'audio/aac'], ['.flac', 'audio/flac'],
  ['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'], ['.gif', 'image/gif'], ['.avif', 'image/avif'],
])

const fileId = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const directory = () => path.join(app.getPath('userData'), 'studio-media')
const verifiedLegacyDirectory = () => path.join(app.getPath('userData'), 'studio-media-verifications')
type MediaRegistration = { path: string; size: number; modified: number; mimeType: string }
export const pendingStudioExportMedia = new Map<string, MediaRegistration>()
let legacyMediaIds: Promise<Map<string, string>> | undefined

export async function findLegacyVideoSource(assetId: string, name: string, size: number, modified: number) {
  if (!fileId.test(assetId)) return null
  const entries = await readdir(directory()).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  let candidate: { id: string; mimeType: string } | null = null
  for (const id of entries.filter((entry) => fileId.test(entry))) {
    const entry = JSON.parse(await readFile(path.join(directory(), id), 'utf8')) as MediaRegistration
    if (!['video/mp4', 'video/x-matroska'].includes(entry.mimeType) || entry.size !== size
      || Math.trunc(entry.modified) !== modified || path.basename(entry.path) !== name) continue
    const details = await stat(entry.path).catch(() => null)
    if (!details?.isFile() || details.size !== entry.size || details.mtimeMs !== entry.modified) continue
    if (candidate) return null
    candidate = { id, mimeType: entry.mimeType }
  }
  if (!candidate) return null
  const receipt = await readFile(path.join(verifiedLegacyDirectory(), assetId), 'utf8').catch(() => null)
  return { ...candidate, verified: receipt === JSON.stringify([candidate.id, name, size, modified]) }
}

export async function rememberLegacyVideoSource(assetId: string, name: string, size: number, modified: number, localId: string) {
  const candidate = await findLegacyVideoSource(assetId, name, size, modified)
  if (candidate?.id !== localId) return
  await mkdir(verifiedLegacyDirectory(), { recursive: true })
  await writeFile(path.join(verifiedLegacyDirectory(), assetId), JSON.stringify([candidate.id, name, size, modified]))
}

export async function verifiedOfflineSource(id: string, audio = false) {
  if (!fileId.test(id)) throw new Error('Invalid local source identifier.')
  const source = JSON.parse(await readFile(path.join(directory(), id), 'utf8')) as MediaRegistration
  const details = await stat(source.path)
  if (!details.isFile() || (!['video/mp4', 'video/x-matroska'].includes(source.mimeType) && !(audio && source.mimeType.startsWith('audio/')))
    || details.size !== source.size || details.mtimeMs !== source.modified) {
    throw new Error('A source recording changed since it was imported.')
  }
  return source.path
}

export async function isRegisteredStudioMedia(destination: string, device: number, inode: number) {
  const entries = await readdir(directory()).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  for (const id of entries.filter((entry) => fileId.test(entry))) {
    const entry = JSON.parse(await readFile(path.join(directory(), id), 'utf8')) as MediaRegistration
    if (path.relative(entry.path, destination) === '') return true
    const source = await stat(entry.path).catch(() => null)
    if (source && source.dev === device && source.ino === inode) return true
  }
  return false
}

function mediaIdentity(file: Pick<MediaRegistration, 'path' | 'size' | 'modified'>) {
  const identityPath = process.platform === 'win32' ? file.path.toLowerCase() : file.path
  return JSON.stringify([identityPath, file.size, file.modified])
}

async function readRegisteredMedia() {
  const ids = new Map<string, string>()
  const entries = await readdir(directory(), { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isFile() || !fileId.test(entry.name)) continue
    try {
      const file = JSON.parse(await readFile(path.join(directory(), entry.name), 'utf8')) as MediaRegistration
      if (typeof file.path === 'string' && Number.isFinite(file.size) && Number.isFinite(file.modified)) {
        ids.set(mediaIdentity(file), entry.name)
      }
    } catch { /* Incomplete or invalid entries cannot identify an existing source. */ }
  }
  return ids
}

export async function registerStudioLocalMedia(selectedPath: unknown) {
  if (typeof selectedPath !== 'string' || !path.isAbsolute(selectedPath)) throw new Error('Choose a local media file.')
  const mimeType = mediaTypes.get(path.extname(selectedPath).toLowerCase())
  if (!mimeType) throw new Error('Studio does not support this media format.')
  const resolved = await realpath(selectedPath)
  const file = await stat(resolved)
  if (!file.isFile() || file.size === 0) throw new Error('Choose a non-empty media file.')
  const registration = { path: resolved, size: file.size, modified: file.mtimeMs, mimeType }
  const identity = mediaIdentity(registration)
  await mkdir(directory(), { recursive: true })
  legacyMediaIds ??= readRegisteredMedia().catch((error) => { legacyMediaIds = undefined; throw error })
  const existing = (await legacyMediaIds).get(identity)
  if (existing) return { id: existing, mimeType }
  const hash = createHash('sha256').update(identity).digest('hex')
  const id = [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-')
  await writeFile(path.join(directory(), id), JSON.stringify(registration), { flag: 'wx' }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error
  })
  return { id, mimeType }
}

export async function serveStudioLocalMedia(request: Request, id: string, developmentUrl?: string): Promise<Response> {
  if (!fileId.test(id)) return new Response(null, { status: 404 })
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
  const origin = request.headers.get('origin')
  const developmentOrigin = developmentUrl ? new URL(developmentUrl).origin : null
  if (origin && origin !== 'apx://app' && origin !== developmentOrigin) return new Response(null, { status: 403 })

  try {
    const entry = pendingStudioExportMedia.get(id) ?? JSON.parse(await readFile(path.join(directory(), id), 'utf8')) as MediaRegistration
    const file = await open(entry.path, 'r')
    let streaming = false
    try {
      const details = await file.stat()
      if (!details.isFile() || details.size !== entry.size || details.mtimeMs !== entry.modified) return new Response(null, { status: 410 })
      const range = request.headers.get('range')
      const available = details.size
      const headers = new Headers({
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
        'content-type': entry.mimeType,
        'x-content-type-options': 'nosniff',
      })
      if (origin === developmentOrigin && origin) {
        headers.set('access-control-allow-origin', origin)
        headers.set('access-control-expose-headers', 'Content-Range')
      }
      const match = range?.match(/^bytes=(\d*)-(\d*)$/)
      const start = range && match && !match[1] ? Math.max(0, available - Number(match[2])) : Number(match?.[1] || 0)
      const end = !match?.[1] || !match[2] ? available - 1 : Math.min(available - 1, Number(match[2]))
      if (range && (!match || start < 0 || start > end || (!match[1] && !match[2]))) {
        headers.set('content-range', `bytes */${available}`)
        return new Response(null, { status: 416, headers })
      }
      headers.set('content-length', String(end - start + 1))
      if (range) headers.set('content-range', `bytes ${start}-${end}/${available}`)
      if (request.method === 'HEAD') return new Response(null, { status: range ? 206 : 200, headers })
      const stream = file.createReadStream({ start, end, autoClose: true, signal: request.signal })
      const response = new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: range ? 206 : 200, headers })
      streaming = true
      return response
    } finally {
      if (!streaming) await file.close()
    }
  } catch {
    return new Response(null, { status: 404 })
  }
}
