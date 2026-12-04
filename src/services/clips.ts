import { supabase } from '../lib/supabase.ts'
import type { SupportedClipMime } from '../lib/clipUpload.ts'
import { Upload } from 'tus-js-client'

export type ClipVisibility = 'private' | 'friends' | 'public'
export type ClipStatus = 'uploading' | 'ready' | 'archived' | 'failed'
export type ClipCategory = 'highlight' | 'clutch' | 'funny' | 'educational' | 'guide' | 'mechanics' | 'strategy' | 'other'

export type Clip = {
  id: string
  owner_id: string
  title: string
  description: string
  game_id: string
  category: ClipCategory
  visibility: ClipVisibility
  status: ClipStatus
  storage_path: string
  original_name: string
  upload_size: number | string
  mime_type: SupportedClipMime
  file_size: number | string | null
  duration_ms: number | null
  created_at: string
  updated_at: string
  playback_url?: string
}

export type ClipCollection = {
  id: string
  owner_id: string
  name: string
  description: string
  created_at: string
  updated_at: string
  clip_ids: string[]
}

type NewClipUploadInput = {
  ownerId: string
  title: string
  description: string
  gameId: string
  category: ClipCategory
  visibility: ClipVisibility
  durationMs: number | null
}

type UploadClipInput = NewClipUploadInput & {
  clipId: string
  file: File
  mimeType: SupportedClipMime
  onProgress: (percent: number) => void
  onStage: (stage: 'uploading' | 'verifying') => void
  signal?: AbortSignal
}

function client() {
  if (!supabase) throw new Error('APX Clips needs a configured Supabase connection.')
  return supabase
}

function throwIfError(error: { message: string } | null, label: string): void {
  if (!error) return
  if (error.message.includes('schema cache') && /apx_clip/i.test(error.message)) {
    throw new Error('APX Clips needs its database migrations before the library can load. Apply the pending APX Clips migrations, then refresh.')
  }
  throw new Error(`${label}: ${error.message}`)
}

export async function loadClips(view: 'discover' | 'mine' | 'saved', userId: string): Promise<Clip[]> {
  const db = client()
  let query = db.from('apx_clips').select('id,owner_id,title,description,game_id,category,visibility,status,storage_path,original_name,upload_size,mime_type,file_size,duration_ms,created_at,updated_at')

  if (view === 'discover') {
    query = query.eq('status', 'ready').eq('visibility', 'public')
  } else if (view === 'mine') {
    query = query.eq('owner_id', userId).neq('status', 'archived')
  } else {
    const { data: saves, error } = await db.from('apx_clip_saves').select('clip_id').eq('user_id', userId).order('created_at', { ascending: false }).limit(200)
    throwIfError(error, 'Could not load saved clips')
    const ids = (saves ?? []).map((row) => row.clip_id as string)
    if (!ids.length) return []
    query = query.in('id', ids).eq('status', 'ready')
  }

  const { data, error } = await query.order('created_at', { ascending: false }).limit(100)
  throwIfError(error, 'Could not load clips')
  const clips = (data ?? []) as unknown as Clip[]
  if (!clips.length) return clips

  const { data: signed, error: signedError } = await db.storage.from('apx-clips').createSignedUrls(clips.map((clip) => clip.storage_path), 900)
  throwIfError(signedError, 'Could not load clip playback')
  return clips.map((clip, index) => ({ ...clip, playback_url: signed?.[index]?.signedUrl ?? undefined }))
}

export async function refreshClipPlaybackUrl(storagePath: string): Promise<string> {
  const { data, error } = await client().storage.from('apx-clips').createSignedUrl(storagePath, 900)
  throwIfError(error, 'Could not refresh clip playback')
  if (!data?.signedUrl) throw new Error('Could not refresh clip playback.')
  return data.signedUrl
}

