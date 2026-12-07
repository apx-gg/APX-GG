import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react'
import { ArrowLeft, Bookmark, Check, ChevronDown, CircleAlert, Film, Folder, FolderPlus, Gamepad2, Globe2, LoaderCircle, LockKeyhole, Plus, Search, Share2, ShieldCheck, Trash2, Upload, Users, Video, X } from 'lucide-react'
import { PageHeader } from '../components/PageHeader.tsx'
import { useAuth } from '../context/AuthContext.tsx'
import { desktopBridge } from '../platform/desktop.ts'
import { games } from '../data/library.ts'
import { identifyClipFile, readClipDurationMs, type ClipContainer } from '../lib/clipUpload.ts'
import { addClipToCollection, createClipCollection, createClipUpload, createTemporaryClipShareUrl, deleteClip, deleteClipCollection, loadClipCollections, loadCollectionClips, loadClips, loadSavedClipIds, refreshClipPlaybackUrl, removeClipFromCollection, setClipSaved, updateClip, uploadClip, validateClipUpload, type Clip, type ClipCategory, type ClipCollection, type ClipVisibility } from '../services/clips.ts'
import { card, field, focusRing, primaryButton, secondaryButton } from '../styles/ui.ts'

type View = 'mine' | 'discover' | 'saved' | 'collections' | 'upload'
const views: { id: View; label: string }[] = [
  { id: 'mine', label: 'My Clips' }, { id: 'discover', label: 'Discover' }, { id: 'saved', label: 'Saved' }, { id: 'collections', label: 'Collections' }, { id: 'upload', label: 'Upload' },
]
const categories: { id: ClipCategory; label: string }[] = [
  { id: 'highlight', label: 'Highlight' }, { id: 'clutch', label: 'Clutch' }, { id: 'funny', label: 'Funny' },
  { id: 'educational', label: 'Educational' }, { id: 'guide', label: 'Guide' }, { id: 'mechanics', label: 'Mechanics' },
  { id: 'strategy', label: 'Strategy' }, { id: 'other', label: 'Other' },
]

