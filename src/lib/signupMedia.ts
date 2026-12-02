import { AVATAR_BUCKET } from './avatar.ts'
import { BANNER_BUCKET } from './banner.ts'
import { supabase } from './supabase.ts'

type MediaKind = 'avatar' | 'banner'
type PendingMedia = { id: string; userId: string; kind: MediaKind; file: Blob; contentType: string }
const DATABASE = 'apx-signup-media'
const STORE = 'pending-uploads'
const activeUploads = new Map<string, Promise<void>>()

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('Browser media storage is unavailable.')); return }
    const request = indexedDB.open(DATABASE, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open browser media storage.'))
  })
}

async function writeMedia(items: PendingMedia[]): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite')
      for (const item of items) transaction.objectStore(STORE).put(item)
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Could not save selected images.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Could not save selected images.'))
    })
  } finally { db.close() }
}

async function listMedia(userId: string): Promise<PendingMedia[]> {
  const db = await openDatabase()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll()
      request.onsuccess = () => resolve((request.result as PendingMedia[]).filter((item) => item.userId === userId))
      request.onerror = () => reject(request.error ?? new Error('Could not read selected images.'))
    })
  } finally { db.close() }
}

async function removeMedia(id: string): Promise<void> {
  const db = await openDatabase()
  try {
    await new Promise<void>((resolve, reject) => {
      const request = db.transaction(STORE, 'readwrite').objectStore(STORE).delete(id)
      request.onsuccess = () => resolve()
      request.onerror = () => reject(request.error ?? new Error('Could not clear an uploaded image.'))
    })
  } finally { db.close() }
}

export async function savePendingSignupMedia(userId: string, avatar: File | null, banner: File | null): Promise<void> {
  const items: PendingMedia[] = []
  for (const [kind, file] of [['avatar', avatar], ['banner', banner]] as const) {
    if (!file) continue
    items.push({ id: `${userId}:${kind}`, userId, kind, file, contentType: file.type })
  }
  if (items.length) await writeMedia(items)
}

export function uploadPendingSignupMedia(userId: string): Promise<void> {
  if (!supabase || !userId) return Promise.resolve()
  const active = activeUploads.get(userId)
  if (active) return active
  const task = processPendingSignupMedia(userId).finally(() => activeUploads.delete(userId))
  activeUploads.set(userId, task)
  return task
}

async function processPendingSignupMedia(userId: string): Promise<void> {
  const db = supabase
  if (!db) return
  const items = await listMedia(userId)
  for (const item of items) {
    const bucket = item.kind === 'avatar' ? AVATAR_BUCKET : BANNER_BUCKET
    const column = item.kind === 'avatar' ? 'avatar_url' : 'banner_url'
    const extension = item.contentType === 'image/png' ? 'png' : item.contentType === 'image/webp' ? 'webp' : 'jpg'
    const path = `${userId}/${item.kind}-${crypto.randomUUID()}.${extension}`
    const { error: uploadError } = await db.storage.from(bucket).upload(path, item.file, {
      contentType: item.contentType,
      upsert: false,
      cacheControl: '3600',
    })
    if (uploadError) continue
    const { error: profileError } = await db.from('profiles').update({ [column]: path }).eq('id', userId)
    if (profileError) {
      await db.storage.from(bucket).remove([path])
      continue
    }
    await removeMedia(item.id)
  }
}
