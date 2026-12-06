import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronLeft, Clapperboard, Copy, Film, FileAudio2, FileImage, FileVideo2, Grid2X2, ImagePlus, Lock, Music2, Pause, Play, Plus, Redo2, Scissors, Search, Trash2, Type, Undo2, Unlock, Volume2, VolumeX } from 'lucide-react'
import type { StudioRecordingFile } from './types.ts'
import type { EditorAsset, EditorClip, EditorProject, EditorProjectSummary, EditorTrack } from './editorTypes.ts'
import { addAssetClip, addTextClip, assetFromRecording, audioPeakEnvelope, clipsInTimelineWindow, clipDuration, createEditorProject, duplicateClip, duplicateProject, exportResolutionWarning, fitMediaInFrame, moveClips, normalizeOutputDimension, projectDuration, removeClip, splitClip, updateClip, updateTrack, withProjectName } from './editorModel.ts'
import { deleteEditorProject, listEditorProjects, measureEditorMedia, readEditorAssetBlob, readEditorProject, saveEditorAsset, saveEditorProject } from './editorStore.ts'

type Props = {
  initialProject: EditorProject | null
  recordings: StudioRecordingFile[]
  isElectron: boolean
  onBack: () => void
  getRecordingBlob: (id: string) => Promise<Blob>
}

type SaveHandle = {
  createWritable: () => Promise<{ write: (value: Blob) => Promise<void>; close: () => Promise<void>; abort: () => Promise<void> }>
  getFile?: () => Promise<File>
}

type SavePickerWindow = Window & {
  showSaveFilePicker?: (options: Record<string, unknown>) => Promise<SaveHandle>
}