export function ClipsPage() {
  const { user } = useAuth()
  const [view, setView] = useState<View>('mine')
  const [clips, setClips] = useState<Clip[]>([])
  const [collections, setCollections] = useState<ClipCollection[]>([])
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null)
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false)
  const [collectionName, setCollectionName] = useState('')
  const [collectionDescription, setCollectionDescription] = useState('')
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [gameFilter, setGameFilter] = useState('all')
  const [reloadKey, setReloadKey] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [fileContainer, setFileContainer] = useState<ClipContainer | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [gameId, setGameId] = useState<string>(games[0]?.id ?? 'siege')
  const [category, setCategory] = useState<ClipCategory>('highlight')
  const [visibility, setVisibility] = useState<ClipVisibility>('private')
  const [progress, setProgress] = useState<number | null>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadStage, setUploadStage] = useState<'uploading' | 'verifying'>('uploading')
  const [pendingClipId, setPendingClipId] = useState<string | null>(null)
  const [resumeProgress, setResumeProgress] = useState<number | null>(null)
  const [resumeStage, setResumeStage] = useState<'uploading' | 'verifying'>('uploading')
  const [durationMs, setDurationMs] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const abortController = useRef<AbortController | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const refresh = useCallback(() => setReloadKey((key) => key + 1), [])

  useEffect(() => {
    if (!user) return
    let active = true
    setLoading(true)
    setError(null)
    const viewToLoad = view === 'upload' || view === 'collections' ? 'mine' : view
    void Promise.all([
      view === 'collections' && activeCollectionId ? loadCollectionClips(activeCollectionId) : view === 'collections' ? Promise.resolve([]) : loadClips(viewToLoad, user.id),
      loadSavedClipIds(user.id),
      loadClipCollections(user.id),
    ]).then(([loaded, savedIdsResult, loadedCollections]) => {
      if (!active) return
      setClips(loaded)
      setSavedIds(new Set(savedIdsResult))
      setCollections(loadedCollections)
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load clips.')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [user, view, reloadKey, activeCollectionId])

  const visibleClips = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase()
    return clips.filter((clip) => {
      const gameName = games.find((game) => game.id === clip.game_id)?.name ?? clip.game_id
      return (gameFilter === 'all' || clip.game_id === gameFilter)
        && (!needle || `${clip.title} ${clip.description} ${gameName} ${clip.category}`.toLocaleLowerCase().includes(needle))
    })
  }, [clips, search, gameFilter])

  useEffect(() => () => { abortController.current?.abort() }, [])

  async function chooseFile(next: File | undefined) {
    if (!next) return
    setFileError(null)
    setFileContainer(null)
    setFile(next)
    setTitle(next.name.replace(/\.[^.]+$/, '').slice(0, 96))
    setDurationMs(null)
    try {
      const detected = await identifyClipFile(next)
      setFileContainer(detected)
      const duration = await readClipDurationMs(next)
      setDurationMs(duration)
    } catch (cause) {
      setFile(null)
      setFileError(cause instanceof Error ? cause.message : 'That video could not be read.')
    }
  }

  async function submitUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !file || !fileContainer) return
    setUploading(true)
    setActionError(null)
    setProgress(0)
    setUploadStage('uploading')
    const controller = new AbortController()
    abortController.current = controller
    try {
      const clipId = pendingClipId ?? await createClipUpload({
        ownerId: user.id,
        file,
        mimeType: fileContainer.mimeType,
        title,
        description,
        gameId,
        category,
        visibility,
        durationMs,
      })
      if (!pendingClipId) setPendingClipId(clipId)
      await uploadClip({
        ownerId: user.id,
        clipId,
        file,
        mimeType: fileContainer.mimeType,
        title,
        description,
        gameId,
        category,
        visibility,
        durationMs,
        onProgress: setProgress,
        onStage: setUploadStage,
        signal: controller.signal,
      })
      setNotice('Clip uploaded and verified. It is ready in My Clips.')
      desktopBridge.overlay.studioEvent({ key: `sync:${clipId}`, category: 'sync', severity: 'info', title: 'Clip synchronization completed' })
      setFile(null)
      setFileContainer(null)
      setPendingClipId(null)
      setTitle('')
      setDescription('')
      setProgress(null)
      setView('mine')
      refresh()
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'AbortError') setPendingClipId(null)
      setActionError(cause instanceof Error ? cause.message : 'The clip could not be uploaded.')
      setProgress(null)
    } finally {
      setUploading(false)
      abortController.current = null
    }
  }

  async function retryValidation(clip: Clip) {
    setBusyId(clip.id); setActionError(null); setNotice(null)
    setResumeProgress(null); setResumeStage('verifying')
    try {
      await validateClipUpload(clip.id)
      desktopBridge.overlay.studioEvent({ key: `sync:${clip.id}`, category: 'sync', severity: 'info', title: 'Clip synchronization completed' })
      setNotice(`“${clip.title}” is ready to play.`)
      refresh()
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not verify this video yet.') }
    finally { setBusyId(null) }
  }

  async function resumeUpload(clip: Clip, source: File) {
    if (!user) return
    setBusyId(clip.id); setActionError(null); setResumeProgress(0); setResumeStage('uploading')
    try {
      const detected = await identifyClipFile(source)
      if (source.name.slice(0, 180) !== clip.original_name || source.size !== Number(clip.upload_size) || detected.mimeType !== clip.mime_type) {
        throw new Error('Choose the same video file that started this upload.')
      }
      await uploadClip({
        ownerId: user.id,
        clipId: clip.id,
        file: source,
        mimeType: detected.mimeType,
        title: clip.title,
        description: clip.description,
        gameId: clip.game_id,
        category: clip.category,
        visibility: clip.visibility,
        durationMs: clip.duration_ms,
        onProgress: setResumeProgress,
        onStage: setResumeStage,
      })
      desktopBridge.overlay.studioEvent({ key: `sync:${clip.id}`, category: 'sync', severity: 'info', title: 'Clip synchronization completed' })
      setNotice(`“${clip.title}” is ready to play.`)
      refresh()
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not resume this upload.') }
    finally { setBusyId(null); setResumeProgress(null) }
  }

  async function removeClip(clip: Clip) {
    if (!window.confirm(`Permanently delete “${clip.title}” and its uploaded video?`)) return
    setBusyId(clip.id); setActionError(null); setNotice(null)
    try { await deleteClip(clip); setNotice('Clip deleted.'); refresh() }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not delete this clip.') }
    finally { setBusyId(null) }
  }

  async function toggleSaved(clip: Clip) {
    if (!user) return
    const saved = savedIds.has(clip.id)
    setBusyId(clip.id); setActionError(null)
    try {
      await setClipSaved(user.id, clip.id, !saved)
      setSavedIds((current) => { const next = new Set(current); if (saved) next.delete(clip.id); else next.add(clip.id); return next })
      if (view === 'saved' && saved) setClips((current) => current.filter((item) => item.id !== clip.id))
      setNotice(saved ? 'Removed from Saved.' : 'Saved to your library.')
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not update saved clips.') }
    finally { setBusyId(null) }
  }

  async function shareClip(clip: Clip) {
    if (!user) return
    if (clip.visibility !== 'public' && !window.confirm('Anyone with this temporary link can watch the clip for up to 15 minutes. Copy the link?')) return
    setBusyId(clip.id); setActionError(null)
    try {
      const url = await createTemporaryClipShareUrl(user.id, clip.id)
      await navigator.clipboard.writeText(url)
      setNotice('A temporary clip link was copied. It expires in 15 minutes.')
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not create a share link.') }
    finally { setBusyId(null) }
  }

  async function changeVisibility(clip: Clip, next: ClipVisibility) {
    setBusyId(clip.id); setActionError(null)
    try { await updateClip(clip.id, { visibility: next }); setClips((current) => current.map((item) => item.id === clip.id ? { ...item, visibility: next } : item)); setNotice('Visibility updated.') }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not update visibility.') }
    finally { setBusyId(null) }
  }

  async function saveCollection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || !collectionName.trim()) return
    setActionError(null)
    try {
      await createClipCollection(user.id, collectionName, collectionDescription)
      setCollectionName('')
      setCollectionDescription('')
      setCreateCollectionOpen(false)
      setNotice('Collection created.')
      refresh()
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not create collection.') }
  }

  async function addClip(clipId: string, collectionId: string) {
    if (!user) return
    setBusyId(clipId); setActionError(null)
    try {
      await addClipToCollection(user.id, collectionId, clipId)
      setNotice('Clip added to collection.')
      refresh()
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not add clip to collection.') }
    finally { setBusyId(null) }
  }

  async function removeCollectionClip(clipId: string) {
    if (!user || !activeCollectionId) return
    setBusyId(clipId); setActionError(null)
    try {
      await removeClipFromCollection(user.id, activeCollectionId, clipId)
      setClips((current) => current.filter((clip) => clip.id !== clipId))
      setCollections((current) => current.map((collection) => collection.id === activeCollectionId
        ? { ...collection, clip_ids: collection.clip_ids.filter((id) => id !== clipId) }
        : collection))
      setNotice('Removed from collection.')
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not remove clip from collection.') }
    finally { setBusyId(null) }
  }

  async function removeCollection(collection: ClipCollection) {
    if (!user || !window.confirm(`Delete “${collection.name}”? The clips themselves will stay in My Clips.`)) return
    setActionError(null)
    try {
      await deleteClipCollection(user.id, collection.id)
      if (activeCollectionId === collection.id) setActiveCollectionId(null)
      setNotice('Collection deleted. Your clips were kept.')
      refresh()
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Could not delete collection.') }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) { void chooseFile(event.target.files?.[0]) }
  function onDrop(event: DragEvent<HTMLDivElement>) { event.preventDefault(); setDragging(false); void chooseFile(event.dataTransfer.files[0]) }

  return (
    <div className="min-w-0 pb-8">
      <PageHeader title="Clips" description="Keep your gameplay highlights in one place. Your uploads stay private unless you choose otherwise." />
      <section className={`${card} mb-5 overflow-hidden`} aria-label="Clip library">
        <div className="flex gap-1 overflow-x-auto border-b border-line px-3 pt-2 sm:px-4" role="tablist" aria-label="Clip views">
          {views.map((item) => <button key={item.id} type="button" role="tab" aria-selected={view === item.id} onClick={() => { setView(item.id); setNotice(null); setActionError(null) }} className={`relative shrink-0 px-3 py-3 text-sm transition-colors ${view === item.id ? 'text-accent-soft' : 'text-muted hover:text-ink'} ${focusRing}`}>
            {item.id === 'mine' ? <Film size={15} className="mr-2 inline" /> : item.id === 'discover' ? <Search size={15} className="mr-2 inline" /> : item.id === 'saved' ? <Bookmark size={15} className="mr-2 inline" /> : item.id === 'collections' ? <Folder size={15} className="mr-2 inline" /> : <Upload size={15} className="mr-2 inline" />}
            {item.label}{view === item.id ? <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-accent" /> : null}
          </button>)}
        </div>

        {view === 'upload' ? <div className="grid gap-5 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.8fr)] lg:p-6">
          <form className="space-y-4" onSubmit={(event) => void submitUpload(event)}>
            <div>
              <h2 className="text-lg font-semibold text-ink">Upload a clip</h2>
              <p className="mt-1 text-sm text-muted">MP4 and WebM are supported in this first upload release.</p>
            </div>
            <div onDragOver={(event) => { event.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={onDrop} className={`rounded-xl border border-dashed p-6 text-center transition-colors ${dragging ? 'border-accent bg-accent/10' : 'border-line bg-background/50'}`}>
              <input ref={fileInput} type="file" accept="video/mp4,video/webm,.mp4,.webm" className="sr-only" onChange={onInputChange} aria-label="Choose an MP4 or WebM video" disabled={uploading || Boolean(pendingClipId)} />
              <Video size={24} className="mx-auto text-accent-soft" />
              <p className="mt-2 text-sm font-medium text-ink">{file?.name ?? 'Drop a video here'}</p>
              {file ? <p className="mt-1 text-xs text-muted">{formatBytes(file.size)}{durationMs ? ` · ${formatDuration(durationMs)}` : ''}</p> : <p className="mt-1 text-xs text-muted">Choose a file from your device or drag it into this area.</p>}
              <button type="button" onClick={() => fileInput.current?.click()} className={`${secondaryButton} mt-4`} disabled={uploading || Boolean(pendingClipId)}>{file ? 'Choose another video' : 'Choose video'}</button>
            </div>
            {fileError ? <p role="alert" className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{fileError}</p> : null}
            <label className="block text-sm text-muted">Title<input required maxLength={96} className={`${field} mt-1`} value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Give this moment a name" /></label>
            <label className="block text-sm text-muted">Description<textarea maxLength={1200} rows={3} className={`${field} mt-1 resize-y`} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Add context, if you like" /></label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="relative block text-sm text-muted">Game<span className="sr-only">Select game</span><Gamepad2 size={14} className="pointer-events-none absolute bottom-3 left-3 text-muted" /><select className={`${field} mt-1 appearance-none pl-9 pr-8`} value={gameId} onChange={(event) => setGameId(event.target.value)}>{games.map((game) => <option value={game.id} key={game.id}>{game.name}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute bottom-3 right-3 text-muted" /></label>
              <label className="relative block text-sm text-muted">Category<span className="sr-only">Select category</span><select className={`${field} mt-1 appearance-none pr-8`} value={category} onChange={(event) => setCategory(event.target.value as ClipCategory)}>{categories.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute bottom-3 right-3 text-muted" /></label>
            </div>
            <label className="relative block text-sm text-muted">Who can see this?<span className="sr-only">Choose clip visibility</span><select className={`${field} mt-1 appearance-none pr-8`} value={visibility} onChange={(event) => setVisibility(event.target.value as ClipVisibility)}><option value="private">Private — only me</option><option value="friends">Friends</option><option value="public">Public in APX</option></select><ChevronDown size={14} className="pointer-events-none absolute bottom-3 right-3 text-muted" /></label>
            <div className="rounded-lg border border-line bg-background/60 p-3 text-xs leading-5 text-muted"><ShieldCheck size={14} className="mr-2 inline text-accent-soft" />Uploads start private. APX validates the video header before making it playable. Clips are not sent to an AI service.</div>
            {uploading ? <div aria-live="polite" className="space-y-2"><div className="flex justify-between text-xs text-muted"><span>{uploadStage === 'uploading' ? 'Uploading original video' : 'Verifying the video'}</span>{uploadStage === 'uploading' ? <span>{progress ?? 0}%</span> : <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" />}</div>{uploadStage === 'uploading' ? <><progress className="h-1.5 w-full accent-accent" max={100} value={progress ?? 0} /><button type="button" className={`${secondaryButton} w-full`} onClick={() => abortController.current?.abort()}><X size={14} /> Cancel upload</button></> : <p className="text-xs text-muted">Checking the uploaded file signature and storage record.</p>}</div> : <button type="submit" className={`${primaryButton} w-full justify-center`} disabled={!file || !fileContainer || !title.trim()}><Upload size={15} /> {pendingClipId ? 'Resume upload' : 'Upload privately'}</button>}
          </form>
          <div className="min-w-0">
            <h3 className="mb-2 text-sm font-semibold text-ink">Preview</h3>
            {file ? <VideoPreview file={file} /> : <div className={`${card} grid min-h-52 place-items-center border-dashed bg-background/40`}><div className="text-center text-sm text-muted"><Video size={24} className="mx-auto mb-2 opacity-60" />Your video preview will appear here.</div></div>}
            <p className="mt-3 text-xs leading-5 text-muted">The upload uses real transfer progress. Processing, trimming, transcoding, and AI review are not connected in this release.</p>
          </div>
        </div> : view === 'collections' && !activeCollectionId ? <div className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">Your collections</h2><p className="mt-1 text-sm text-muted">Organize your own clips into private folders.</p></div><button type="button" className={primaryButton} onClick={() => setCreateCollectionOpen((open) => !open)}><FolderPlus size={15} /> New collection</button></div>
          {createCollectionOpen ? <form className="mb-4 grid gap-3 rounded-xl border border-line bg-background/45 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end" onSubmit={(event) => void saveCollection(event)}><label className="text-xs text-muted">Name<input className={`${field} mt-1`} maxLength={64} required value={collectionName} onChange={(event) => setCollectionName(event.target.value)} placeholder="Ranked highlights" /></label><label className="text-xs text-muted">Description (optional)<input className={`${field} mt-1`} maxLength={280} value={collectionDescription} onChange={(event) => setCollectionDescription(event.target.value)} placeholder="Moments to review before the next session" /></label><button className={primaryButton} type="submit" disabled={!collectionName.trim()}><Plus size={14} /> Create</button></form> : null}
          {loading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, index) => <div key={index} className="h-32 animate-pulse rounded-lg border border-line bg-white/[0.025] motion-reduce:animate-none" />)}</div> : error ? <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4"><p role="alert" className="text-sm text-rose-200">{error}</p><button className={`${secondaryButton} mt-3`} onClick={refresh}>Try again</button></div> : collections.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{collections.map((collection) => <article key={collection.id} className={`${card} p-4`}><div className="flex items-start justify-between gap-3"><button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setActiveCollectionId(collection.id); setSearch(''); setGameFilter('all') }}><span className="grid size-10 place-items-center rounded-xl border border-line bg-background text-accent-soft"><Folder size={18} /></span><h3 className="mt-3 truncate text-sm font-semibold text-ink">{collection.name}</h3><p className="mt-1 line-clamp-2 min-h-10 text-xs leading-5 text-muted">{collection.description || 'A private collection of gameplay clips.'}</p><span className="mt-3 block text-[11px] text-muted">{collection.clip_ids.length} {collection.clip_ids.length === 1 ? 'clip' : 'clips'}</span></button><button type="button" className={`${secondaryButton} px-2 py-1.5 text-xs`} onClick={() => void removeCollection(collection)} aria-label={`Delete ${collection.name}`}>Delete</button></div></article>)}</div> : <div className={`${card} grid min-h-48 place-items-center border-dashed bg-background/40 p-6 text-center`}><div><span className="mx-auto grid size-11 place-items-center rounded-xl border border-line bg-card text-accent-soft"><Folder size={19} /></span><h3 className="mt-3 text-base font-semibold text-ink">Your collections start here</h3><p className="mt-1 max-w-sm text-sm leading-6 text-muted">Create a private folder, then add clips from My Clips as your library grows.</p><button type="button" className={`${primaryButton} mt-4`} onClick={() => setCreateCollectionOpen(true)}><FolderPlus size={14} /> Create your first collection</button></div></div>}
        </div> : view === 'collections' && activeCollectionId ? <div className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-3"><button type="button" className={`${secondaryButton} px-2.5`} onClick={() => setActiveCollectionId(null)} aria-label="Back to collections"><ArrowLeft size={15} /></button><div><h2 className="text-lg font-semibold text-ink">{collections.find((collection) => collection.id === activeCollectionId)?.name ?? 'Collection'}</h2><p className="mt-1 text-sm text-muted">Private · {clips.length} {clips.length === 1 ? 'clip' : 'clips'}</p></div></div><button type="button" className={secondaryButton} onClick={() => setView('mine')}><Film size={14} /> Browse My Clips</button></div>
          <CollectionClipResults clips={visibleClips} loading={loading} error={error} savedIds={savedIds} userId={user?.id} busyId={busyId} resumeProgress={resumeProgress} resumeStage={resumeStage} collections={collections} onRetry={retryValidation} onResume={resumeUpload} onDelete={removeClip} onSave={toggleSaved} onShare={shareClip} onVisibility={changeVisibility} onAddToCollection={addClip} onRemoveFromCollection={removeCollectionClip} onRefresh={refresh} onActionError={setActionError} onEmptyUpload={() => setView('upload')} search={Boolean(search) || gameFilter !== 'all'} />
        </div> : <div className="p-4 sm:p-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <label className="relative min-w-0 flex-1"><span className="sr-only">Search clips</span><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className={`${field} pl-9`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search titles, descriptions, games" /></label>
            <label className="relative sm:w-56"><span className="sr-only">Filter by game</span><Gamepad2 size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><select className={`${field} appearance-none pl-9 pr-8`} value={gameFilter} onChange={(event) => setGameFilter(event.target.value)}><option value="all">All games</option>{games.map((game) => <option value={game.id} key={game.id}>{game.name}</option>)}</select><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" /></label>
          </div>
          {loading ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 4 }, (_, index) => <div key={index} className="h-64 animate-pulse rounded-lg border border-line bg-white/[0.025] motion-reduce:animate-none" />)}</div> : error ? <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4"><p role="alert" className="text-sm text-rose-200">{error}</p><button className={`${secondaryButton} mt-3`} onClick={refresh}>Try again</button></div> : visibleClips.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visibleClips.map((clip) => <ClipCard key={clip.id} clip={clip} saved={savedIds.has(clip.id)} isOwner={clip.owner_id === user?.id} busy={busyId === clip.id} retryProgress={busyId === clip.id ? resumeProgress : null} retryStage={resumeStage} collections={collections} onRetry={() => void retryValidation(clip)} onResume={(source) => void resumeUpload(clip, source)} onDelete={() => void removeClip(clip)} onSave={() => void toggleSaved(clip)} onShare={() => void shareClip(clip)} onVisibility={(value) => void changeVisibility(clip, value)} onAddToCollection={(collectionId) => void addClip(clip.id, collectionId)} onMetadataSaved={refresh} onActionError={setActionError} />)}
          </div> : <EmptyClips view={view} search={Boolean(search) || gameFilter !== 'all'} onUpload={() => setView('upload')} />}
        </div>}
      </section>
      {actionError ? <p role="alert" className="mb-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{actionError}<button type="button" className="ml-3 underline" onClick={() => setActionError(null)}>Dismiss</button></p> : null}
      {notice ? <p role="status" className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-200">{notice}<button type="button" className="ml-3 underline" onClick={() => setNotice(null)}>Dismiss</button></p> : null}
      {view !== 'upload' ? <p className="mt-4 text-xs leading-5 text-muted">Discover currently shows only ready clips marked Public in APX. Private and friends-only video playback is protected by signed, short-lived links and database access rules.</p> : null}
    </div>
  )
}

function CollectionClipResults({ clips, loading, error, savedIds, userId, busyId, resumeProgress, resumeStage, collections, onRetry, onResume, onDelete, onSave, onShare, onVisibility, onAddToCollection, onRemoveFromCollection, onRefresh, onActionError, onEmptyUpload, search }: {
  clips: Clip[]
  loading: boolean
  error: string | null
  savedIds: Set<string>
  userId?: string
  busyId: string | null
  resumeProgress: number | null
  resumeStage: 'uploading' | 'verifying'
  collections: ClipCollection[]
  onRetry: (clip: Clip) => void
  onResume: (clip: Clip, file: File) => void
  onDelete: (clip: Clip) => void
  onSave: (clip: Clip) => void
  onShare: (clip: Clip) => void
  onVisibility: (clip: Clip, visibility: ClipVisibility) => void
  onAddToCollection: (clipId: string, collectionId: string) => void
  onRemoveFromCollection: (clipId: string) => void
  onRefresh: () => void
  onActionError: (message: string | null) => void
  onEmptyUpload: () => void
  search: boolean
}) {
  if (loading) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, index) => <div key={index} className="h-64 animate-pulse rounded-lg border border-line bg-white/[0.025] motion-reduce:animate-none" />)}</div>
  if (error) return <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4"><p role="alert" className="text-sm text-rose-200">{error}</p><button className={`${secondaryButton} mt-3`} onClick={onRefresh}>Try again</button></div>
  if (!clips.length) return <EmptyClips view="collections" search={search} onUpload={onEmptyUpload} />
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{clips.map((clip) => <ClipCard key={clip.id} clip={clip} saved={savedIds.has(clip.id)} isOwner={clip.owner_id === userId} busy={busyId === clip.id} retryProgress={busyId === clip.id ? resumeProgress : null} retryStage={resumeStage} collections={collections} onRetry={() => onRetry(clip)} onResume={(file) => onResume(clip, file)} onDelete={() => onDelete(clip)} onSave={() => onSave(clip)} onShare={() => onShare(clip)} onVisibility={(visibility) => onVisibility(clip, visibility)} onAddToCollection={(collectionId) => onAddToCollection(clip.id, collectionId)} onRemoveFromCollection={() => onRemoveFromCollection(clip.id)} onMetadataSaved={onRefresh} onActionError={onActionError} />)}</div>
}

function ClipCard({ clip, saved, isOwner, busy, retryProgress, retryStage, collections, onRetry, onResume, onDelete, onSave, onShare, onVisibility, onAddToCollection, onRemoveFromCollection, onMetadataSaved, onActionError }: {
  clip: Clip
  saved: boolean
  isOwner: boolean
  busy: boolean
  retryProgress: number | null
  retryStage: 'uploading' | 'verifying'
  collections: ClipCollection[]
  onRetry: () => void
  onResume: (file: File) => void
  onDelete: () => void
  onSave: () => void
  onShare: () => void
  onVisibility: (visibility: ClipVisibility) => void
  onAddToCollection?: (collectionId: string) => void
  onRemoveFromCollection?: () => void
  onMetadataSaved: () => void
  onActionError: (message: string | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState(clip.title)
  const [description, setDescription] = useState(clip.description)
  const [saveBusy, setSaveBusy] = useState(false)
  const [playbackUrl, setPlaybackUrl] = useState(clip.playback_url)
  const [playbackUnavailable, setPlaybackUnavailable] = useState(false)
  const playbackRefreshAttempted = useRef(false)
  const resumeInput = useRef<HTMLInputElement>(null)
  const game = games.find((item) => item.id === clip.game_id)
  const visibilityIcon = clip.visibility === 'public' ? <Globe2 size={13} /> : clip.visibility === 'friends' ? <Users size={13} /> : <LockKeyhole size={13} />

  useEffect(() => {
    setPlaybackUrl(clip.playback_url)
    setPlaybackUnavailable(false)
    playbackRefreshAttempted.current = false
  }, [clip.id, clip.playback_url])

  async function recoverPlayback() {
    if (playbackRefreshAttempted.current) { setPlaybackUnavailable(true); setPlaybackUrl(undefined); return }
    playbackRefreshAttempted.current = true
    try { setPlaybackUrl(await refreshClipPlaybackUrl(clip.storage_path)) }
    catch { setPlaybackUnavailable(true); setPlaybackUrl(undefined) }
  }

  async function saveMetadata() {
    setSaveBusy(true)
    onActionError(null)
    try {
      await updateClip(clip.id, { title: title.trim(), description: description.trim() })
      setEditing(false)
      onMetadataSaved()
    } catch (error) {
      onActionError(error instanceof Error ? error.message : 'Could not update this clip.')
    } finally { setSaveBusy(false) }
  }

  return <article className={`${card} group min-w-0 overflow-hidden transition-colors hover:border-white/15 motion-reduce:transition-none`}>
    {clip.status === 'ready' && playbackUrl ? <video className="aspect-video w-full bg-black object-contain" controls preload="metadata" playsInline src={playbackUrl} onError={() => void recoverPlayback()} aria-label={`Play ${clip.title}`} /> : <div className="grid aspect-video place-items-center bg-background/70 text-center">
      {clip.status === 'uploading' ? <div><LoaderCircle size={22} className="mx-auto animate-spin text-accent-soft motion-reduce:animate-none" /><p className="mt-2 text-sm font-medium text-ink">Upload needs verification</p><p className="mt-1 px-4 text-xs text-muted">The video has not been made playable yet.</p></div> : clip.status === 'failed' ? <div><CircleAlert size={22} className="mx-auto text-rose-300" /><p className="mt-2 text-sm font-medium text-ink">Video validation failed</p><p className="mt-1 px-4 text-xs text-muted">This file was not accepted as a supported video.</p></div> : <div><CircleAlert size={22} className="mx-auto text-muted" /><p className="mt-2 text-sm font-medium text-ink">Playback link unavailable</p><p className="mt-1 px-4 text-xs text-muted">{playbackUnavailable ? 'Could not refresh its secure link.' : 'A secure playback link could not be created.'}</p><button type="button" className={`${secondaryButton} mt-3`} onClick={() => { playbackRefreshAttempted.current = false; setPlaybackUnavailable(false); void recoverPlayback() }}>Retry playback</button></div>}
    </div>}
    <div className="p-3.5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {editing ? <div className="space-y-2"><input aria-label="Clip title" maxLength={96} className={field} value={title} onChange={(event) => setTitle(event.target.value)} /><textarea aria-label="Clip description" maxLength={1200} rows={2} className={field} value={description} onChange={(event) => setDescription(event.target.value)} /><div className="flex gap-2"><button className={primaryButton} disabled={saveBusy || !title.trim()} onClick={() => void saveMetadata()}><Check size={14} /> Save</button><button className={secondaryButton} onClick={() => { setTitle(clip.title); setDescription(clip.description); setEditing(false) }}>Cancel</button></div></div> : <><h3 className="truncate text-sm font-semibold text-ink" title={clip.title}>{clip.title}</h3>{clip.description ? <p className="mt-1 line-clamp-2 text-xs leading-5 text-muted">{clip.description}</p> : null}</>}
        </div>
        {isOwner && !editing && clip.status === 'ready' ? <button className={`${secondaryButton} shrink-0 px-2 py-1 text-xs`} onClick={() => setEditing(true)}>Edit</button> : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted"><span>{game?.shortName ?? clip.game_id}</span><span aria-hidden="true">·</span><span>{categories.find((item) => item.id === clip.category)?.label ?? clip.category}</span>{clip.duration_ms ? <><span aria-hidden="true">·</span><span>{formatDuration(clip.duration_ms)}</span></> : null}</div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        {isOwner ? <label className="flex items-center gap-1.5 text-[11px] text-muted">{visibilityIcon}<span className="sr-only">Clip visibility</span><select aria-label="Clip visibility" className="max-w-32 bg-transparent text-[11px] text-muted outline-none" value={clip.visibility} disabled={busy || clip.status !== 'ready'} onChange={(event) => onVisibility(event.target.value as ClipVisibility)}><option value="private">Private</option><option value="friends">Friends</option><option value="public">Public</option></select></label> : <span className="inline-flex items-center gap-1.5 text-[11px] text-muted"><Globe2 size={13} /> Public in APX</span>}
        <span className="text-[11px] text-muted">{new Date(clip.created_at).toLocaleDateString()}</span>
      </div>
      <div className="mt-3 flex gap-2">
        {!isOwner ? <button type="button" className={`${secondaryButton} flex-1 justify-center`} onClick={onSave} disabled={busy}><Bookmark size={14} fill={saved ? 'currentColor' : 'none'} />{saved ? 'Saved' : 'Save'}</button> : clip.status === 'uploading' ? <button type="button" className={`${secondaryButton} flex-1 justify-center`} onClick={onRetry} disabled={busy}>{busy ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" /> : <ShieldCheck size={14} />}{busy ? 'Verifying' : 'Retry verification'}</button> : null}
        {isOwner && clip.status === 'ready' ? <button type="button" className={`${secondaryButton} flex-1 justify-center`} onClick={onShare} disabled={busy} aria-label="Copy temporary share link" title="Anyone with the temporary link can watch until it expires in 15 minutes."><Share2 size={14} />Copy link</button> : null}
        {isOwner && clip.status === 'uploading' ? <><input ref={resumeInput} type="file" accept="video/mp4,video/webm,.mp4,.webm" className="sr-only" aria-label={`Choose source video to resume ${clip.title}`} onChange={(event) => { const source = event.target.files?.[0]; if (source) onResume(source); event.target.value = '' }} /><button type="button" className={`${secondaryButton} flex-1 justify-center`} onClick={() => resumeInput.current?.click()} disabled={busy}>{busy && retryStage === 'uploading' ? <LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" /> : <Upload size={14} />}{busy ? retryStage === 'verifying' ? 'Verifying' : 'Resume' : 'Resume upload'}</button></> : null}
        {isOwner ? <button type="button" className={`${secondaryButton} ${clip.status !== 'ready' ? 'flex-1' : ''} justify-center`} onClick={onDelete} disabled={busy}><Trash2 size={14} />Delete</button> : null}
      </div>
      {isOwner && clip.status === 'ready' ? <div className="mt-2 flex flex-wrap gap-2">
        {collections.some((collection) => !collection.clip_ids.includes(clip.id)) ? <label className="min-w-0 flex-1"><span className="sr-only">Add {clip.title} to a collection</span><select className={`${field} py-1.5 text-xs`} defaultValue="" disabled={busy} onChange={(event) => { if (event.target.value) onAddToCollection?.(event.target.value); event.target.value = '' }}><option value="">Add to collection…</option>{collections.filter((collection) => !collection.clip_ids.includes(clip.id)).map((collection) => <option key={collection.id} value={collection.id}>{collection.name}</option>)}</select></label> : <span className="min-w-0 flex-1 self-center text-[11px] text-muted">{collections.length ? 'In every collection' : 'Create a collection to organize this clip'}</span>}
        {onRemoveFromCollection ? <button type="button" className={`${secondaryButton} px-2 py-1.5 text-xs`} onClick={onRemoveFromCollection} disabled={busy}>Remove from collection</button> : null}
      </div> : null}
      {busy && retryProgress !== null && retryStage === 'uploading' ? <div className="mt-2" aria-live="polite"><div className="mb-1 flex justify-end text-[10px] text-muted">{retryProgress}%</div><progress className="h-1 w-full accent-accent" max={100} value={retryProgress} /></div> : null}
    </div>
  </article>
}

function VideoPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file])
  return <video className="aspect-video w-full rounded-lg border border-line bg-black object-contain" controls preload="metadata" playsInline src={url} aria-label="Selected clip preview" />
}

function EmptyClips({ view, search, onUpload }: { view: View; search: boolean; onUpload: () => void }) {
  const title = search ? 'No clips match those filters' : view === 'discover' ? 'No public clips yet' : view === 'saved' ? 'No saved clips yet' : view === 'collections' ? 'This collection is empty' : 'Your clip library is ready'
  const description = search ? 'Change the search or game filter and try again.' : view === 'discover' ? 'Public clips from APX players will appear here when they publish one.' : view === 'saved' ? 'Save a public clip to keep it close.' : view === 'collections' ? 'Add your own clips to keep related moments together.' : 'Upload a gameplay moment to start building your private library.'
  return <div className={`${card} grid min-h-56 place-items-center border-dashed bg-background/40 p-6 text-center`}><div className="max-w-md"><div className="mx-auto grid h-11 w-11 place-items-center rounded-xl border border-line bg-card text-accent-soft"><Film size={19} /></div><h2 className="mt-3 text-base font-semibold text-ink">{title}</h2><p className="mt-1 text-sm leading-6 text-muted">{description}</p>{(view === 'mine' || view === 'collections') && !search ? <button className={`${primaryButton} mt-4`} onClick={onUpload}><Upload size={14} /> Upload a clip</button> : null}</div></div>
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KiB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

function formatDuration(duration: number) {
  const totalSeconds = Math.floor(duration / 1000)
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`
}
