import type { EditorAsset, EditorMedia, EditorProject, EditorProjectSummary } from './editorTypes.ts'

const databaseName = 'apx-studio-editor-v1'
const databaseVersion = 1
const projectsStore = 'projects'
const assetsStore = 'assets'
const lastProjectKey = 'apx-studio-editor-last-project'
const viewKey = (id: string) => `apx-studio-editor-view:${id}`

export type EditorProjectView = {
  zoom: number
  leftSeconds: number
  playhead: number
  selectedClipIds: string[]
  selectedAssetId: string | null
}
export const initialEditorView: EditorProjectView = { zoom: 28, leftSeconds: 0, playhead: 0, selectedClipIds: [], selectedAssetId: null }

export function readEditorProjectView(id?: string): EditorProjectView {
  if (!id) return initialEditorView
  try {
    const saved = JSON.parse(localStorage.getItem(viewKey(id)) ?? 'null') as Partial<EditorProjectView> | null
    if (!saved) return initialEditorView
    const number = (value: unknown, fallback: number, min = 0, max = 86_400) =>
      typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
    return {
      zoom: number(saved.zoom, 28, 0.001, 240),
      leftSeconds: number(saved.leftSeconds, 0),
      playhead: number(saved.playhead, 0),
      selectedClipIds: Array.isArray(saved.selectedClipIds) ? saved.selectedClipIds.filter((entry) => typeof entry === 'string').slice(0, 200) : [],
      selectedAssetId: typeof saved.selectedAssetId === 'string' ? saved.selectedAssetId : null,
    }
  } catch { return initialEditorView }
}

export function saveEditorProjectView(id: string, view: EditorProjectView) {
  try { localStorage.setItem(viewKey(id), JSON.stringify(view)) } catch { /* Projects remain available through IndexedDB. */ }
}

export function readLastEditorProject() {
  try { return localStorage.getItem(lastProjectKey) } catch { return null }
}

export function rememberEditorProject(id: string | null) {
  try {
    if (id) localStorage.setItem(lastProjectKey, id)
    else localStorage.removeItem(lastProjectKey)
  } catch { /* This preference is optional. */ }
}

type StoredProjectAsset = { id: string; blob: Blob }

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase() {
  if (databasePromise) return databasePromise
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(projectsStore)) database.createObjectStore(projectsStore, { keyPath: 'id' })
      if (!database.objectStoreNames.contains(assetsStore)) database.createObjectStore(assetsStore, { keyPath: 'id' })
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); databasePromise = null }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('Studio could not open local project storage.'))
    request.onblocked = () => reject(new Error('Close another APX tab to finish updating Studio project storage.'))
  }).catch((error) => { databasePromise = null; throw error })
  return databasePromise
}
function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Studio project storage request failed.'))
  })
}

function transactionDone(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Studio project could not be saved.'))
  })
}

export async function listEditorProjects(): Promise<EditorProjectSummary[]> {
  const database = await openDatabase()
  const transaction = database.transaction(projectsStore, 'readonly')
  const done = transactionDone(transaction)
  const projects = await requestValue(transaction.objectStore(projectsStore).getAll()) as EditorProject[]
  await done
  return projects.map((project) => ({
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
    modifiedAt: project.modifiedAt,
    output: project.output,
    thumbnail: project.thumbnail,
    clipCount: project.tracks.reduce((count, track) => count + track.clips.length, 0),
    durationSeconds: project.tracks.reduce((duration, track) => track.clips.reduce((trackEnd, clip) => Math.max(trackEnd, clip.positionSeconds + Math.max(0, (clip.sourceEndSeconds ?? 0) - clip.sourceStartSeconds)), duration), 0),
  })).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
}

export async function readEditorProject(id: string): Promise<EditorProject | null> {
  const database = await openDatabase()
  const transaction = database.transaction(projectsStore, 'readonly')
  const done = transactionDone(transaction)
  const project = await requestValue(transaction.objectStore(projectsStore).get(id)) as EditorProject | undefined
  await done
  return project ?? null
}