export async function createTemporaryClipShareUrl(userId: string, clipId: string): Promise<string> {
  const { data: clip, error } = await client().from('apx_clips')
    .select('owner_id,status,storage_path')
    .eq('id', clipId)
    .eq('owner_id', userId)
    .maybeSingle()
  throwIfError(error, 'Could not prepare a share link')
  if (!clip || clip.owner_id !== userId || clip.status !== 'ready') {
    throw new Error('Only the owner can share a verified clip.')
  }
  return refreshClipPlaybackUrl(clip.storage_path)
}

export async function loadSavedClipIds(userId: string): Promise<string[]> {
  const { data, error } = await client().from('apx_clip_saves').select('clip_id').eq('user_id', userId).order('created_at', { ascending: false }).limit(200)
  throwIfError(error, 'Could not load saved clips')
  return (data ?? []).map((row) => row.clip_id as string)
}

export async function loadClipCollections(userId: string): Promise<ClipCollection[]> {
  const db = client()
  const { data: rows, error } = await db.from('apx_clip_collections')
    .select('id,owner_id,name,description,created_at,updated_at')
    .eq('owner_id', userId)
    .order('updated_at', { ascending: false })
    .limit(100)
  throwIfError(error, 'Could not load clip collections')
  const collections = (rows ?? []) as Omit<ClipCollection, 'clip_ids'>[]
  if (!collections.length) return []
  const { data: items, error: itemError } = await db.from('apx_clip_collection_items')
    .select('collection_id,clip_id,position,created_at')
    .eq('owner_id', userId)
    .in('collection_id', collections.map((collection) => collection.id))
    .order('position', { ascending: true })
    .order('created_at', { ascending: false })
  throwIfError(itemError, 'Could not load collection clips')
  const clipIds = new Map<string, string[]>()
  for (const item of items ?? []) {
    const ids = clipIds.get(item.collection_id as string) ?? []
    ids.push(item.clip_id as string)
    clipIds.set(item.collection_id as string, ids)
  }
  return collections.map((collection) => ({ ...collection, clip_ids: clipIds.get(collection.id) ?? [] }))
}

export async function loadCollectionClips(collectionId: string): Promise<Clip[]> {
  const db = client()
  const { data: items, error: itemError } = await db.from('apx_clip_collection_items')
    .select('clip_id,position,created_at')
    .eq('collection_id', collectionId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: false })
  throwIfError(itemError, 'Could not load collection clips')
  const ids = (items ?? []).map((item) => item.clip_id as string)
  if (!ids.length) return []
  const { data, error } = await db.from('apx_clips')
    .select('id,owner_id,title,description,game_id,category,visibility,status,storage_path,original_name,upload_size,mime_type,file_size,duration_ms,created_at,updated_at')
    .in('id', ids)
    .eq('status', 'ready')
  throwIfError(error, 'Could not load collection clips')
  const byId = new Map(((data ?? []) as unknown as Clip[]).map((clip) => [clip.id, clip]))
  const clips = ids.flatMap((id) => byId.has(id) ? [byId.get(id)!] : [])
  if (!clips.length) return []
  const { data: signed, error: signedError } = await db.storage.from('apx-clips').createSignedUrls(clips.map((clip) => clip.storage_path), 900)
  throwIfError(signedError, 'Could not load clip playback')
  return clips.map((clip, index) => ({ ...clip, playback_url: signed?.[index]?.signedUrl ?? undefined }))
}

export async function createClipCollection(ownerId: string, name: string, description: string): Promise<void> {
  const { error } = await client().from('apx_clip_collections').insert({ owner_id: ownerId, name: name.trim(), description: description.trim() })
  throwIfError(error, 'Could not create collection')
}

export async function addClipToCollection(ownerId: string, collectionId: string, clipId: string): Promise<void> {
  const { error } = await client().from('apx_clip_collection_items').insert({ owner_id: ownerId, collection_id: collectionId, clip_id: clipId })
  throwIfError(error, 'Could not add clip to collection')
}

export async function removeClipFromCollection(ownerId: string, collectionId: string, clipId: string): Promise<void> {
  const { error } = await client().from('apx_clip_collection_items').delete()
    .eq('owner_id', ownerId).eq('collection_id', collectionId).eq('clip_id', clipId)
  throwIfError(error, 'Could not remove clip from collection')
}