const formatTime = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const remaining = safe % 60
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}` : `${minutes}:${String(remaining).padStart(2, '0')}`
}

function createAssetId() { return crypto.randomUUID() }

function clipGainAt(clip: EditorClip, project: EditorProject, timelineSeconds: number, multiplier = 1) {
  const elapsed = Math.max(0, timelineSeconds - clip.positionSeconds)
  const duration = clipDuration(project, clip)
  const fadeIn = clip.audioFadeInSeconds ?? 0
  const fadeOut = clip.audioFadeOutSeconds ?? 0
  const fadeInGain = fadeIn > 0 ? clamp(elapsed / fadeIn, 0, 1) : 1
  const fadeOutGain = fadeOut > 0 ? clamp((duration - elapsed) / fadeOut, 0, 1) : 1
  return clamp(clip.volume * multiplier * fadeInGain * fadeOutGain, 0, 1)
}

function exportVideoBitrate(project: EditorProject) {
  const presetRate = project.output.quality === 'compact' ? 4_000_000 : project.output.quality === 'high' ? 16_000_000 : 8_000_000
  const pixelFactor = (project.output.width * project.output.height) / (1920 * 1080)
  return Math.round(Math.min(50_000_000, Math.max(1_500_000, presetRate * pixelFactor)))
}

function supportedExportMimeTypes() {
  if (typeof MediaRecorder === 'undefined') return []
  return [
    { codec: 'vp9' as const, mimeType: 'video/webm;codecs=vp9,opus', label: 'VP9' },
    { codec: 'vp8' as const, mimeType: 'video/webm;codecs=vp8,opus', label: 'VP8' },
  ].filter((option) => MediaRecorder.isTypeSupported(option.mimeType))
}

function safeExportName(name: string) {
  const base = name.trim().replace(/\.(webm|mp4)$/i, '').replace(/[/:*?"<>|]+/g, '-').slice(0, 120) || 'APX Studio export'
  return `${base}.webm`
}

let activeFilmstripJobs = 0
const queuedFilmstripJobs: Array<() => void> = []

function withFilmstripSlot<T>(signal: AbortSignal, work: () => Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const start = () => {
      if (signal.aborted) { resolve(null); return }
      activeFilmstripJobs += 1
      void work().then(resolve, () => resolve(null)).finally(() => {
        activeFilmstripJobs -= 1
        queuedFilmstripJobs.shift()?.()
      })
    }
    if (activeFilmstripJobs < 2) start()
    else queuedFilmstripJobs.push(start)
  })
}

function waitForVideoEvent(video: HTMLVideoElement, event: 'loadedmetadata' | 'seeked', signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => finish(new Error('Timed out while preparing timeline preview.')), 8_000)
    const onEvent = () => finish()
    const onError = () => finish(new Error('This video could not be decoded for a timeline preview.'))
    const onAbort = () => finish(new DOMException('Timeline preview cancelled.', 'AbortError'))
    const finish = (error?: Error) => {
      window.clearTimeout(timeout)
      video.removeEventListener(event, onEvent)
      video.removeEventListener('error', onError)
      signal.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else resolve()
    }
    video.addEventListener(event, onEvent, { once: true })
    video.addEventListener('error', onError, { once: true })
    signal.addEventListener('abort', onAbort, { once: true })
    if (signal.aborted) onAbort()
  })
}

async function createTimelineFilmstrip(blob: Blob, clip: EditorClip, assetDuration: number | null, signal: AbortSignal) {
  const objectUrl = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.preload = 'metadata'
  video.muted = true
  video.playsInline = true
  try {
    const metadataReady = waitForVideoEvent(video, 'loadedmetadata', signal)
    video.src = objectUrl
    await metadataReady
    if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration)) return null
    const sourceEnd = Math.min(video.duration, assetDuration ?? video.duration, clip.sourceEndSeconds ?? video.duration)
    const sourceStart = Math.min(Math.max(0, clip.sourceStartSeconds), Math.max(0, sourceEnd - .01))
    const span = Math.max(0, sourceEnd - sourceStart)
    const canvas = document.createElement('canvas')
    canvas.width = 192
    canvas.height = 36
    const context = canvas.getContext('2d')
    if (!context) return null
    context.fillStyle = '#111114'
    context.fillRect(0, 0, canvas.width, canvas.height)
    for (let index = 0; index < 4; index += 1) {
      if (signal.aborted) return null
      const fraction = (index + .5) / 4
      const sampleAt = Math.min(Math.max(.01, sourceStart + span * fraction), Math.max(.01, video.duration - .02))
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || Math.abs(video.currentTime - sampleAt) > .01) {
        const seeked = waitForVideoEvent(video, 'seeked', signal)
        video.currentTime = sampleAt
        await seeked
      }
      const cellWidth = canvas.width / 4
      const scale = Math.max(cellWidth / video.videoWidth, canvas.height / video.videoHeight)
      const width = video.videoWidth * scale
      const height = video.videoHeight * scale
      const x = index * cellWidth + (cellWidth - width) / 2
      const y = (canvas.height - height) / 2
      context.drawImage(video, x, y, width, height)
    }
    return canvas.toDataURL('image/jpeg', .55)
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(objectUrl)
  }
}

async function createTimelineStill(blob: Blob) {
  const objectUrl = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = objectUrl
    await image.decode()
    if (!image.naturalWidth || !image.naturalHeight) return null
    const canvas = document.createElement('canvas')
    canvas.width = 192
    canvas.height = 36
    const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    canvas.getContext('2d')?.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
    return canvas.toDataURL('image/jpeg', .55)
  } finally { URL.revokeObjectURL(objectUrl) }
}

async function createAudioWaveform(blob: Blob) {
  const AudioContextConstructor = window.AudioContext
  if (!AudioContextConstructor) return null
  const context = new AudioContextConstructor()
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index))
    return audioPeakEnvelope(channels, 72)
  } finally { await context.close().catch(() => undefined) }
}

function TimelineClipPreview({ asset, clip, duration, getBlob }: { asset: EditorAsset; clip: EditorClip; duration: number; getBlob: (asset: EditorAsset) => Promise<Blob> }) {
  const [filmstrip, setFilmstrip] = useState<{ key: string; image: string } | null>(null)
  const filmstripKey = `${asset.id}:${clip.id}:${clip.sourceStartSeconds}:${clip.sourceEndSeconds ?? ''}:${duration}`
  useEffect(() => {
    if ((asset.kind !== 'video' && asset.kind !== 'image') || duration * 28 < 112) return
    const controller = new AbortController()
    void withFilmstripSlot(controller.signal, async () => {
      const blob = await getBlob(asset)
      return asset.kind === 'image' ? createTimelineStill(blob) : createTimelineFilmstrip(blob, clip, asset.durationSeconds, controller.signal)
    })
      .then((result) => { if (result && !controller.signal.aborted) setFilmstrip({ key: filmstripKey, image: result }) })
    return () => controller.abort()
  }, [asset, clip, duration, filmstripKey, getBlob])
  return (asset.kind === 'video' || asset.kind === 'image') && duration * 28 >= 112 && filmstrip?.key === filmstripKey ? <span className="apx-editor-filmstrip" aria-hidden="true" style={{ backgroundImage: `url("${filmstrip.image}")` }} /> : null
}

function TimelineAudioWaveform({ asset, getBlob }: { asset: EditorAsset; getBlob: (asset: EditorAsset) => Promise<Blob> }) {
  const [waveform, setWaveform] = useState<{ key: string; peaks: number[] } | null>(null)
  const key = `${asset.id}:${asset.modifiedAt}`
  const eligible = asset.sizeBytes <= 8 * 1024 * 1024 && asset.durationSeconds !== null && asset.durationSeconds <= 90
  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    void withFilmstripSlot(controller.signal, async () => createAudioWaveform(await getBlob(asset)))
      .then((peaks) => { if (peaks?.length && !controller.signal.aborted) setWaveform({ key, peaks }) })
    return () => controller.abort()
  }, [asset, eligible, getBlob, key])
  return eligible && waveform?.key === key ? <span className="apx-editor-waveform" aria-hidden="true">{waveform.peaks.map((peak, index) => <i key={index} style={{ height: `${Math.max(8, peak * 100)}%` }} />)}</span> : null
}

function timelineSnapPoints(project: EditorProject, playhead: number) {
  const videoTrack = project.tracks.find((track) => track.kind === 'video')
  const highlights = videoTrack?.clips.flatMap((clip) => {
    const asset = project.assets.find((item) => item.id === clip.assetId)
    const clipEnd = clip.sourceEndSeconds ?? asset?.durationSeconds ?? Infinity
    return (asset?.highlights ?? [])
      .filter((time) => time >= clip.sourceStartSeconds && time <= clipEnd)
      .map((time) => clip.positionSeconds + time - clip.sourceStartSeconds)
  }) ?? []
  return [playhead, ...highlights]
}

function ProjectThumbnail({ asset, getBlob }: { asset: EditorAsset; getBlob: (asset: EditorAsset) => Promise<Blob> }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [thumbnail, setThumbnail] = useState<string | null>(null)
  useEffect(() => {
    const host = hostRef.current
    if (!host || asset.kind === 'audio' || asset.source === 'studio-recording') return
    let cancelled = false
    let objectUrl: string | null = null
    const load = async () => {
      try {
        const blob = await getBlob(asset)
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        if (asset.kind === 'image') {
          const image = new Image()
          image.onload = () => { if (!cancelled) setThumbnail(objectUrl) }
          image.src = objectUrl
          return
        }
        const video = document.createElement('video')
        video.preload = 'metadata'
        video.muted = true
        video.onloadedmetadata = () => { video.currentTime = Math.min(1, Math.max(0, video.duration / 4)) }
        video.onseeked = () => {
          if (cancelled || !video.videoWidth || !video.videoHeight) return
          const canvas = document.createElement('canvas')
          const scale = Math.min(1, 240 / video.videoWidth)
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
          canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
          try { setThumbnail(canvas.toDataURL('image/jpeg', .72)) } catch { /* A blocked canvas keeps the file icon visible. */ }
          video.removeAttribute('src')
          video.load()
        }
        video.src = objectUrl
      } catch { /* The media icon remains available if thumbnail decoding fails. */ }
    }
    let observer: IntersectionObserver | null = null
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver((entries) => { if (entries.some((entry) => entry.isIntersecting)) { observer?.disconnect(); void load() } }, { rootMargin: '100px' })
      observer.observe(host)
    } else void load()
    return () => { cancelled = true; observer?.disconnect(); if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [asset, getBlob])
  const Icon = asset.kind === 'audio' ? FileAudio2 : asset.kind === 'image' ? FileImage : FileVideo2
  return <div ref={hostRef} className="grid h-12 w-[72px] shrink-0 place-items-center overflow-hidden border border-[#303037] bg-[#09090b] text-[#777781]">
    {thumbnail ? <img src={thumbnail} alt="" className="h-full w-full object-cover" /> : <Icon size={19} />}
  </div>
}

function EditorSplitter({ label, onResize }: { label: string; onResize: (delta: number) => void }) {
  const start = useRef<number | null>(null)
  return <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} className="apx-editor-splitter" onPointerDown={(event) => { start.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={(event) => { if (start.current === null || !(event.buttons & 1)) return; const delta = event.clientX - start.current; start.current = event.clientX; onResize(delta) }} onPointerUp={() => { start.current = null }} onKeyDown={(event) => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return; event.preventDefault(); onResize(event.key === 'ArrowLeft' ? -12 : 12) }} />
}

function MediaAssetCard({ asset, getBlob, onAdd, draggable = true }: { asset: EditorAsset; getBlob: (asset: EditorAsset) => Promise<Blob>; onAdd: () => void; draggable?: boolean }) {
  return <div className="group flex items-center gap-2 border border-[#29292f] bg-[#151519] p-2" draggable={draggable} onDragStart={(event) => { event.dataTransfer.setData('application/x-apx-editor-asset', asset.id); event.dataTransfer.effectAllowed = 'copy' }}>
    <ProjectThumbnail asset={asset} getBlob={getBlob} />
    <div className="min-w-0 flex-1"><p className="truncate text-[10px] font-medium text-[#e4e4e9]" title={asset.name}>{asset.name}</p><p className="mt-1 text-[9px] text-[#85858f]">{asset.kind.toUpperCase()} · {asset.kind === 'image' ? 'Still image' : asset.durationSeconds === null ? 'Duration pending' : formatTime(asset.durationSeconds)}{asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}</p></div>
    <button type="button" className="apx-editor-small-button opacity-80 group-hover:opacity-100" aria-label={`Add ${asset.name} to the timeline`} onClick={onAdd}><Plus size={13} /></button>
  </div>
}

export function StudioVideoEditor({ initialProject, recordings, isElectron, onBack, getRecordingBlob }: Props) {
  const [projects, setProjects] = useState<EditorProjectSummary[]>([])
  const [project, setProject] = useState<EditorProject | null>(initialProject)
  const projectRef = useRef<EditorProject | null>(initialProject)
  const [loading, setLoading] = useState(true)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved')
  const [error, setError] = useState<string | null>(null)
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>(() => initialProject?.tracks.flatMap((track) => track.clips).slice(0, 1).map((clip) => clip.id) ?? [])
  const [playhead, setPlayhead] = useState(0)
  const playheadRef = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [exportProgress, setExportProgress] = useState<number | null>(null)
  const [exportStage, setExportStage] = useState('')
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  const [exportFilename, setExportFilename] = useState('')
  const exportCancelRef = useRef<(() => void) | null>(null)
  const [zoom, setZoom] = useState(28)
  const [search, setSearch] = useState('')
  const [assetKind, setAssetKind] = useState<'all' | EditorAsset['kind']>('all')
  const [assetSort, setAssetSort] = useState<'recent' | 'name' | 'type'>('recent')
  const [includeRipple, setIncludeRipple] = useState(false)
  const [showHighlights, setShowHighlights] = useState(true)
  const [leftWidth, setLeftWidth] = useState(() => readPanel('left', 218))
  const [rightWidth, setRightWidth] = useState(() => readPanel('right', 240))
  const [leftCollapsed, setLeftCollapsed] = useState(false)
  const [rightCollapsed, setRightCollapsed] = useState(false)
  const [mobilePanel, setMobilePanel] = useState<'media' | 'properties' | null>(null)
  const [timelineHeight, setTimelineHeight] = useState(() => readPanel('timeline', 270))
  const [selectedHighlights, setSelectedHighlights] = useState<string[]>([])
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [previewQuality, setPreviewQuality] = useState<'fit' | 'half' | 'full'>('fit')
  const [renderingExport, setRenderingExport] = useState(false)
  const [previewBounds, setPreviewBounds] = useState({ width: 1280, height: 720 })
  const [seekSequence, setSeekSequence] = useState(0)
  const [previewVolume, setPreviewVolume] = useState(1)
  const [past, setPast] = useState<EditorProject[]>([])
  const [future, setFuture] = useState<EditorProject[]>([])
  const [dragPreview, setDragPreview] = useState<{ ids: string[]; deltaSeconds: number; clipId: string; mode: 'move' | 'trim-start' | 'trim-end'; startSeconds: number; endSeconds: number } | null>(null)
  const [timelineViewport, setTimelineViewport] = useState({ leftSeconds: 0, widthSeconds: 40 })
  const dragRef = useRef<{ pointerId: number; startX: number; clip: EditorClip; mode: 'move' | 'trim-start' | 'trim-end'; ids: string[] } | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const previewStageRef = useRef<HTMLDivElement>(null)
  const exportDialogRef = useRef<HTMLElement | null>(null)
  const laneScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    void listEditorProjects().then((items) => { if (live) setProjects(items) }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Projects could not be loaded.') }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    const stage = previewStageRef.current
    if (!stage || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const width = Math.max(1, Math.round(entry.contentRect.width))
      const height = Math.max(1, Math.round(entry.contentRect.height))
      setPreviewBounds((current) => current.width === width && current.height === height ? current : { width, height })
    })
    observer.observe(stage)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!project) return
    const handle = window.setTimeout(() => {
      void saveEditorProject(project).then(() => {
        if (projectRef.current?.id === project.id && projectRef.current.modifiedAt === project.modifiedAt) setSaveState('saved')
        void refreshProjects()
      }).catch((cause) => {
        setSaveState('failed')
        setError(cause instanceof Error ? cause.message : 'The project could not be saved locally.')
      })
    }, 250)
    return () => window.clearTimeout(handle)
  }, [project])

  useEffect(() => () => {
    const latest = projectRef.current
    if (latest) void saveEditorProject(latest)
  }, [])

  useEffect(() => { localStorage.setItem('apx-studio-editor-layout-v1', JSON.stringify({ left: leftWidth, right: rightWidth, timeline: timelineHeight })) }, [leftWidth, rightWidth, timelineHeight])

  useEffect(() => {
    const scroller = laneScrollRef.current
    if (!scroller) return
    const updateViewport = () => {
      const leftSeconds = Math.max(0, (scroller.scrollLeft - 126) / zoom)
      const widthSeconds = Math.max(1, (scroller.clientWidth - 126) / zoom)
      setTimelineViewport((previous) => Math.abs(previous.leftSeconds - leftSeconds) < .05 && Math.abs(previous.widthSeconds - widthSeconds) < .05 ? previous : { leftSeconds, widthSeconds })
    }
    updateViewport()
    scroller.addEventListener('scroll', updateViewport, { passive: true })
    const observer = new ResizeObserver(updateViewport)
    observer.observe(scroller)
    return () => { scroller.removeEventListener('scroll', updateViewport); observer.disconnect() }
  }, [zoom, project?.id])

  const videoTrack = project?.tracks.find((track) => track.kind === 'video')
  const musicTrack = project?.tracks.find((track) => track.kind === 'music')
  const textTrack = project?.tracks.find((track) => track.kind === 'text')
  const duration = project ? projectDuration(project) : 0
  const safeDuration = Math.max(30, duration + 5)
  const activeVideoClip = useMemo(() => {
    if (!project || !videoTrack?.visible) return null
    return videoTrack.clips.filter((clip) => clip.positionSeconds <= playhead && playhead < clip.positionSeconds + clipDuration(project, clip)).sort((a, b) => a.positionSeconds - b.positionSeconds).at(-1) ?? null
  }, [project, videoTrack, playhead])
  const activeAudioClip = useMemo(() => {
    if (!project || musicTrack?.muted || musicTrack?.visible === false) return null
    return musicTrack?.clips.filter((clip) => !clip.muted && clip.positionSeconds <= playhead && playhead < clip.positionSeconds + clipDuration(project, clip)).sort((a, b) => a.positionSeconds - b.positionSeconds).at(-1) ?? null
  }, [project, musicTrack, playhead])
  const activeText = useMemo(() => {
    if (!project || !textTrack?.visible || textTrack.muted) return []
    return textTrack.clips.filter((clip) => clip.kind === 'text' && clip.textStyle && !clip.muted && clip.positionSeconds <= playhead && playhead < clip.positionSeconds + clipDuration(project, clip)).map((clip) => {
      const elapsed = playhead - clip.positionSeconds
      const remaining = clipDuration(project, clip) - elapsed
      const fadeIn = clip.textFadeInSeconds ?? 0
      const fadeOut = clip.textFadeOutSeconds ?? 0
      const fadeOpacity = Math.min(fadeIn > 0 ? elapsed / fadeIn : 1, fadeOut > 0 ? remaining / fadeOut : 1)
      return { ...clip, textStyle: { ...clip.textStyle!, opacity: clip.textStyle!.opacity * clamp(fadeOpacity, 0, 1) } }
    })
  }, [project, textTrack, playhead])
  const selectedClip = project?.tracks.flatMap((track) => track.clips).find((clip) => selectedClipIds.includes(clip.id)) ?? null
  const visibleAssets = useMemo(() => (project?.assets ?? []).filter((asset) => (assetKind === 'all' || asset.kind === assetKind) && asset.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort((a, b) => assetSort === 'name' ? a.name.localeCompare(b.name) : assetSort === 'type' ? a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) : b.modifiedAt.localeCompare(a.modifiedAt)), [assetKind, assetSort, project?.assets, search])
  const getAssetBlob = useCallback((asset: EditorAsset) => asset.source === 'studio-recording' && asset.recordingId ? getRecordingBlob(asset.recordingId) : readEditorAssetBlob(asset.id), [getRecordingBlob])
  const previewAssetId = activeVideoClip?.assetId ?? project?.tracks.find((track) => track.kind === 'video')?.clips.find((clip) => project.assets.find((item) => item.id === clip.assetId)?.durationSeconds === null)?.assetId

  useEffect(() => { playheadRef.current = playhead }, [playhead])

  useEffect(() => {
    let live = true
    let objectUrl: string | null = null
    const sourceProject = projectRef.current
    const asset = sourceProject?.assets.find((item) => item.id === previewAssetId)
    if (!asset) { setPreviewUrl(null); return }
    void getAssetBlob(asset).then(async (blob) => {
      const metadata = asset.width !== null && asset.height !== null && (asset.kind === 'image' || asset.durationSeconds !== null)
        ? { durationSeconds: asset.durationSeconds, width: asset.width, height: asset.height }
        : await measureEditorMedia(blob, asset.kind)
      if (!live) return
      objectUrl = URL.createObjectURL(blob)
      setPreviewUrl(objectUrl)
      if (sourceProject && projectRef.current?.id === sourceProject.id) {
        const latest = projectRef.current
        if (latest && (latest.assets.find((item) => item.id === asset.id)?.durationSeconds !== metadata.durationSeconds || latest.assets.find((item) => item.id === asset.id)?.width !== metadata.width || latest.assets.find((item) => item.id === asset.id)?.height !== metadata.height)) {
          const next = { ...latest, assets: latest.assets.map((item) => item.id === asset.id ? { ...item, ...metadata } : item), tracks: latest.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => clip.assetId === asset.id && clip.sourceEndSeconds === null && metadata.durationSeconds ? { ...clip, sourceEndSeconds: metadata.durationSeconds } : clip) })), modifiedAt: new Date().toISOString() }
          projectRef.current = next
          setProject(next)
        }
      }
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'This media could not be opened.') })
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [getAssetBlob, previewAssetId, project?.id])

  useEffect(() => {
    if (activeVideoClip?.kind !== 'video' || !previewUrl) { videoRef.current?.pause(); return }
    const video = videoRef.current
    if (!video) return
    const target = activeVideoClip.sourceStartSeconds + Math.max(0, playhead - activeVideoClip.positionSeconds)
    if (seekSequence || Math.abs(video.currentTime - target) > 1.25) {
      try { video.currentTime = Math.min(target, Math.max(0, video.duration - .01)) } catch { /* Metadata may still be loading. */ }
    }
    if (playing) void video.play().catch(() => setPlaying(false))
    else video.pause()
    video.volume = clipGainAt(activeVideoClip, project!, playhead, previewVolume)
    video.muted = activeVideoClip.muted || Boolean(videoTrack?.muted)
  }, [activeVideoClip, playhead, previewUrl, playing, project, seekSequence, previewVolume, videoTrack?.muted])

  const activeAudioAssetId = activeAudioClip?.assetId

  useEffect(() => {
    let live = true
    let objectUrl: string | null = null
    const asset = projectRef.current?.assets.find((item) => item.id === activeAudioAssetId)
    const audio = audioRef.current
    if (!asset || !audio) { audio?.pause(); return }
    void getAssetBlob(asset).then((blob) => {
      if (!live || !audioRef.current) return
      objectUrl = URL.createObjectURL(blob)
      audioRef.current.src = objectUrl
      audioRef.current.load()
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'The music track could not be opened.') })
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [activeAudioAssetId, getAssetBlob])

  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !activeAudioClip || !project) { audio?.pause(); return }
    const target = activeAudioClip.sourceStartSeconds + Math.max(0, playhead - activeAudioClip.positionSeconds)
    if (Math.abs(audio.currentTime - target) > 1.5) { try { audio.currentTime = target } catch { /* Metadata can still be loading. */ } }
    audio.volume = clipGainAt(activeAudioClip, project, playhead, previewVolume)
    if (playing) void audio.play().catch(() => undefined)
    else audio.pause()
  }, [activeAudioClip, playhead, playing, previewVolume, project])

  const seek = useCallback((seconds: number) => {
    setPlayhead(Math.min(duration, Math.max(0, seconds)))
    setSeekSequence((value) => value + 1)
  }, [duration])

  useEffect(() => {
    if (!playing || activeVideoClip?.kind === 'video') return
    const timer = window.setInterval(() => {
      setPlayhead((current) => {
        const next = current + .1
        if (next >= duration) { setPlaying(false); return duration }
        return next
      })
    }, 100)
    return () => window.clearInterval(timer)
  }, [activeVideoClip?.id, activeVideoClip?.kind, playing, duration])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!canvas || !context || !project) return
    const width = project.output.width
    const height = project.output.height
    const safeScale = Math.min(1, 4096 / Math.max(width, height), Math.sqrt((3840 * 2160) / (width * height)))
    const scale = renderingExport ? 1 : previewQuality === 'fit' ? Math.min(safeScale, previewBounds.width / width, previewBounds.height / height) : previewQuality === 'half' ? safeScale * .5 : safeScale
    const canvasWidth = Math.max(1, Math.round(width * scale))
    const canvasHeight = Math.max(1, Math.round(height * scale))
    if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) { canvas.width = canvasWidth; canvas.height = canvasHeight }
    context.setTransform(canvasWidth / width, 0, 0, canvasHeight / height, 0, 0)
    let frame = 0
    let cancelled = false
    const paint = () => {
      if (cancelled) return
      context.fillStyle = '#050506'
      context.fillRect(0, 0, width, height)
      const media = activeVideoClip?.kind === 'image' ? imageRef.current : videoRef.current
      if (media && activeVideoClip && ('videoWidth' in media ? media.videoWidth > 0 : media.naturalWidth > 0)) {
        const sourceWidth = 'videoWidth' in media ? media.videoWidth : media.naturalWidth
        const sourceHeight = 'videoHeight' in media ? media.videoHeight : media.naturalHeight
        const layout = fitMediaInFrame(width, height, sourceWidth, sourceHeight, activeVideoClip)
        if (layout) {
          context.save()
          context.translate(layout.centerX, layout.centerY)
          context.rotate(layout.rotationRadians)
          context.globalAlpha = layout.opacity
          context.drawImage(media, -layout.width / 2, -layout.height / 2, layout.width, layout.height)
          context.restore()
        }
      }
      for (const clip of activeText) {
        const style = clip.textStyle
        if (!style) continue
        context.globalAlpha = style.opacity
        context.fillStyle = style.color
        context.font = `600 ${style.fontSize}px ${style.fontFamily}`
        context.textAlign = style.align
        context.textBaseline = 'middle'
        context.shadowColor = 'rgba(0,0,0,.75)'
        context.shadowBlur = Math.max(0, style.fontSize / 12)
        context.fillText(style.text, width * style.x / 100, height * style.y / 100, width * .9)
        context.globalAlpha = 1
        context.shadowBlur = 0
      }
      if (activeVideoClip?.transitionOut) {
        const transition = activeVideoClip.transitionOut
        const elapsed = playhead - activeVideoClip.positionSeconds
        const clipLength = clipDuration(project, activeVideoClip)
        const opacity = transition.type === 'fade-from-black'
          ? clamp(1 - elapsed / transition.durationSeconds, 0, 1)
          : transition.type === 'fade-to-black'
            ? clamp((elapsed - (clipLength - transition.durationSeconds)) / transition.durationSeconds, 0, 1)
            : 0
        if (opacity > 0) { context.globalAlpha = opacity; context.fillStyle = '#000000'; context.fillRect(0, 0, width, height); context.globalAlpha = 1 }
      }
      if (playing) frame = requestAnimationFrame(paint)
    }
    paint()
    return () => { cancelled = true; if (frame) cancelAnimationFrame(frame) }
  }, [project, project?.output.width, project?.output.height, activeVideoClip, activeText, previewUrl, playhead, playing, previewQuality, previewBounds.width, previewBounds.height, renderingExport])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === 's') { event.preventDefault(); saveCurrentProject(); return }
      if (meta && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (event.code === 'Space') { event.preventDefault(); setPlaying((value) => !value); return }
      if (event.key.toLowerCase() === 's' && selectedClipIds[0]) { event.preventDefault(); splitSelected(); return }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedClipIds.length) { event.preventDefault(); deleteSelected(); return }
      if (event.key === 'Home') { event.preventDefault(); seek(0); return }
      if (event.key === 'End') { event.preventDefault(); seek(duration); return }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); seek(playhead + (event.key === 'ArrowLeft' ? -1 : 1) / (project?.output.frameRate ?? 60)); return }
      if (event.key === '+' || event.key === '=') setZoom((value) => Math.min(120, value * 1.2))
      if (event.key === '-') setZoom((value) => Math.max(4, value / 1.2))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const seekRef = useRef<(seconds: number) => void>(() => undefined)
  useEffect(() => { seekRef.current = seek }, [seek])

  useEffect(() => {
    const handleSeek = (event: Event) => {
      const seconds = (event as CustomEvent<number>).detail
      if (Number.isFinite(seconds)) seekRef.current(seconds)
    }
    window.addEventListener('apx-editor-seek', handleSeek)
    return () => window.removeEventListener('apx-editor-seek', handleSeek)
  }, [])

  useEffect(() => {
    const handle = (event: BeforeUnloadEvent) => { if (saveState === 'saving' || exportProgress !== null) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', handle)
    return () => window.removeEventListener('beforeunload', handle)
  }, [saveState, exportProgress])

  useEffect(() => {
    if (!exportDialogOpen) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = exportDialogRef.current
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])
    focusable()[0]?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setExportDialogOpen(false); return }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) { event.preventDefault(); return }
      const first = items[0]
      const last = items.at(-1)!
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown); previousFocus?.focus() }
  }, [exportDialogOpen])

  async function refreshProjects() {
    try { setProjects(await listEditorProjects()) } catch (cause) { setError(cause instanceof Error ? cause.message : 'The project list could not be refreshed.') }
  }

  function saveCurrentProject() {
    const snapshot = projectRef.current
    if (!snapshot) return
    setSaveState('saving')
    void saveEditorProject(snapshot).then(() => {
      if (projectRef.current?.id === snapshot.id && projectRef.current.modifiedAt === snapshot.modifiedAt) setSaveState('saved')
      void refreshProjects()
    }).catch((cause) => {
      setSaveState('failed')
      setError(cause instanceof Error ? cause.message : 'The project could not be saved locally.')
    })
  }

  function setCurrent(next: EditorProject | null, trackHistory = false) {
    const current = projectRef.current
    if (trackHistory && current && next && current.id === next.id && next !== current) {
      setPast((previous) => [...previous.slice(-49), current])
      setFuture([])
    }
    projectRef.current = next
    setProject(next)
    if (next) {
      setSaveState('saving')
    }
  }

  function editProject(transform: (current: EditorProject) => EditorProject) {
    const current = projectRef.current
    if (!current) return
    const next = transform(current)
    if (next === current) return
    setCurrent(next, true)
  }

  function undo() {
    const current = projectRef.current
    if (!current || !past.length) return
    const previous = past[past.length - 1]
    setPast((items) => items.slice(0, -1))
    setFuture((items) => [current, ...items].slice(0, 50))
    setCurrent({ ...previous, modifiedAt: new Date().toISOString() })
  }

  function redo() {
    const current = projectRef.current
    if (!current || !future.length) return
    const next = future[0]
    setFuture((items) => items.slice(1))
    setPast((items) => [...items.slice(-49), current])
    setCurrent({ ...next, modifiedAt: new Date().toISOString() })
  }

  async function openProject(id: string) {
    try {
      const next = await readEditorProject(id)
      if (!next) throw new Error('This project is no longer available.')
      setCurrent(next)
      setPast([]); setFuture([]); setSelectedClipIds([]); setPlayhead(0); setPlaying(false)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The project could not be opened.') }
  }

  async function createProject(name = 'Untitled project') {
    const next = createEditorProject(name)
    try {
      await saveEditorProject(next)
      setProjects(await listEditorProjects())
      setCurrent(next); setPast([]); setFuture([]); setSelectedClipIds([]); setPlayhead(0)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The project could not be created.') }
  }

  async function deleteProjectById(id: string) {
    const target = projects.find((item) => item.id === id)
    if (!window.confirm(`Delete “${target?.name ?? 'this project'}”? Original recordings and imported source files stay untouched.`)) return
    try {
      await deleteEditorProject(id)
      if (projectRef.current?.id === id) { projectRef.current = null; setProject(null); setPlaying(false) }
      setProjects(await listEditorProjects())
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The project could not be deleted.') }
  }

  function splitSelected() {
    const id = selectedClipIds[0]
    if (!id) return
    editProject((current) => splitClip(current, id, playhead))
  }

  function deleteSelected() {
    if (!selectedClipIds.length) return
    editProject((current) => selectedClipIds.reduce((next, id) => removeClip(next, id, includeRipple), current))
    setSelectedClipIds([])
  }

  function duplicateSelected() {
    if (!selectedClipIds.length) return
    let next = projectRef.current
    if (!next) return
    const ids: string[] = []
    for (const id of selectedClipIds) {
      next = duplicateClip(next, id)
      const created = next.tracks.flatMap((track) => track.clips).find((clip) => !projectRef.current?.tracks.some((oldTrack) => oldTrack.clips.some((oldClip) => oldClip.id === clip.id)))
      if (created) ids.push(created.id)
    }
    if (next !== projectRef.current) { setCurrent(next, true); setSelectedClipIds(ids) }
  }

  async function importLocalFiles(files: FileList | File[]) {
    if (!project) return
    for (const file of Array.from(files)) {
      const kind: EditorAsset['kind'] | null = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : file.type.startsWith('image/') ? 'image' : null
      if (!kind) { setError(`${file.name} is not a supported video, audio, or image file.`); continue }
      try {
        const metadata = await measureEditorMedia(file, kind)
        const asset: EditorAsset = { id: createAssetId(), source: 'imported-file', recordingId: null, name: file.name, kind, mimeType: file.type, sizeBytes: file.size, ...metadata, modifiedAt: new Date(file.lastModified || Date.now()).toISOString(), highlights: [] }
        await saveEditorAsset(asset, file)
        editProject((current) => ({ ...current, assets: [...current.assets, asset], modifiedAt: new Date().toISOString() }))
        setSelectedAssetId(asset.id)
      } catch (cause) { setError(cause instanceof Error ? cause.message : `${file.name} could not be imported.`) }
    }
  }

  async function importRecording(recording: StudioRecordingFile) {
    if (!project) return
    try {
      const exists = project.assets.some((asset) => asset.source === 'studio-recording' && asset.recordingId === recording.id)
      if (exists) { setError('That recording is already in this project.'); return }
      const asset = assetFromRecording(recording)
      editProject((current) => ({ ...current, assets: [...current.assets, asset], modifiedAt: new Date().toISOString() }))
      setSelectedAssetId(asset.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This APX recording could not be added to the project.') }
  }

  function addAsset(assetId: string, position?: number) {
    const current = projectRef.current
    if (!current) return
    const next = addAssetClip(current, assetId, position)
    if (next === current) return
    const clip = next.tracks.flatMap((track) => track.clips).find((item) => !current.tracks.some((track) => track.clips.some((old) => old.id === item.id)))
    setCurrent(next, true)
    if (clip) { setSelectedClipIds([clip.id]); seek(clip.positionSeconds) }
  }

  function addHighlights() {
    const current = projectRef.current
    if (!current || !selectedHighlights.length) return
    let next = current
    let nextPosition = projectDuration(current)
    const createdIds: string[] = []
    for (const selection of selectedHighlights) {
      const [assetId, rawTime] = selection.split('|')
      const marker = Number(rawTime)
      const asset = next.assets.find((item) => item.id === assetId)
      if (!asset || !Number.isFinite(marker)) continue
      const start = Math.max(0, marker - 30)
      const end = Math.max(start + .1, Math.min(asset.durationSeconds ?? marker + 10, marker + 10))
      const before = next
      next = addAssetClip(next, assetId, nextPosition)
      const created = next.tracks.flatMap((track) => track.clips).find((clip) => !before.tracks.some((track) => track.clips.some((old) => old.id === clip.id)))
      if (!created) continue
      next = updateClip(next, created.id, { sourceStartSeconds: start, sourceEndSeconds: end })
      createdIds.push(created.id)
      nextPosition += end - start
    }
    if (next !== current) { setCurrent(next, true); setSelectedClipIds(createdIds); setSelectedHighlights([]) }
  }

  function updateSelected(patch: Partial<EditorClip>) {
    if (!selectedClipIds[0]) return
    editProject((current) => updateClip(current, selectedClipIds[0], patch))
  }

  function updateMediaDuration(assetId: string | null, durationSeconds: number, width: number, height: number) {
    if (!assetId || !Number.isFinite(durationSeconds) || durationSeconds <= 0) return
    const current = projectRef.current
    const asset = current?.assets.find((item) => item.id === assetId)
    if (!current || !asset || (asset.durationSeconds === durationSeconds && asset.width === width && asset.height === height)) return
    setCurrent({
      ...current,
      assets: current.assets.map((item) => item.id === assetId ? { ...item, durationSeconds, width: width || null, height: height || null } : item),
      tracks: current.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => clip.assetId === assetId && clip.sourceEndSeconds === null ? { ...clip, sourceEndSeconds: durationSeconds } : clip) })),
      modifiedAt: new Date().toISOString(),
    })
  }

  function handleAssetDrop(event: DragEvent<HTMLDivElement>, track: EditorTrack) {
    event.preventDefault()
    const assetId = event.dataTransfer.getData('application/x-apx-editor-asset')
    if (!assetId || !laneScrollRef.current) return
    const lanes = event.currentTarget.querySelector('.apx-editor-lane-content')
    if (!lanes) return
    const rect = lanes.getBoundingClientRect()
    const at = Math.max(0, (event.clientX - rect.left) / zoom)
    const asset = project?.assets.find((item) => item.id === assetId)
    if (track.kind === 'text' || (asset && asset.kind === 'audio' && track.kind !== 'music') || (asset && asset.kind !== 'audio' && track.kind !== 'video')) return
    addAsset(assetId, at)
  }

  function startClipDrag(event: ReactPointerEvent<HTMLElement>, clip: EditorClip, mode: 'move' | 'trim-start' | 'trim-end') {
    if (event.button !== 0 || !project) return
    event.stopPropagation()
    const ids = selectedClipIds.includes(clip.id) && event.shiftKey ? selectedClipIds : selectedClipIds.includes(clip.id) ? selectedClipIds : [clip.id]
    if (event.shiftKey) setSelectedClipIds((previous) => previous.includes(clip.id) ? previous.filter((id) => id !== clip.id) : [...previous, clip.id])
    else if (!selectedClipIds.includes(clip.id)) setSelectedClipIds([clip.id])
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, clip, mode, ids: event.shiftKey ? ids : selectedClipIds.includes(clip.id) ? selectedClipIds : [clip.id] }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function moveClipDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || !(event.buttons & 1)) return
    const delta = (event.clientX - drag.startX) / zoom
    setDragPreview({ ids: drag.ids, deltaSeconds: delta, clipId: drag.clip.id, mode: drag.mode, startSeconds: drag.clip.sourceStartSeconds, endSeconds: drag.clip.sourceEndSeconds ?? drag.clip.sourceStartSeconds })
  }

  function finishClipDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const delta = (event.clientX - drag.startX) / zoom
    if (Math.abs(delta) < .025) {
      dragRef.current = null
      setDragPreview(null)
      return
    }
    if (drag.mode === 'move') editProject((current) => moveClips(current, drag.ids, delta, true, timelineSnapPoints(current, playhead)))
    else {
      const asset = projectRef.current?.assets.find((item) => item.id === drag.clip.assetId)
      const maximum = asset?.durationSeconds ?? Infinity
      if (drag.mode === 'trim-start') {
        const nextStart = Math.max(0, Math.min(drag.clip.sourceStartSeconds + delta, (drag.clip.sourceEndSeconds ?? maximum) - .1))
        editProject((current) => updateClip(current, drag.clip.id, { sourceStartSeconds: nextStart, positionSeconds: Math.max(0, drag.clip.positionSeconds + nextStart - drag.clip.sourceStartSeconds) }))
      } else {
        const nextEnd = Math.max(drag.clip.sourceStartSeconds + .1, Math.min((drag.clip.sourceEndSeconds ?? maximum) + delta, maximum))
        editProject((current) => updateClip(current, drag.clip.id, { sourceEndSeconds: nextEnd }))
      }
    }
    dragRef.current = null
    setDragPreview(null)
  }

  function togglePlay() {
    if (playhead >= duration && duration > 0) seek(0)
    setPlaying((value) => !value)
  }

  async function exportProject() {
    if (!project || !duration) { setError('Add media to the timeline before exporting.'); return }
    const resolutionWarning = exportResolutionWarning(project.output.width, project.output.height)
    if (resolutionWarning) { setError(resolutionWarning); return }
    if (typeof MediaRecorder === 'undefined' || !canvasRef.current || typeof canvasRef.current.captureStream !== 'function') { setError('This browser does not support Studio project export.'); return }
    if (project.tracks.some((track) => track.clips.some((clip) => clip.transitionOut && !['fade-to-black', 'fade-from-black'].includes(clip.transitionOut.type)))) { setError('This browser export supports fade transitions. Remove any crossfade or dissolve before exporting.'); return }
    setError(null)
    setExportStage('Preparing project')
    setExportProgress(0)
    let fileHandle: SaveHandle | null = null
    let writer: Awaited<ReturnType<SaveHandle['createWritable']>> | null = null
    let audioContext: AudioContext | null = null
    let recorder: MediaRecorder | null = null
    let cancelled = false
    let writeChain = Promise.resolve()
    const chunks: Blob[] = []
    const startedAt = Date.now()
    let finish!: () => void
    let fail!: (error: Error) => void
    const stopped = new Promise<void>((resolve, reject) => { finish = resolve; fail = reject })
    try {
      const outputFilename = safeExportName(exportFilename || project.name)
      const picker = window as SavePickerWindow
      if (picker.showSaveFilePicker) {
        fileHandle = await picker.showSaveFilePicker({ suggestedName: outputFilename, types: [{ description: 'Web video', accept: { 'video/webm': ['.webm'] } }] })
        writer = await fileHandle.createWritable()
      }
      const video = videoRef.current
      const audio = audioRef.current
      const canvas = canvasRef.current
      if (!canvas) throw new Error('The preview renderer is not ready.')
      setRenderingExport(true)
      canvas.width = project.output.width
      canvas.height = project.output.height
      seek(0)
      setPlaying(true)
      const videoStream = video && activeVideoClip ? (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.() : null
      const audioStream = audio && activeAudioClip ? (audio as HTMLAudioElement & { captureStream?: () => MediaStream }).captureStream?.() : null
      const mediaStreams = [videoStream, audioStream].filter((stream): stream is MediaStream => Boolean(stream))
      const audioTracks = mediaStreams.flatMap((stream) => stream.getAudioTracks())
      audioContext = new AudioContext()
      await audioContext.resume()
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const audioDestination = audioContext.createMediaStreamDestination()
      for (const stream of mediaStreams) {
        const tracks = stream.getAudioTracks()
        if (!tracks.length) continue
        const source = audioContext.createMediaStreamSource(new MediaStream(tracks))
        source.connect(audioDestination)
      }
      void audioTracks
      const videoTrackStream = canvas.captureStream(project.output.frameRate)
      const exportStream = new MediaStream([...videoTrackStream.getVideoTracks(), ...audioDestination.stream.getAudioTracks()])
      const supportedTypes = supportedExportMimeTypes()
      const preferredCodec = project.output.codec ?? 'auto'
      const chosenType = preferredCodec === 'auto' ? supportedTypes[0] : supportedTypes.find((option) => option.codec === preferredCodec)
      const mimeType = chosenType?.mimeType ?? ['video/webm', 'video/webm;codecs=opus'].find((candidate) => MediaRecorder.isTypeSupported(candidate))
      const recorderOptions: MediaRecorderOptions = { videoBitsPerSecond: exportVideoBitrate(project), audioBitsPerSecond: 128_000 }
      recorder = mimeType ? new MediaRecorder(exportStream, { ...recorderOptions, mimeType }) : new MediaRecorder(exportStream, recorderOptions)
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return
        if (writer) writeChain = writeChain.then(() => writer!.write(event.data))
        else chunks.push(event.data)
      }
      recorder.onerror = () => fail(new Error('The browser encoder stopped unexpectedly.'))
      recorder.onstop = () => finish()
      recorder.start(1000)
      setExportStage('Rendering timeline')
      setExportProgress(0)
      const progressTimer = window.setInterval(() => {
        const progress = duration ? Math.min(100, Math.round((playheadRef.current / duration) * 100)) : 0
        setExportProgress(progress)
        const elapsed = (Date.now() - startedAt) / 1000
        const remaining = progress > 0 ? Math.max(0, Math.round(elapsed * (100 - progress) / progress)) : null
        setExportStage(remaining === null ? 'Rendering timeline' : `Rendering timeline · about ${formatTime(remaining)} left`)
        if (playheadRef.current >= duration) { window.clearInterval(progressTimer); setPlaying(false); if (recorder?.state !== 'inactive') recorder?.stop() }
      }, 200)
      exportCancelRef.current = () => { cancelled = true; window.clearInterval(progressTimer); setPlaying(false); if (recorder?.state !== 'inactive') recorder?.stop() }
      await stopped
      window.clearInterval(progressTimer)
      await writeChain
      if (cancelled) {
        if (writer) await writer.abort()
        setExportStage('Export cancelled')
        setExportProgress(null)
        return
      }
      let result: Blob | File | null = null
      if (writer && fileHandle) {
        await writer.close()
        result = await fileHandle.getFile?.() ?? null
      } else result = new Blob(chunks, { type: recorder.mimeType || 'video/webm' })
      if (!result || result.size <= 0 || !result.type.includes('video/')) throw new Error('The encoder returned an invalid or empty video file.')
      setExportStage('Checking exported video')
      await validateVideoFile(result)
      if (!fileHandle) {
        const url = URL.createObjectURL(result)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = outputFilename
        anchor.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      }
      setExportStage('Export complete')
      setExportProgress(100)
    } catch (cause) {
      if (writer) await writer.abort().catch(() => undefined)
      const cancelledByPicker = cause instanceof DOMException && cause.name === 'AbortError'
      if (!cancelledByPicker) setError(cause instanceof Error ? cause.message : 'The project export failed.')
      setExportStage(cancelledByPicker ? 'Export cancelled' : 'Export failed')
      setExportProgress(null)
    } finally {
      exportCancelRef.current = null
      setRenderingExport(false)
      recorder?.stream.getTracks().forEach((track) => track.stop())
      if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => undefined)
      setExportProgress(null)
    }
  }

  if (loading) return <div className="grid h-full place-items-center bg-[#0b0b0d] text-xs text-[#9a9aa4]" role="status">Loading Studio projects…</div>

  if (!project) return <ProjectBrowser projects={projects} initialProject={initialProject} error={error} onClearError={() => setError(null)} onOpen={openProject} onNew={() => void createProject()} onDuplicate={async (id) => { const source = await readEditorProject(id); if (!source) return; const next = duplicateProject(source); await saveEditorProject(next); await refreshProjects() }} onDelete={(id) => void deleteProjectById(id)} onBack={onBack} />

  const longest = Math.max(30, safeDuration)
  const timelineWidth = Math.max(900, Math.ceil(longest * zoom))
  const assetForClip = (clip: EditorClip) => project.assets.find((asset) => asset.id === clip.assetId)
  const selectedProjectAsset = project.assets.find((asset) => asset.id === selectedAssetId)
  const rightSelectedAsset = selectedClip ? assetForClip(selectedClip) ?? null : null
  const hasLongWarning = duration > 600 && !('showSaveFilePicker' in window)
  const supportedCodecs = supportedExportMimeTypes()
  const outputSizeChoices = project.output.aspectRatio === '9:16' ? [[1080, 1920], [720, 1280], [2160, 3840]] : project.output.aspectRatio === '1:1' ? [[1080, 1080], [720, 720], [2160, 2160]] : [[1920, 1080], [2560, 1440], [3840, 2160]]
  const estimatedExportSizeMb = ((exportVideoBitrate(project) + 128_000) * duration) / 8 / 1_000_000
  const exportResolutionIssue = exportResolutionWarning(project.output.width, project.output.height)
  const rulerStep = Math.max(1, Math.ceil(80 / zoom))
  const rulerStart = Math.max(0, Math.floor(timelineViewport.leftSeconds / rulerStep) * rulerStep - rulerStep)
  const rulerEnd = Math.min(longest, timelineViewport.leftSeconds + timelineViewport.widthSeconds + rulerStep)
  const rulerTickCount = Math.max(1, Math.ceil((rulerEnd - rulerStart) / rulerStep) + 1)

  return <div className="apx-studio-editor flex h-full min-h-0 flex-col overflow-hidden bg-[#0b0b0d] text-[#ededf0]" style={{ '--editor-left-width': leftCollapsed ? '36px' : `${leftWidth}px`, '--editor-right-width': rightCollapsed ? '36px' : `${rightWidth}px`, '--editor-timeline-height': `${timelineHeight}px` } as React.CSSProperties}>
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-[#2b2b31] bg-[#111114] px-2.5">
      <button type="button" className="apx-studio-tool-button" onClick={() => { const current = projectRef.current; if (!current) return; void saveEditorProject(current).then(refreshProjects).then(() => { projectRef.current = null; setProject(null); setPlaying(false); setExportProgress(null) }).catch((cause) => setError(cause instanceof Error ? cause.message : 'The project could not be saved before leaving.')) }} aria-label="Return to project list"><ChevronLeft size={14} />Projects</button>
      <button type="button" className="apx-editor-mobile-panel-button" aria-pressed={mobilePanel === 'media'} onClick={() => setMobilePanel((value) => value === 'media' ? null : 'media')}>Media</button>
      <button type="button" className="apx-editor-mobile-panel-button" aria-pressed={mobilePanel === 'properties'} onClick={() => setMobilePanel((value) => value === 'properties' ? null : 'properties')}>Properties</button>
      <div className="mx-1 h-5 w-px bg-[#2b2b31]" />
      <input aria-label="Project name" value={project.name} maxLength={80} onChange={(event) => editProject((current) => withProjectName(current, event.target.value))} className="apx-editor-name min-w-0 max-w-64 flex-1" />
      <span className={`hidden items-center gap-1 text-[10px] sm:flex ${saveState === 'failed' ? 'text-amber-300' : 'text-[#85858f]'}`} role="status">{saveState === 'saving' ? <><span className="apx-editor-saving-dot" />Saving…</> : saveState === 'failed' ? 'Save failed' : 'Saved locally'}</span>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" className="apx-studio-icon-button" disabled={!past.length || exportProgress !== null} onClick={undo} aria-label="Undo" title="Undo · Ctrl/Cmd+Z"><Undo2 size={14} /></button>
        <button type="button" className="apx-studio-icon-button" disabled={!future.length || exportProgress !== null} onClick={redo} aria-label="Redo" title="Redo · Ctrl/Cmd+Shift+Z"><Redo2 size={14} /></button>
        <button type="button" className="apx-studio-primary-button apx-editor-export" disabled={!duration || exportProgress !== null} onClick={() => { setExportFilename(safeExportName(project.name)); setExportDialogOpen(true) }}><Film size={13} />{exportProgress === null ? 'Export' : `${Math.round(exportProgress)}%`}</button>
      </div>
    </header>

    <div className="apx-editor-main min-h-0 flex-1" style={{ gridTemplateColumns: 'var(--editor-left-width) 5px minmax(0,1fr) 5px var(--editor-right-width)' }}>
      <aside className={`apx-editor-panel apx-editor-media ${leftCollapsed ? 'is-collapsed' : ''} ${mobilePanel === 'media' ? 'is-mobile-open' : ''}`} aria-label="Media and highlights">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#29292f] px-2.5"><h2 className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#b7b7c0]">Media</h2><div className="flex gap-1"><button type="button" className="apx-studio-icon-button h-6 w-6" aria-label="Collapse media panel" onClick={() => setLeftCollapsed((value) => !value)}><ChevronLeft size={12} /></button><label className="apx-studio-icon-button h-6 w-6 cursor-pointer" title="Import local media"><Plus size={12} /><input className="sr-only" type="file" multiple accept="video/*,audio/*,image/*" onChange={(event) => { if (event.target.files) void importLocalFiles(event.target.files); event.currentTarget.value = '' }} /></label></div></div>
        {!leftCollapsed ? <div className="flex min-h-0 flex-1 flex-col">
          <label className="relative m-2"><Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-[#787882]" /><input className="apx-editor-input w-full pl-7" placeholder="Search project media" aria-label="Search project media" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <div className="flex gap-1 px-2 pb-2">{(['all', 'video', 'audio', 'image'] as const).map((kind) => <button type="button" key={kind} aria-pressed={assetKind === kind} className={`apx-editor-filter ${assetKind === kind ? 'is-active' : ''}`} onClick={() => setAssetKind(kind)}>{kind === 'all' ? 'All' : kind}</button>)}</div>
          <label className="sr-only" htmlFor="apx-studio-media-sort">Sort project media</label><select id="apx-studio-media-sort" className="apx-editor-select mx-2 mb-2 w-[calc(100%-1rem)]" value={assetSort} onChange={(event) => setAssetSort(event.target.value as typeof assetSort)}><option value="recent">Recently added</option><option value="name">Name · A to Z</option><option value="type">Media type</option></select>
          {isElectron ? <p className="mx-2 mb-2 rounded border border-[#3a2c19] bg-[#1d1710] p-2 text-[9px] leading-4 text-[#d7bd91]">Import media files to edit. APX Desktop recordings are not yet exposed to this editor.</p> : null}
          <div className="min-h-0 flex-1 space-y-1.5 overflow-auto px-2 pb-3" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (event.dataTransfer.files.length) void importLocalFiles(event.dataTransfer.files) }}>
            {visibleAssets.length ? visibleAssets.map((asset) => <div key={asset.id} onClick={() => setSelectedAssetId(asset.id)} className={selectedAssetId === asset.id ? 'rounded-sm outline outline-1 outline-[#8e263e]' : ''}><MediaAssetCard asset={asset} getBlob={getAssetBlob} onAdd={() => addAsset(asset.id)} /></div>) : <div className="px-2 py-5 text-center"><ImagePlus size={17} className="mx-auto text-[#64646e]" /><p className="mt-2 text-[10px] text-[#888891]">No media in this project.</p><p className="mt-1 text-[9px] text-[#666670]">Import files or add an APX recording.</p></div>}
            {recordings.length ? <details className="mt-3 border-t border-[#29292f] pt-2"><summary className="cursor-pointer text-[9px] font-semibold uppercase tracking-[.12em] text-[#96969f]">APX recordings</summary><div className="mt-2 space-y-1">{recordings.map((recording) => <button type="button" key={recording.id} disabled={isElectron} title={isElectron ? 'APX Desktop recordings are not exposed to the editor yet' : undefined} className="flex w-full items-center gap-2 border border-[#28282e] bg-[#111114] p-2 text-left hover:border-[#693040] disabled:cursor-not-allowed disabled:opacity-45" onClick={() => void importRecording(recording)}><FileVideo2 size={13} className="shrink-0 text-[#a2a2ab]" /><span className="min-w-0 flex-1 truncate text-[9px]">{recording.name}</span><Plus size={12} /></button>)}</div></details> : null}
          {selectedProjectAsset?.highlights.length ? <section className="mt-3 border-t border-[#29292f] pt-2"><div className="flex items-center justify-between gap-1"><button type="button" aria-expanded={showHighlights} className="text-[9px] font-semibold uppercase tracking-[.12em] text-[#c0c0c7]" onClick={() => setShowHighlights((value) => !value)}>Highlights · {selectedProjectAsset.highlights.length}</button>{showHighlights && selectedHighlights.length ? <button type="button" className="text-[9px] text-[#ed1744]" onClick={addHighlights}>Add selected</button> : null}</div>{showHighlights ? <div className="mt-2 space-y-1">{selectedProjectAsset.highlights.map((time, index) => { const key = `${selectedProjectAsset.id}|${time}`; const marker = selectedProjectAsset.eventMarkers?.find((event) => event.recordingTimestampSeconds === time); const label = marker?.eventType === 'manual_highlight' ? 'Manual marker' : marker?.eventType.replaceAll('_', ' ') ?? 'Highlight'; return <label className="flex items-center gap-2 border border-[#29292f] px-2 py-1.5 text-[9px]" key={`${key}-${index}`}><input type="checkbox" checked={selectedHighlights.includes(key)} onChange={(event) => setSelectedHighlights((values) => event.target.checked ? [...values, key] : values.filter((value) => value !== key))} /><button type="button" className="text-[#c1a7ad] hover:text-white" onClick={() => { const match = videoTrack?.clips.find((clip) => clip.assetId === selectedProjectAsset.id && time >= clip.sourceStartSeconds && time <= (clip.sourceEndSeconds ?? Infinity)); if (match) seek(match.positionSeconds + time - match.sourceStartSeconds) }}>{label} · {formatTime(time)}</button><span className="ml-auto text-[#676771]">−30s / +10s</span></label> })}</div> : null}</section> : null}
          </div>
        </div> : null}
      </aside>
      <EditorSplitter label="Resize media panel" onResize={(delta) => setLeftWidth((value) => clamp(value + delta, 170, 360))} />

      <section className="apx-editor-center min-w-0" aria-label="Video preview and timeline">
        <div className="apx-editor-preview-wrap">
          <div ref={previewStageRef} className="apx-editor-preview-stage" style={{ aspectRatio: `${project.output.width}/${project.output.height}` }}>
            {activeVideoClip?.kind === 'image' && previewUrl ? <img ref={imageRef} src={previewUrl} alt="" aria-hidden="true" className="apx-editor-media-source" /> : null}
            <video ref={videoRef} key={`${activeVideoClip?.assetId ?? 'empty'}-video`} src={activeVideoClip?.kind === 'video' ? previewUrl ?? undefined : undefined} playsInline preload="metadata" onLoadedMetadata={(event) => updateMediaDuration(activeVideoClip?.assetId ?? null, event.currentTarget.duration, event.currentTarget.videoWidth, event.currentTarget.videoHeight)} onTimeUpdate={(event) => { if (!playing || activeVideoClip?.kind !== 'video') return; const time = activeVideoClip.positionSeconds + event.currentTarget.currentTime - activeVideoClip.sourceStartSeconds; const end = activeVideoClip.positionSeconds + clipDuration(project, activeVideoClip); setPlayhead(Math.min(end, time)); if (event.currentTarget.currentTime >= (activeVideoClip.sourceEndSeconds ?? event.currentTarget.duration) - .04 && time >= end - .04) { const nextClip = videoTrack?.clips.find((clip) => clip.positionSeconds >= end - .02); if (!nextClip) setPlaying(false); setPlayhead(end) } }} onEnded={() => { if (!activeVideoClip) return; const end = activeVideoClip.positionSeconds + clipDuration(project, activeVideoClip); setPlayhead(end); if (!videoTrack?.clips.some((clip) => clip.positionSeconds >= end - .02)) setPlaying(false) }} className="apx-editor-media-source" aria-hidden="true" />
            <canvas ref={canvasRef} className="apx-editor-preview-canvas" role="img" aria-label="Composited video preview" />
            {!activeVideoClip ? <div className="apx-editor-preview-empty"><Clapperboard size={20} /><span>Select a clip or move the playhead to media.</span></div> : activeVideoClip.kind === 'video' && !previewUrl ? <div className="apx-editor-preview-empty"><Clapperboard size={20} /><span>Loading preview…</span></div> : null}
          </div>
          <audio ref={audioRef} preload="metadata" onTimeUpdate={(event) => { if (!activeVideoClip && playing && activeAudioClip) setPlayhead(activeAudioClip.positionSeconds + event.currentTarget.currentTime - activeAudioClip.sourceStartSeconds) }} />
          <div className="apx-editor-preview-controls">
            <div className="flex items-center gap-1"><button className="apx-studio-icon-button" aria-label="Jump to start" onClick={() => seek(0)}><ChevronLeft size={13} /></button><button className="apx-studio-icon-button" aria-label="Previous frame" onClick={() => seek(playhead - 1 / project.output.frameRate)}><Scissors size={13} className="rotate-180" /></button><button className="apx-studio-icon-button apx-editor-play" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>{playing ? <Pause size={14} /> : <Play size={14} />}</button><button className="apx-studio-icon-button" aria-label="Next frame" onClick={() => seek(playhead + 1 / project.output.frameRate)}><Scissors size={13} /></button><button className="apx-studio-icon-button" aria-label="Jump to end" onClick={() => seek(duration)}><ChevronLeft size={13} className="rotate-180" /></button></div>
            <span className="font-mono text-[10px] tabular-nums text-[#c8c8cf]">{formatTime(playhead)} <span className="text-[#65656e]">/</span> {formatTime(duration)}</span>
            <label className="flex items-center gap-1.5 text-[#85858f]" title="Preview volume"><Volume2 size={13} /><input className="apx-editor-volume" aria-label="Preview volume" type="range" min="0" max="1" step=".05" value={previewVolume} onChange={(event) => setPreviewVolume(Number(event.target.value))} /></label>
            <select className="apx-editor-select" aria-label="Preview quality" value={previewQuality} onChange={(event) => setPreviewQuality(event.target.value as typeof previewQuality)}><option value="fit">Preview · Fit</option><option value="half">Preview · Half</option><option value="full">Preview · Full</option></select>
          </div>
        </div>
        {exportProgress !== null ? <div className="flex shrink-0 items-center gap-2 border-y border-[#35252a] bg-[#181215] px-3 py-2"><div className="h-1.5 flex-1 overflow-hidden rounded bg-white/10"><div className="h-full bg-[#ed1744] transition-[width]" style={{ width: `${exportProgress}%` }} /></div><span className="w-48 truncate text-[9px] text-[#c5b5ba]">{exportStage}</span><button type="button" className="apx-editor-small-button" onClick={() => exportCancelRef.current?.()} aria-label="Cancel export"><Pause size={12} />Cancel</button></div> : exportStage ? <div role={exportStage === 'Export failed' ? 'alert' : 'status'} className="shrink-0 border-y border-[#29292f] px-3 py-1.5 text-[9px] text-[#9b9ba4]">{exportStage}</div> : null}
        {hasLongWarning ? <p className="shrink-0 border-b border-[#554018] bg-[#1b160c] px-3 py-1.5 text-[9px] text-[#d7bd91]">This browser lacks file streaming. Exporting a long project may use substantial memory.</p> : null}
        <section className="apx-editor-timeline" style={{ height: timelineHeight }} aria-label="Multitrack timeline">
          <div className="flex h-9 shrink-0 items-center gap-1 border-b border-[#29292f] px-2">
            <button type="button" className="apx-studio-icon-button" title="Split selected clip at playhead · S" aria-label="Split selected clip at playhead" disabled={!selectedClipIds.length || exportProgress !== null} onClick={splitSelected}><Scissors size={13} /></button>
            <button type="button" className="apx-studio-icon-button" title="Duplicate selected" aria-label="Duplicate selected clips" disabled={!selectedClipIds.length} onClick={duplicateSelected}><Copy size={13} /></button>
            <button type="button" className="apx-studio-icon-button" title={includeRipple ? 'Ripple delete enabled' : 'Remove selected clip'} aria-label="Delete selected clips" disabled={!selectedClipIds.length} onClick={deleteSelected}><Trash2 size={13} /></button>
            <label className="ml-1 flex items-center gap-1 text-[9px] text-[#85858f]"><input type="checkbox" checked={includeRipple} onChange={(event) => setIncludeRipple(event.target.checked)} />Ripple</label>
            <span className="mx-1 h-4 w-px bg-[#2a2a30]" />
            <button type="button" className="apx-studio-icon-button" aria-label="Add title" title="Add title overlay" onClick={() => editProject((current) => addTextClip(current, playhead))}><Type size={13} /></button>
            <button type="button" className="apx-studio-icon-button" aria-label="Add a video clip" title="Add video clip from project media" onClick={() => { const asset = project.assets.find((item) => item.kind === 'video' || item.kind === 'image'); if (asset) addAsset(asset.id) }}><Plus size={13} /></button>
            <span className="ml-auto text-[9px] text-[#707079]">Snap</span><span className="text-[9px] text-emerald-300">On</span>
            <button type="button" className="apx-studio-icon-button ml-2" aria-label="Zoom timeline out" onClick={() => setZoom((value) => Math.max(4, value / 1.25))}>−</button><input aria-label="Timeline zoom" className="apx-editor-zoom" type="range" min="4" max="120" step="1" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /><button type="button" className="apx-studio-icon-button" aria-label="Zoom timeline in" onClick={() => setZoom((value) => Math.min(120, value * 1.25))}>+</button>
            <button type="button" className="apx-studio-icon-button ml-1" aria-label="Resize timeline" title="Drag the timeline edge to resize" onPointerDown={(event) => { event.preventDefault(); const startY = event.clientY; const startHeight = timelineHeight; const move = (moveEvent: PointerEvent) => setTimelineHeight(clamp(startHeight + startY - moveEvent.clientY, 170, 520)); const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true }) }}><Grid2X2 size={12} /></button>
          </div>
          <div className="apx-editor-timeline-scroller" ref={laneScrollRef}>
            <div className="apx-editor-timeline-content" style={{ width: timelineWidth + 126 }}>
              <div className="apx-editor-timeline-ruler-row"><div className="apx-editor-track-label">TIME</div><div className="apx-editor-ruler" onClick={(event) => { const rect = event.currentTarget.getBoundingClientRect(); seek((event.clientX - rect.left) / zoom) }} onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); const rect = event.currentTarget.getBoundingClientRect(); seek((event.clientX - rect.left) / zoom) }} onPointerMove={(event) => { if (event.buttons & 1) { const rect = event.currentTarget.getBoundingClientRect(); seek((event.clientX - rect.left) / zoom) } }}>
                {Array.from({ length: rulerTickCount }, (_, index) => { const time = rulerStart + index * rulerStep; return <div key={time} className="apx-editor-ruler-tick" style={{ left: time * zoom }}><span>{formatTime(time)}</span></div> })}
              </div></div>
              <div className="apx-editor-track-lanes" onPointerMove={(event) => { if (dragRef.current) moveClipDrag(event) }} onPointerUp={(event) => { if (dragRef.current) finishClipDrag(event) }} onPointerCancel={(event) => { if (dragRef.current?.pointerId === event.pointerId) { dragRef.current = null; setDragPreview(null) } }}>
                {project.tracks.map((track) => <TrackLane key={track.id} project={project} track={track} zoom={zoom} durationWidth={timelineWidth} visibleFromSeconds={timelineViewport.leftSeconds - 10} visibleToSeconds={timelineViewport.leftSeconds + timelineViewport.widthSeconds + 10} selectedClipIds={selectedClipIds} dragPreview={dragPreview} getBlob={getAssetBlob} onSelect={(clip, additive) => { setSelectedClipIds((previous) => additive ? previous.includes(clip.id) ? previous.filter((id) => id !== clip.id) : [...previous, clip.id] : [clip.id]); seek(clip.positionSeconds) }} onStartDrag={startClipDrag} onDrop={(event) => handleAssetDrop(event, track)} onToggle={(patch) => editProject((current) => updateTrack(current, track.id, patch))} />)}
                <div className="apx-editor-playhead" style={{ left: 126 + playhead * zoom }} aria-label={`Playhead at ${formatTime(playhead)}`} />
              </div>
            </div>
          </div>
        </section>
      </section>

      <EditorSplitter label="Resize properties panel" onResize={(delta) => setRightWidth((value) => clamp(value - delta, 190, 380))} />
      <aside className={`apx-editor-panel apx-editor-properties ${rightCollapsed ? 'is-collapsed' : ''} ${mobilePanel === 'properties' ? 'is-mobile-open' : ''}`} aria-label="Properties">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#29292f] px-2.5"><h2 className="text-[10px] font-semibold uppercase tracking-[.15em] text-[#b7b7c0]">{selectedClip ? 'Clip properties' : 'Project settings'}</h2><button type="button" className="apx-studio-icon-button h-6 w-6" aria-label="Collapse properties panel" onClick={() => setRightCollapsed((value) => !value)}><ChevronLeft size={12} className="rotate-180" /></button></div>
        {!rightCollapsed ? selectedClip ? <ClipProperties clip={selectedClip} asset={rightSelectedAsset} onChange={updateSelected} /> : <ProjectProperties project={project} onChange={(patch) => editProject((current) => ({ ...current, output: { ...current.output, ...patch }, modifiedAt: new Date().toISOString() }))} /> : null}
      </aside>
    </div>
    {error ? <div className="apx-editor-toast" role="alert"><span>{error}</span><button type="button" onClick={() => setError(null)} aria-label="Dismiss error"><Trash2 size={12} /></button></div> : null}
    {exportDialogOpen && exportProgress === null ? <div className="fixed inset-0 z-[120] grid place-items-center bg-black/75 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setExportDialogOpen(false) }}>
      <section ref={exportDialogRef} role="dialog" aria-modal="true" aria-labelledby="apx-editor-export-title" className="w-full max-w-md border border-[#38383f] bg-[#111114] p-4 shadow-2xl shadow-black/60">
        <header className="mb-4 flex items-start justify-between gap-3"><div><p className="text-[9px] font-semibold uppercase tracking-[.16em] text-[#e32a4c]">APX Studio</p><h2 id="apx-editor-export-title" className="mt-1 text-sm font-semibold">Export video</h2><p className="mt-1 text-[10px] text-[#8f8f99]">Your source files stay unchanged.</p></div><button type="button" className="apx-editor-small-button" aria-label="Close export settings" onClick={() => setExportDialogOpen(false)}>×</button></header>
        <div className="space-y-3">
          <label className="apx-editor-property-label">File name<input className="apx-editor-input mt-1 w-full" value={exportFilename.replace(/\.webm$/i, '')} onChange={(event) => setExportFilename(event.target.value)} autoFocus /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="apx-editor-property-label">Aspect ratio<select className="apx-editor-select mt-1 w-full" value={project.output.aspectRatio} onChange={(event) => { const ratio = event.target.value as EditorProject['output']['aspectRatio']; const dimensions = ratio === '9:16' ? [1080, 1920] : ratio === '1:1' ? [1080, 1080] : ratio === 'custom' ? [project.output.width, project.output.height] : [1920, 1080]; editProject((current) => ({ ...current, output: { ...current.output, aspectRatio: ratio, width: dimensions[0], height: dimensions[1] }, modifiedAt: new Date().toISOString() })) }}><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option><option value="custom">Custom dimensions</option></select></label>
            {project.output.aspectRatio === 'custom' ? <><label className="apx-editor-property-label">Width<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.width} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, width: normalizeOutputDimension(Number(event.target.value)) }, modifiedAt: new Date().toISOString() }))} /></label><label className="apx-editor-property-label">Height<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.height} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, height: normalizeOutputDimension(Number(event.target.value)) }, modifiedAt: new Date().toISOString() }))} /></label></> : <label className="apx-editor-property-label">Resolution<select className="apx-editor-select mt-1 w-full" value={`${project.output.width}x${project.output.height}`} onChange={(event) => { const [width, height] = event.target.value.split('x').map(Number); editProject((current) => ({ ...current, output: { ...current.output, width, height }, modifiedAt: new Date().toISOString() })) }}>{outputSizeChoices.map(([width, height]) => <option key={`${width}x${height}`} value={`${width}x${height}`}>{width} × {height}</option>)}</select></label>}
            <label className="apx-editor-property-label">Frame rate<select className="apx-editor-select mt-1 w-full" value={project.output.frameRate} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, frameRate: Number(event.target.value) as 30 | 60 }, modifiedAt: new Date().toISOString() }))}><option value="30">30 FPS</option><option value="60">60 FPS</option></select></label>
            <label className="apx-editor-property-label">Quality<select className="apx-editor-select mt-1 w-full" value={project.output.quality ?? 'balanced'} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, quality: event.target.value as NonNullable<EditorProject['output']['quality']> }, modifiedAt: new Date().toISOString() }))}><option value="compact">Smaller file</option><option value="balanced">Balanced</option><option value="high">High quality</option></select></label>
            <label className="apx-editor-property-label">Codec<select className="apx-editor-select mt-1 w-full" value={project.output.codec ?? 'auto'} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, codec: event.target.value as NonNullable<EditorProject['output']['codec']> }, modifiedAt: new Date().toISOString() }))}><option value="auto">Auto · WebM</option>{supportedCodecs.map((codec) => <option key={codec.codec} value={codec.codec}>{codec.label} · WebM</option>)}</select></label>
          </div>
          <div className="border border-[#2b2b31] bg-[#0b0b0d] p-3 text-[10px] text-[#aaaab3]"><div className="flex justify-between gap-2"><span>Approx. size</span><span className="text-[#e2e2e7]">~{estimatedExportSizeMb < 1000 ? `${estimatedExportSizeMb.toFixed(0)} MB` : `${(estimatedExportSizeMb / 1000).toFixed(1)} GB`}</span></div><p className="mt-2 text-[9px] leading-4 text-[#73737d]">The estimate uses the selected bitrate; the final size varies with the footage. The browser will ask for a save location when supported, otherwise it downloads automatically.</p>{exportResolutionIssue ? <p className="mt-2 text-[9px] leading-4 text-[#ed9eac]">{exportResolutionIssue}</p> : null}</div>
        </div>
        <footer className="mt-4 flex justify-end gap-2"><button type="button" className="apx-editor-small-button" onClick={() => setExportDialogOpen(false)}>Cancel</button><button type="button" className="apx-studio-primary-button" disabled={Boolean(exportResolutionIssue)} onClick={() => { setExportDialogOpen(false); void exportProject() }}><Film size={12} />Export {project.output.quality === 'high' ? 'high quality' : ''}</button></footer>
      </section>
    </div> : null}
    <button type="button" className="apx-editor-mobile-back" onClick={onBack}><ChevronLeft size={13} />Studio</button>
    <div className="sr-only" aria-live="polite">{saveState === 'saving' ? 'Saving project' : saveState === 'saved' ? 'Project saved locally' : 'Project save failed'}</div>
  </div>
}

function TrackLane({ project, track, zoom, durationWidth, visibleFromSeconds, visibleToSeconds, selectedClipIds, dragPreview, getBlob, onSelect, onStartDrag, onDrop, onToggle }: { project: EditorProject; track: EditorTrack; zoom: number; durationWidth: number; visibleFromSeconds: number; visibleToSeconds: number; selectedClipIds: string[]; dragPreview: { ids: string[]; deltaSeconds: number; clipId: string; mode: 'move' | 'trim-start' | 'trim-end'; startSeconds: number; endSeconds: number } | null; getBlob: (asset: EditorAsset) => Promise<Blob>; onSelect: (clip: EditorClip, additive: boolean) => void; onStartDrag: (event: ReactPointerEvent<HTMLElement>, clip: EditorClip, mode: 'move' | 'trim-start' | 'trim-end') => void; onDrop: (event: DragEvent<HTMLDivElement>) => void; onToggle: (patch: Partial<Pick<EditorTrack, 'visible' | 'muted' | 'locked'>>) => void }) {
  const Icon = track.kind === 'text' ? Type : track.kind === 'music' ? Music2 : FileVideo2
  const gridStepSeconds = 10
  const gridStartSeconds = Math.max(0, Math.floor(visibleFromSeconds / gridStepSeconds) * gridStepSeconds)
  const gridCount = Math.max(1, Math.ceil((visibleToSeconds - gridStartSeconds) / gridStepSeconds) + 1)
  const clipsInViewport = clipsInTimelineWindow(project, track.id, visibleFromSeconds, visibleToSeconds)
  return <div className="apx-editor-track-row" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
    <div className="apx-editor-track-label"><div className="flex min-w-0 items-center gap-1.5"><Icon size={12} className="shrink-0 text-[#a1a1aa]" /><span className="truncate">{track.name}</span></div><div className="flex items-center gap-0.5"><button type="button" className="apx-editor-track-tool" aria-label={`${track.visible ? 'Hide' : 'Show'} ${track.name}`} onClick={() => onToggle({ visible: !track.visible })}><span className={!track.visible ? 'opacity-40' : ''}>◉</span></button><button type="button" className="apx-editor-track-tool" aria-label={`${track.muted ? 'Unmute' : 'Mute'} ${track.name}`} onClick={() => onToggle({ muted: !track.muted })}>{track.muted ? <VolumeX size={10} /> : <Volume2 size={10} />}</button><button type="button" className="apx-editor-track-tool" aria-label={`${track.locked ? 'Unlock' : 'Lock'} ${track.name}`} onClick={() => onToggle({ locked: !track.locked })}>{track.locked ? <Lock size={10} /> : <Unlock size={10} />}</button></div></div>
    <div className={`apx-editor-lane-content ${track.kind === 'text' ? 'is-text-lane' : track.kind === 'music' ? 'is-audio-lane' : 'is-video-lane'}`} style={{ width: durationWidth }} onClick={(event) => { if ((event.target as HTMLElement).closest('.apx-editor-clip')) return; const rect = event.currentTarget.getBoundingClientRect(); window.dispatchEvent(new CustomEvent('apx-editor-seek', { detail: (event.clientX - rect.left) / zoom })) }}>
      {Array.from({ length: gridCount }, (_, index) => { const time = gridStartSeconds + index * gridStepSeconds; return <span className="apx-editor-grid-line" key={time} style={{ left: time * zoom }} /> })}
      {clipsInViewport.map((clip) => {
        const clipLength = clipDuration(project, clip)
        const isDragging = Boolean(dragPreview?.ids.includes(clip.id))
        const asset = project.assets.find((item) => item.id === clip.assetId)
        const selected = selectedClipIds.includes(clip.id)
        const dragThisClip = dragPreview?.clipId === clip.id ? dragPreview : null
        let position = clip.positionSeconds
        let displayedDuration = clipLength
        if (dragThisClip?.mode === 'move' && isDragging) position = Math.max(0, clip.positionSeconds + dragThisClip.deltaSeconds)
        if (dragThisClip?.mode === 'trim-start') {
          const delta = clamp(dragThisClip.deltaSeconds, -clip.sourceStartSeconds, Math.max(0, clipLength - .1))
          position = Math.max(0, clip.positionSeconds + delta)
          displayedDuration = Math.max(.1, clipLength - delta)
        }
        if (dragThisClip?.mode === 'trim-end') {
          const maximum = Math.max(.1, (asset?.durationSeconds ?? (clip.sourceEndSeconds ?? clip.sourceStartSeconds + clipLength)) - (clip.sourceEndSeconds ?? clip.sourceStartSeconds + clipLength))
          displayedDuration = Math.max(.1, clipLength + clamp(dragThisClip.deltaSeconds, .1 - clipLength, maximum))
        }
        const left = position * zoom
        const width = Math.max(36, displayedDuration * zoom)
        return <div key={clip.id} className={`apx-editor-clip ${track.kind === 'text' ? 'is-text' : track.kind === 'music' ? 'is-music' : 'is-video'} ${selected ? 'is-selected' : ''} ${track.locked ? 'is-locked' : ''}`} style={{ left, width }} role="button" tabIndex={0} aria-label={`${asset?.name ?? clip.textStyle?.text ?? 'Timeline clip'}, ${formatTime(clip.positionSeconds)}, duration ${formatTime(clipLength)}`} onPointerDown={(event) => onStartDrag(event, clip, 'move')} onClick={(event) => { event.stopPropagation(); onSelect(clip, event.shiftKey) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelect(clip, event.shiftKey) }}>
          {asset && (asset.kind === 'video' || asset.kind === 'image') ? <TimelineClipPreview asset={asset} clip={clip} duration={clipLength} getBlob={getBlob} /> : null}
          {asset?.kind === 'audio' ? <TimelineAudioWaveform asset={asset} getBlob={getBlob} /> : null}
          {clip.kind !== 'text' ? <span className="apx-editor-clip-content"><span className="truncate">{asset?.name ?? clip.kind}</span><span className="apx-editor-clip-time">{formatTime(clip.sourceStartSeconds)} – {formatTime(clip.sourceEndSeconds ?? asset?.durationSeconds ?? 0)}</span></span> : <span className="apx-editor-clip-content"><Type size={11} />{clip.textStyle?.text ?? 'Text overlay'}</span>}
          {!track.locked && clip.kind !== 'text' ? <><span className="apx-editor-trim-handle is-start" role="presentation" onPointerDown={(event) => onStartDrag(event, clip, 'trim-start')} /><span className="apx-editor-trim-handle is-end" role="presentation" onPointerDown={(event) => onStartDrag(event, clip, 'trim-end')} /></> : null}
          {clip.transitionOut ? <span className="apx-editor-transition" title={`${clip.transitionOut.type} ${clip.transitionOut.durationSeconds}s`} /> : null}
        </div>
      })}
    </div>
  </div>
}

function ClipProperties({ clip, asset, onChange }: { clip: EditorClip; asset: EditorAsset | null; onChange: (patch: Partial<EditorClip>) => void }) {
  if (clip.kind === 'text' && clip.textStyle) return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <label className="apx-editor-property-label">Text<input className="apx-editor-input mt-1 w-full" value={clip.textStyle.text} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, text: event.target.value } })} /></label>
    <label className="apx-editor-property-label">Font<select className="apx-editor-select mt-1 w-full" value={clip.textStyle.fontFamily} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, fontFamily: event.target.value } })}><option>Arial</option><option>Georgia</option><option>Impact</option><option>Verdana</option><option>Trebuchet MS</option></select></label>
    <label className="apx-editor-property-label">Font size · {clip.textStyle.fontSize}px<input className="apx-editor-range" type="range" min="20" max="120" value={clip.textStyle.fontSize} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, fontSize: Number(event.target.value) } })} /></label>
    <label className="apx-editor-property-label">Color<input className="mt-1 h-8 w-full cursor-pointer rounded border border-[#35353c] bg-[#111114]" type="color" value={clip.textStyle.color} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, color: event.target.value } })} /></label>
    <label className="apx-editor-property-label">Alignment<select className="apx-editor-select mt-1 w-full" value={clip.textStyle.align} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, align: event.target.value as 'left' | 'center' | 'right' } })}><option>left</option><option>center</option><option>right</option></select></label>
    <div className="grid grid-cols-2 gap-2"><label className="apx-editor-property-label">Position X<input className="apx-editor-input mt-1 w-full" type="number" min="0" max="100" value={clip.textStyle.x} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, x: clamp(Number(event.target.value), 0, 100) } })} /></label><label className="apx-editor-property-label">Position Y<input className="apx-editor-input mt-1 w-full" type="number" min="0" max="100" value={clip.textStyle.y} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, y: clamp(Number(event.target.value), 0, 100) } })} /></label></div>
    <label className="apx-editor-property-label">Start · {clip.positionSeconds.toFixed(2)}s<input className="apx-editor-input mt-1 w-full" type="number" min="0" step=".1" value={clip.positionSeconds.toFixed(1)} onChange={(event) => onChange({ positionSeconds: Math.max(0, Number(event.target.value)) })} /></label>
    <label className="apx-editor-property-label">Duration<input className="apx-editor-input mt-1 w-full" type="number" min=".1" step=".1" value={((clip.sourceEndSeconds ?? 0) - clip.sourceStartSeconds).toFixed(1)} onChange={(event) => onChange({ sourceEndSeconds: clip.sourceStartSeconds + Math.max(.1, Number(event.target.value)) })} /></label>
    <label className="apx-editor-property-label">Fade in · {(clip.textFadeInSeconds ?? 0).toFixed(1)}s<input className="apx-editor-range" type="range" min="0" max="2" step=".1" value={clip.textFadeInSeconds ?? 0} onChange={(event) => onChange({ textFadeInSeconds: Number(event.target.value) })} /></label>
    <label className="apx-editor-property-label">Fade out · {(clip.textFadeOutSeconds ?? 0).toFixed(1)}s<input className="apx-editor-range" type="range" min="0" max="2" step=".1" value={clip.textFadeOutSeconds ?? 0} onChange={(event) => onChange({ textFadeOutSeconds: Number(event.target.value) })} /></label>
  </div>
  return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <div className="border-b border-[#29292f] pb-3"><p className="text-[9px] uppercase tracking-[.14em] text-[#84848e]">{clip.kind} clip</p><p className="mt-1 break-words text-[10px] font-medium text-[#e4e4e9]">{asset?.name ?? 'Missing source media'}</p>{asset?.durationSeconds !== null && asset?.durationSeconds !== undefined ? <p className="mt-1 text-[9px] text-[#81818a]">Source · {formatTime(asset.durationSeconds)} {asset.width && asset.height ? `· ${asset.width}×${asset.height}` : ''}</p> : null}</div>
    <label className="apx-editor-property-label">Timeline position<input className="apx-editor-input mt-1 w-full" type="number" min="0" step=".1" value={clip.positionSeconds.toFixed(1)} onChange={(event) => onChange({ positionSeconds: Math.max(0, Number(event.target.value)) })} /></label>
    {clip.kind !== 'image' ? <><label className="apx-editor-property-label">Source in<input className="apx-editor-input mt-1 w-full" type="number" min="0" max={clip.sourceEndSeconds ?? asset?.durationSeconds ?? undefined} step=".1" value={clip.sourceStartSeconds.toFixed(1)} onChange={(event) => onChange({ sourceStartSeconds: Math.max(0, Math.min(Number(event.target.value), (clip.sourceEndSeconds ?? asset?.durationSeconds ?? Number.MAX_SAFE_INTEGER) - .1)) })} /></label><label className="apx-editor-property-label">Source out<input className="apx-editor-input mt-1 w-full" type="number" min={clip.sourceStartSeconds + .1} max={asset?.durationSeconds ?? undefined} step=".1" value={(clip.sourceEndSeconds ?? asset?.durationSeconds ?? 0).toFixed(1)} onChange={(event) => onChange({ sourceEndSeconds: Math.max(clip.sourceStartSeconds + .1, Number(event.target.value)) })} /></label></> : null}
    {clip.kind === 'video' || clip.kind === 'image' ? <div className="space-y-3 border-y border-[#29292f] py-3">
      <p className="text-[9px] font-semibold uppercase tracking-[.14em] text-[#85858f]">Framing</p>
      <label className="apx-editor-property-label">Fit<select className="apx-editor-select mt-1 w-full" value={clip.fitMode ?? 'contain'} onChange={(event) => onChange({ fitMode: event.target.value as 'contain' | 'cover' })}><option value="contain">Fit · show full image</option><option value="cover">Fill · crop edges</option></select></label>
      <label className="apx-editor-property-label">Scale · {clip.scalePercent ?? 100}%<input className="apx-editor-range" type="range" min="10" max="300" step="1" value={clip.scalePercent ?? 100} onChange={(event) => onChange({ scalePercent: Number(event.target.value) })} /></label>
      <div className="grid grid-cols-2 gap-2"><label className="apx-editor-property-label">Position X · {clip.offsetXPercent ?? 0}%<input className="apx-editor-range" type="range" min="-100" max="100" step="1" value={clip.offsetXPercent ?? 0} onChange={(event) => onChange({ offsetXPercent: Number(event.target.value) })} /></label><label className="apx-editor-property-label">Position Y · {clip.offsetYPercent ?? 0}%<input className="apx-editor-range" type="range" min="-100" max="100" step="1" value={clip.offsetYPercent ?? 0} onChange={(event) => onChange({ offsetYPercent: Number(event.target.value) })} /></label></div>
      <label className="apx-editor-property-label">Rotation · {clip.rotationDegrees ?? 0}°<input className="apx-editor-range" type="range" min="-180" max="180" step="1" value={clip.rotationDegrees ?? 0} onChange={(event) => onChange({ rotationDegrees: Number(event.target.value) })} /></label>
      <label className="apx-editor-property-label">Opacity · {clip.opacityPercent ?? 100}%<input className="apx-editor-range" type="range" min="0" max="100" step="1" value={clip.opacityPercent ?? 100} onChange={(event) => onChange({ opacityPercent: Number(event.target.value) })} /></label>
    </div> : null}
    {clip.kind !== 'image' ? <><label className="apx-editor-property-label">Volume · {Math.round(clip.volume * 100)}%<input className="apx-editor-range" type="range" min="0" max="1" step=".01" value={clip.volume} onChange={(event) => onChange({ volume: Number(event.target.value) })} /></label><label className="apx-editor-property-label">Audio fade in · {(clip.audioFadeInSeconds ?? 0).toFixed(1)}s<input className="apx-editor-range" type="range" min="0" max="4" step=".1" value={clip.audioFadeInSeconds ?? 0} onChange={(event) => onChange({ audioFadeInSeconds: Number(event.target.value) })} /></label><label className="apx-editor-property-label">Audio fade out · {(clip.audioFadeOutSeconds ?? 0).toFixed(1)}s<input className="apx-editor-range" type="range" min="0" max="4" step=".1" value={clip.audioFadeOutSeconds ?? 0} onChange={(event) => onChange({ audioFadeOutSeconds: Number(event.target.value) })} /></label></> : null}
    {clip.kind === 'video' || clip.kind === 'image' ? <><label className="apx-editor-property-label">Video transition<select className="apx-editor-select mt-1 w-full" value={clip.transitionOut?.type ?? 'none'} onChange={(event) => { const type = event.target.value as 'none' | 'fade-to-black' | 'fade-from-black'; onChange({ transitionOut: type === 'none' ? undefined : { type, durationSeconds: clip.transitionOut?.durationSeconds ?? .6 } }) }}><option value="none">None</option><option value="fade-to-black">Fade to black</option><option value="fade-from-black">Fade from black</option></select></label>{clip.transitionOut ? <label className="apx-editor-property-label">Transition length · {clip.transitionOut.durationSeconds.toFixed(1)}s<input className="apx-editor-range" type="range" min=".1" max="2" step=".1" value={clip.transitionOut.durationSeconds} onChange={(event) => onChange({ transitionOut: { ...clip.transitionOut!, durationSeconds: Number(event.target.value) } })} /></label> : null}</> : null}
    {clip.kind !== 'image' ? <label className="flex items-center gap-2 text-[10px] text-[#aaaab3]"><input type="checkbox" checked={clip.muted} onChange={(event) => onChange({ muted: event.target.checked })} />Mute clip audio</label> : null}
    <p className="text-[9px] leading-4 text-[#777780]">Original media is referenced by this project and remains unchanged.</p>
  </div>
}

function ProjectProperties({ project, onChange }: { project: EditorProject; onChange: (patch: Partial<EditorProject['output']>) => void }) {
  const sizes = project.output.aspectRatio === '9:16' ? [[1080, 1920], [720, 1280], [2160, 3840]] : project.output.aspectRatio === '1:1' ? [[1080, 1080], [720, 720], [2160, 2160]] : [[1920, 1080], [2560, 1440], [3840, 2160]]
  return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <label className="apx-editor-property-label">Aspect ratio<select className="apx-editor-select mt-1 w-full" value={project.output.aspectRatio} onChange={(event) => { const ratio = event.target.value as EditorProject['output']['aspectRatio']; const dimensions = ratio === '9:16' ? [1080, 1920] : ratio === '1:1' ? [1080, 1080] : ratio === 'custom' ? [project.output.width, project.output.height] : [1920, 1080]; onChange({ aspectRatio: ratio, width: dimensions[0], height: dimensions[1] }) }}><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option><option value="custom">Custom dimensions</option></select></label>
    {project.output.aspectRatio === 'custom' ? <div className="grid grid-cols-2 gap-2"><label className="apx-editor-property-label">Width<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.width} onChange={(event) => onChange({ width: normalizeOutputDimension(Number(event.target.value)) })} /></label><label className="apx-editor-property-label">Height<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.height} onChange={(event) => onChange({ height: normalizeOutputDimension(Number(event.target.value)) })} /></label></div> : <label className="apx-editor-property-label">Resolution<select className="apx-editor-select mt-1 w-full" value={`${project.output.width}x${project.output.height}`} onChange={(event) => { const [width, height] = event.target.value.split('x').map(Number); onChange({ width, height }) }}>{sizes.map(([width, height]) => <option key={`${width}x${height}`} value={`${width}x${height}`}>{width} × {height}</option>)}</select></label>}
    <label className="apx-editor-property-label">Frame rate<select className="apx-editor-select mt-1 w-full" value={project.output.frameRate} onChange={(event) => onChange({ frameRate: Number(event.target.value) as 30 | 60 })}><option value="30">30 FPS</option><option value="60">60 FPS</option></select></label>
    <div className="border-t border-[#29292f] pt-3"><p className="text-[9px] uppercase tracking-[.14em] text-[#85858f]">Project</p><p className="mt-2 text-[10px] text-[#d4d4db]">{project.tracks.reduce((count, track) => count + track.clips.length, 0)} clips</p><p className="mt-1 text-[10px] text-[#85858f]">{project.assets.length} source files · {formatTime(projectDuration(project))}</p></div>
    <div className="rounded border border-[#34343a] bg-[#141418] p-2 text-[9px] leading-4 text-[#888891]">APX Web renders project video in real time using the browser’s available codecs. Output is WebM; source files are never overwritten.</div>
  </div>
}

function ProjectBrowser({ projects, initialProject, error, onClearError, onOpen, onNew, onDuplicate, onDelete, onBack }: { projects: EditorProjectSummary[]; initialProject: EditorProject | null; error: string | null; onClearError: () => void; onOpen: (id: string) => void; onNew: () => void; onDuplicate: (id: string) => void; onDelete: (id: string) => void; onBack: () => void }) {
  return <section className="apx-editor-project-browser h-full min-h-0 overflow-auto bg-[#0b0b0d] p-4 sm:p-6" aria-label="Studio projects">
    <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 border-b border-[#29292f] pb-4"><div><p className="text-[9px] font-semibold uppercase tracking-[.18em] text-[#d8254a]">APX Studio</p><h1 className="mt-1 text-lg font-semibold">Video projects</h1><p className="mt-1 text-[10px] text-[#85858f]">Saved locally in this browser profile.</p></div><div className="flex gap-2"><button type="button" className="apx-studio-tool-button" onClick={onBack}><ChevronLeft size={13} />Studio</button><button type="button" className="apx-studio-primary-button" onClick={onNew}><Plus size={14} />New project</button></div></header>
    {error ? <div role="alert" className="mx-auto mt-4 max-w-5xl border border-[#693241] bg-[#211217] p-3 text-xs text-[#f1cbd2]">{error}<button type="button" className="ml-3 underline" onClick={onClearError}>Dismiss</button></div> : null}
    <div className="mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">{projects.map((item) => <article key={item.id} className="border border-[#29292f] bg-[#141417] p-3"><button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => onOpen(item.id)}><span className="grid h-14 w-20 shrink-0 place-items-center border border-[#303037] bg-[#09090b] text-[#8c8c97]"><Clapperboard size={22} /></span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{item.name}</span><span className="mt-1 block text-[9px] text-[#83838d]">{item.clipCount} clips · {formatTime(item.durationSeconds)}</span><span className="mt-1 block text-[9px] text-[#696972]">Saved {new Date(item.modifiedAt).toLocaleString()}</span></span></button><div className="mt-3 flex justify-end gap-1"><button type="button" className="apx-editor-small-button" onClick={() => onDuplicate(item.id)} aria-label={`Duplicate ${item.name}`}><Copy size={12} /></button><button type="button" className="apx-editor-small-button" onClick={() => onDelete(item.id)} aria-label={`Delete ${item.name}`}><Trash2 size={12} /></button></div></article>)}
      {!projects.length ? <div className="col-span-full grid min-h-52 place-items-center border border-dashed border-[#34343a] text-center"><div><Film size={22} className="mx-auto text-[#65656e]" /><p className="mt-2 text-xs text-[#c5c5cc]">No projects yet</p><p className="mt-1 text-[10px] text-[#7b7b85]">Open a recording from the Library or start a new project.</p><button type="button" className="apx-studio-primary-button mt-3" onClick={onNew}><Plus size={13} />Create project</button></div></div> : null}
      {initialProject && !projects.some((item) => item.id === initialProject.id) ? <article className="border border-[#29292f] bg-[#141417] p-3"><button type="button" className="w-full text-left" onClick={() => onOpen(initialProject.id)}><span className="text-xs font-medium">{initialProject.name}</span><span className="mt-1 block text-[9px] text-[#85858f]">Recently opened project</span></button></article> : null}
    </div>
  </section>
}

function readPanel(name: 'left' | 'right' | 'timeline', fallback: number) {
  try {
    const values = JSON.parse(localStorage.getItem('apx-studio-editor-layout-v1') ?? '{}') as Record<string, unknown>
    return clamp(Number(values[name]) || fallback, name === 'timeline' ? 170 : 170, name === 'timeline' ? 520 : 380)
  } catch { return fallback }
}

function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min)) }

async function validateVideoFile(blob: Blob) {
  const url = URL.createObjectURL(blob)
  try {
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.src = url
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('The exported file did not finish validating.')), 20_000)
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout)
        if (!Number.isFinite(video.duration) || video.duration <= 0 || video.videoWidth <= 0 || video.videoHeight <= 0) reject(new Error('The exported file is missing valid video metadata.'))
        else resolve()
      }
      video.onerror = () => { window.clearTimeout(timeout); reject(new Error('The exported video could not be reopened by this browser.')) }
    })
  } finally { URL.revokeObjectURL(url) }
}