export async function saveEditorProject(project: EditorProject): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(projectsStore, 'readwrite')
  const done = transactionDone(transaction)
  transaction.objectStore(projectsStore).put(project)
  await done
}

export async function saveEditorAsset(asset: EditorAsset, blob: Blob): Promise<void> {
  if (asset.source !== 'imported-file') throw new Error('APX recordings stay in the recording library; projects only reference them.')
  const database = await openDatabase()
  const transaction = database.transaction(assetsStore, 'readwrite')
  const done = transactionDone(transaction)
  transaction.objectStore(assetsStore).put({ id: asset.id, blob } satisfies StoredProjectAsset)
  await done
}

export async function readEditorAssetBlob(id: string): Promise<Blob> {
  const database = await openDatabase()
  const transaction = database.transaction(assetsStore, 'readonly')
  const done = transactionDone(transaction)
  const asset = await requestValue(transaction.objectStore(assetsStore).get(id)) as StoredProjectAsset | undefined
  await done
  if (!asset?.blob) throw new Error('This imported project media is missing from this browser profile.')
  return asset.blob
}

export async function deleteEditorProject(id: string): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction([projectsStore, assetsStore], 'readwrite')
  const done = transactionDone(transaction)
  const projects = transaction.objectStore(projectsStore)
  const assets = transaction.objectStore(assetsStore)
  const remaining = await requestValue(projects.getAll()) as EditorProject[]
  const project = remaining.find((candidate) => candidate.id === id)
  projects.delete(id)
  if (project) {
    const sharedAssetIds = new Set(remaining.filter((candidate) => candidate.id !== id).flatMap((candidate) => candidate.assets.map((asset) => asset.id)))
    for (const asset of project.assets) if (asset.source === 'imported-file' && !sharedAssetIds.has(asset.id)) assets.delete(asset.id)
  }
  await done
  if (readLastEditorProject() === id) rememberEditorProject(null)
  try { localStorage.removeItem(viewKey(id)) } catch { /* The project has already been removed. */ }
}

export function editorMediaUrl(media: EditorMedia) {
  return typeof media === 'string' ? media : URL.createObjectURL(media)
}

export function localEditorMediaUrl(id: string) {
  return `apx://app/_studio_media/${encodeURIComponent(id)}`
}

export function releaseEditorMediaUrl(url: string) {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
}

export async function measureEditorMedia(source: EditorMedia, kind: EditorAsset['kind']): Promise<{ durationSeconds: number | null; width: number | null; height: number | null; hasAudio?: boolean }> {
  if (kind === 'image') {
    const url = editorMediaUrl(source)
    try {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.src = url
      await image.decode()
      return { durationSeconds: null, width: image.naturalWidth || null, height: image.naturalHeight || null }
    } finally { releaseEditorMediaUrl(url) }
  }
  const url = editorMediaUrl(source)
  try {
    const media = document.createElement(kind === 'video' ? 'video' : 'audio')
    media.preload = 'metadata'
    media.crossOrigin = 'anonymous'
    media.src = url
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Timed out while reading media information.')), 20_000)
      media.onloadedmetadata = () => { window.clearTimeout(timeout); resolve() }
      media.onerror = () => { window.clearTimeout(timeout); reject(new Error(typeof source === 'string' ? 'Studio could not read this clip. Check that the original file still exists and uses a supported codec.' : 'Studio could not read this media format.')) }
    })
    let hasAudio: boolean | undefined
    const video = media instanceof HTMLVideoElement ? media as HTMLVideoElement & { captureStream?: () => MediaStream } : null
    if (video?.captureStream) {
      try {
        const stream = video.captureStream()
        if (stream.getVideoTracks().length) hasAudio = stream.getAudioTracks().length > 0
        stream.getTracks().forEach((track) => track.stop())
      } catch { /* Track introspection is optional for unsupported sources. */ }
    }
    return {
      durationSeconds: Number.isFinite(media.duration) ? media.duration : null,
      width: media instanceof HTMLVideoElement ? media.videoWidth || null : null,
      height: media instanceof HTMLVideoElement ? media.videoHeight || null : null,
      hasAudio,
    }
  } finally { releaseEditorMediaUrl(url) }
}