export async function deleteClipCollection(ownerId: string, collectionId: string): Promise<void> {
  const { error } = await client().from('apx_clip_collections').delete().eq('owner_id', ownerId).eq('id', collectionId)
  throwIfError(error, 'Could not delete collection')
}

function resumableEndpoint(baseUrl: string) {
  const parsed = new URL(baseUrl)
  if (parsed.hostname.endsWith('.supabase.co') && !parsed.hostname.endsWith('.storage.supabase.co')) {
    const projectRef = parsed.hostname.slice(0, -'.supabase.co'.length)
    return `https://${projectRef}.storage.supabase.co/storage/v1/upload/resumable`
  }
  return `${baseUrl.replace(/\/$/, '')}/storage/v1/upload/resumable`
}

async function uploadWithProgress(input: UploadClipInput, storagePath: string) {
  const baseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined
  if (!baseUrl || !publishableKey) throw new Error('Supabase storage is not configured.')
  const { data: { session }, error: sessionError } = await client().auth.getSession()
  if (sessionError || !session?.access_token) throw new Error('Sign in again before uploading a clip.')
  if (input.signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError')

  const upload = new Upload(input.file, {
    endpoint: resumableEndpoint(baseUrl),
    headers: { apikey: publishableKey, Authorization: `Bearer ${session.access_token}`, 'x-upsert': 'false' },
    metadata: { bucketName: 'apx-clips', objectName: storagePath, contentType: input.mimeType, cacheControl: '3600' },
    chunkSize: 6 * 1024 * 1024,
    retryDelays: [0, 3000, 5000, 10000, 20000],
    uploadDataDuringCreation: true,
    removeFingerprintOnSuccess: true,
    fingerprint: async (file) => `apx-clips:${input.ownerId}:${input.clipId}:${file.name}:${file.size}:${file.lastModified}`,
    onProgress: (bytesSent, bytesTotal) => input.onProgress(bytesTotal > 0 ? Math.round((bytesSent / bytesTotal) * 100) : 0),
  })
  const previousUploads = await upload.findPreviousUploads()
  if (previousUploads.length) upload.resumeFromPreviousUpload(previousUploads[0])
  if (input.signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError')

  return new Promise<void>((resolve, reject) => {
    let settled = false
    const cleanup = () => input.signal?.removeEventListener('abort', abortUpload)
    const fail = (error: Error) => { if (!settled) { settled = true; cleanup(); reject(error) } }
    const finish = () => { if (!settled) { settled = true; cleanup(); input.onProgress(100); resolve() } }
    const abortUpload = () => {
      if (settled) return
      settled = true
      cleanup()
      void upload.abort(true).catch(() => undefined).finally(() => reject(new DOMException('Upload cancelled.', 'AbortError')))
    }
    input.signal?.addEventListener('abort', abortUpload, { once: true })
    upload.options.onError = (error) => fail(error instanceof Error ? error : new Error('The resumable upload failed. Retry the same file to continue.'))
    upload.options.onSuccess = finish
    if (input.signal?.aborted) { abortUpload(); return }
    upload.start()
  })
}

class ClipValidationError extends Error {
  status: number | undefined
  constructor(message: string, status?: number) { super(message); this.status = status }
}

export async function validateClipUpload(clipId: string): Promise<void> {
  const { data, error } = await client().functions.invoke('apx-clip-validate', { body: { clip_id: clipId } })
  if (error) {
    const response = (error as { context?: Response }).context
    const body = response ? await response.clone().json().catch(() => null) as { error?: string } | null : null
    throw new ClipValidationError(body?.error ?? error.message ?? 'APX could not verify this video yet. Try again shortly.', response?.status)
  }
  if (data?.status !== 'ready') throw new ClipValidationError('APX has not confirmed the uploaded video yet.')
}

export async function createClipUpload(input: NewClipUploadInput & { file: File; mimeType: SupportedClipMime }): Promise<string> {
  const db = client()
  const id = crypto.randomUUID()
  const extension = input.mimeType === 'video/mp4' ? 'mp4' : 'webm'
  const path = `${input.ownerId}/${id}/original.${extension}`
  const { error: insertError } = await db.from('apx_clips').insert({
    id,
    owner_id: input.ownerId,
    title: input.title.trim(),
    description: input.description.trim(),
    game_id: input.gameId,
    category: input.category,
    // Start private; uploadClip applies the user's chosen visibility while the
    // row is still uploading, before the validator can mark it ready.
    visibility: 'private',
    status: 'uploading',
    storage_path: path,
    original_name: input.file.name.slice(0, 180),
    upload_size: input.file.size,
    mime_type: input.mimeType,
    duration_ms: input.durationMs,
  })
  throwIfError(insertError, 'Could not start this upload')
  return id
}

export async function uploadClip(input: UploadClipInput): Promise<void> {
  const db = client()
  const { data: clip, error } = await db.from('apx_clips').select('owner_id,status,storage_path,original_name,upload_size,mime_type')
    .eq('id', input.clipId).eq('owner_id', input.ownerId).maybeSingle()
  throwIfError(error, 'Could not continue this upload')
  if (!clip || clip.owner_id !== input.ownerId) throw new Error('This upload does not belong to your account.')
  if (clip.status === 'ready') return
  if (clip.status !== 'uploading') throw new Error('This clip is no longer awaiting an upload.')
  if (clip.original_name !== input.file.name.slice(0, 180) || Number(clip.upload_size) !== input.file.size || clip.mime_type !== input.mimeType) {
    throw new Error('Choose the same video file that started this upload.')
  }
  const { error: metadataError } = await db.from('apx_clips').update({
    title: input.title.trim(),
    description: input.description.trim(),
    game_id: input.gameId,
    category: input.category,
    visibility: input.visibility,
    updated_at: new Date().toISOString(),
  }).eq('id', input.clipId).eq('owner_id', input.ownerId)
  throwIfError(metadataError, 'Could not update the pending clip')

  try { await validateClipUpload(input.clipId); return }
  catch (error) {
    if (!(error instanceof ClipValidationError) || error.status !== 409) throw error
  }

  try {
    input.onStage('uploading')
    await uploadWithProgress(input, clip.storage_path)
    input.onStage('verifying')
    await validateClipUpload(input.clipId)
  } catch (error) {
    if (input.signal?.aborted) {
      const { error: cleanupError } = await db.storage.from('apx-clips').remove([clip.storage_path])
      if (cleanupError) throw new Error('The upload stopped, but its partial file could not be removed. Use Delete from My Clips to try again.')
      const { error: rowError } = await db.from('apx_clips').delete().eq('id', input.clipId).eq('owner_id', input.ownerId)
      throwIfError(rowError, 'Could not remove the cancelled upload')
    }
    throw error
  }
}

export async function updateClip(clipId: string, changes: Partial<Pick<Clip, 'title' | 'description' | 'game_id' | 'category' | 'visibility'>>): Promise<void> {
  const { error } = await client().from('apx_clips').update({ ...changes, updated_at: new Date().toISOString() }).eq('id', clipId)
  throwIfError(error, 'Could not update this clip')
}

export async function setClipSaved(userId: string, clipId: string, saved: boolean): Promise<void> {
  const db = client()
  const result = saved
    ? await db.from('apx_clip_saves').insert({ user_id: userId, clip_id: clipId })
    : await db.from('apx_clip_saves').delete().eq('user_id', userId).eq('clip_id', clipId)
  throwIfError(result.error, saved ? 'Could not save this clip' : 'Could not remove this saved clip')
}

export async function deleteClip(clip: Clip): Promise<void> {
  const db = client()
  const { error: storageError } = await db.storage.from('apx-clips').remove([clip.storage_path])
  throwIfError(storageError, 'Could not delete the video file')
  const { error } = await db.from('apx_clips').delete().eq('id', clip.id)
  throwIfError(error, 'Could not delete clip details')
}
