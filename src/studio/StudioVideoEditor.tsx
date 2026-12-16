import {AttachEvidence} from '../intel/AttachEvidence.tsx'
import {label} from '../intel/ecosystem.ts'
import {useOptionalWork,deferEditorExport} from '../resourcePolicy.ts'
import { memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronLeft, Clapperboard, Copy, Film, FileAudio2, FileImage, FileVideo2, Grid2X2, ImagePlus, Link2, Lock, MousePointer2, Music2, Pause, Pin, Play, Plus, Redo2, Scissors, Search, Trash2, Type, Undo2, Unlock, Volume2, VolumeX } from 'lucide-react'
import { DEFAULT_HIGHLIGHT_RANGE, type StudioRecordingFile } from './types.ts'
import { readEditorShortcuts } from './editorShortcuts.ts'
import { desktopBridge } from '../platform/desktop.ts'
import type { EditorAsset, EditorClip, EditorFade, EditorFadeCurve, EditorFadeEdge, EditorMedia, EditorProject, EditorProjectSummary, EditorTrack } from './editorTypes.ts'
import { addAssetClip, addTextClip, appendHighlightRanges, assetFromRecording, audioPeakEnvelope, clipsInTimelineWindow, clipDuration, createEditorProject, duplicateClip, duplicateProject, exportResolutionWarning, highlightClipRange, linkedClipIds, normalizeOutputDimension, projectDuration, rearrangeClips, relinkEditorAsset, removeClips, setClipFade, splitClips, timelineFrame, toggleClipLink, trimClips, updateClip, updateTrack, withProjectName } from './editorModel.ts'
import { activeClipAt, canReuseVideoAudio, clipGainAt, crossfadeProgress, drawEditorTitle, drawTimelineFrame, outgoingVideoAudio, sourceTimeAt, timelineCrossfade } from './editorRender.ts'
import { publishWorkspaceActivity } from '../layout/workspaceActivity.ts'
import { renderEditorExport } from './editorExport.ts'
import { copyOriginalExport, originalExportAsset } from './originalExport.ts'
import { offlineExportPlan, offlineFrameCount, type OfflineExportPlan } from './offlineExportPlan.ts'
import { verifyLegacySource } from './verifyLegacySource.ts'
import { NewProjectDialog } from './NewProjectDialog.tsx'
import { videoProjectThumbnail } from './editorThumbnail.ts'
import { clipEdgeFade, fadeCurves, fadeProgress } from './editorFade.ts'
import { deleteEditorProject, editorMediaUrl, localEditorMediaUrl, releaseEditorMediaUrl, listEditorProjects, measureEditorMedia, readEditorAssetBlob, readEditorProject, readEditorProjectView, readLastEditorProject, rememberEditorProject, saveEditorAsset, saveEditorProject, saveEditorProjectView } from './editorStore.ts'
import { EditorAudioStreams } from './EditorAudioStreams.tsx'
import { registerEditorFlush } from '../updates/editorFlush.ts'

type ClipDragMode = 'move' | 'trim-start' | 'trim-end' | EditorFadeEdge

const fadePaths = Object.fromEntries(fadeCurves.map(({ id }) => [
  id,
  Object.fromEntries((['fadeIn', 'fadeOut'] as const).map((edge) => [edge,
    Array.from({ length: 17 }, (_, step) => {
      const fraction = step / 16
      return `${fraction * 100} ${100 - fadeProgress(edge === 'fadeIn' ? fraction : 1 - fraction, id) * 100}`
    }).join(' L'),
  ])),
]))

type Props = {
  active?: boolean
  initialProject: EditorProject | null
  recordings: StudioRecordingFile[]
  onBack: () => void
  getRecordingBlob: (id: string) => Promise<Blob>
  highlightDefaults?: { before: number; after: number }
}

const exportPreferencesKey = 'apx.studio.export.preferences'
const defaultExportPreferences = { folder: '', remember: false, increment: true, notify: false, notifyFailure: false, openFolder: false, sound: false }

function readExportPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(exportPreferencesKey) ?? 'null')
    return { ...defaultExportPreferences, ...saved } as typeof defaultExportPreferences
  } catch { return defaultExportPreferences }
}

const formatTime = (seconds: number) => {
  const safe = Math.max(0, Math.floor(seconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const remaining = safe % 60
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}` : `${minutes}:${String(remaining).padStart(2, '0')}`
}

function formatTimecode(seconds: number, frameRate: number) {
  const frame = Math.max(0, Math.round(seconds * frameRate))
  return `${formatTime(Math.floor(frame / frameRate))}:${String(frame % frameRate).padStart(2, '0')}`
}

function createAssetId() { return crypto.randomUUID() }

function exportVideoBitrate(project: EditorProject) {
  const presetRate = project.output.quality === 'compact' ? 6_000_000 : project.output.quality === 'high' ? 32_000_000 : 20_000_000
  const pixelFactor = (project.output.width * project.output.height) / (1920 * 1080)
  const frameRateFactor = project.output.frameRate === 60 ? 1 : 0.7
  return Math.round(Math.min(100_000_000, Math.max(1_500_000, presetRate * pixelFactor * frameRateFactor)))
}

function supportedExportMimeTypes() {
  if (typeof MediaRecorder === 'undefined') return []
  return [
    { codec: 'vp9' as const, mimeType: 'video/webm;codecs=vp9,opus', label: 'VP9' },
    { codec: 'vp8' as const, mimeType: 'video/webm;codecs=vp8,opus', label: 'VP8' },
  ].filter((option) => MediaRecorder.isTypeSupported(option.mimeType))
}

function supportedMp4MimeType() {
  if (typeof MediaRecorder === 'undefined') return undefined
  const mimeType = 'video/mp4;codecs=avc1,opus'
  return MediaRecorder.isTypeSupported(mimeType) ? mimeType : undefined
}

function safeExportName(name: string, format: 'webm' | 'mp4' = 'webm') {
  const base = name.trim().replace(/\.(webm|mp4)$/i, '').replace(/[/:*?"<>|]+/g, '-').slice(0, 120) || 'APX Studio export'
  return `${base}.${format}`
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

async function createTimelineFilmstrip(blob: EditorMedia, clip: Pick<EditorClip, 'sourceStartSeconds' | 'sourceEndSeconds'>, assetDuration: number | null, signal: AbortSignal) {
  const objectUrl = editorMediaUrl(blob)
  const video = document.createElement('video')
  video.preload = 'metadata'
    video.crossOrigin = 'anonymous'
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
    releaseEditorMediaUrl(objectUrl)
  }
}

async function createTimelineStill(blob: EditorMedia) {
  const objectUrl = editorMediaUrl(blob)
  try {
    const image = new Image()
    image.crossOrigin = 'anonymous'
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
  } finally { releaseEditorMediaUrl(objectUrl) }
}

async function createAudioWaveform(blob: EditorMedia) {
  const AudioContextConstructor = window.AudioContext
  if (!AudioContextConstructor) return null
  const context = new AudioContextConstructor()
  try {
    const payload = typeof blob === 'string' ? await (await fetch(blob)).arrayBuffer() : await blob.arrayBuffer()
    const decoded = await context.decodeAudioData(payload)
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, index) => decoded.getChannelData(index))
    return audioPeakEnvelope(channels, 72)
  } finally { await context.close().catch(() => undefined) }
}

const TimelineClipPreview = memo(function TimelineClipPreview({ asset, sourceStartSeconds, sourceEndSeconds, duration, getBlob }: { asset: EditorAsset; sourceStartSeconds: number; sourceEndSeconds: number | null; duration: number; getBlob: (asset: EditorAsset) => Promise<EditorMedia> }) {
  const enabled=useOptionalWork()
  const [filmstrip, setFilmstrip] = useState<{ key: string; image: string } | null>(null)
  const filmstripKey = `${asset.id}:${sourceStartSeconds}:${sourceEndSeconds ?? ''}:${duration}`
  useEffect(() => {
    if (!enabled || (asset.kind !== 'video' && asset.kind !== 'image') || duration * 28 < 112) return
    const controller = new AbortController()
    void withFilmstripSlot(controller.signal, async () => {
      const blob = await getBlob(asset)
      return asset.kind === 'image' ? createTimelineStill(blob) : createTimelineFilmstrip(blob, { sourceStartSeconds, sourceEndSeconds }, asset.durationSeconds, controller.signal)
    })
      .then((result) => { if (result && !controller.signal.aborted) setFilmstrip({ key: filmstripKey, image: result }) })
    return () => controller.abort()
  }, [enabled, asset, sourceStartSeconds, sourceEndSeconds, duration, filmstripKey, getBlob])
  return (asset.kind === 'video' || asset.kind === 'image') && duration * 28 >= 112 && filmstrip?.key === filmstripKey ? <span className="apx-editor-filmstrip" aria-hidden="true" style={{ backgroundImage: `url("${filmstrip.image}")` }} /> : null
})

function TimelineAudioWaveform({ asset, getBlob, start, duration, pixels }: {
  asset: EditorAsset; getBlob: (asset: EditorAsset) => Promise<EditorMedia>; start: number; duration: number; pixels: number
}) {
  const [waveform, setWaveform] = useState<{ key: string; peaks: number[] } | null>(null)
  const buckets = pixels < 180 ? 48 : pixels < 500 ? 96 : 192
  const key = `${asset.id}:${asset.modifiedAt}:${start}:${duration}:${buckets}`
  const local = asset.offlineLocalMedia?.id ?? (asset.source === 'local-file' ? asset.id : undefined)
  const shortAsset = asset.sizeBytes <= 8 * 1024 * 1024 && asset.durationSeconds !== null && asset.durationSeconds <= 90
  const eligible = useOptionalWork() && asset.hasAudio !== false && (Boolean(local) || shortAsset)
  useEffect(() => {
    if (!eligible) return
    const controller = new AbortController()
    void withFilmstripSlot(controller.signal, async () => {
      if (local) {
        const peaks = await desktopBridge.studio.waveform(local, start, duration, buckets).catch(() => null)
        if (peaks?.length) return peaks
      }
      if (!shortAsset) return null
      const peaks = await createAudioWaveform(await getBlob(asset))
      if (!peaks || !asset.durationSeconds) return peaks
      return peaks.slice(Math.floor(start / asset.durationSeconds * peaks.length),
        Math.ceil((start + duration) / asset.durationSeconds * peaks.length))
    })
      .then((peaks) => { if (peaks?.length && !controller.signal.aborted) setWaveform({ key, peaks }) })
    return () => controller.abort()
  }, [asset, buckets, duration, eligible, getBlob, key, local, shortAsset, start])
  return eligible && waveform?.key === key ? <span className="apx-editor-waveform" title="Decoded waveform · first audio stream">{waveform.peaks.map((peak, index) => <i key={index} style={{ height: `${peak * 100}%` }} />)}</span> : null
}

function timelineSnapPoints(project: EditorProject, playhead: number, excluded: Set<string>) {
  const videoTrack = project.tracks.find((track) => track.kind === 'video')
  const highlights = videoTrack?.clips.flatMap((clip) => {
    if (excluded.has(clip.id)) return []
    const asset = project.assets.find((item) => item.id === clip.assetId)
    const clipEnd = clip.sourceEndSeconds ?? asset?.durationSeconds ?? Infinity
    return (asset?.highlights ?? [])
      .filter((time) => time >= clip.sourceStartSeconds && time <= clipEnd)
      .map((time) => clip.positionSeconds + time - clip.sourceStartSeconds)
  }) ?? []
  return [playhead, ...highlights]
}

function ProjectThumbnail({ asset, getBlob }: { asset: EditorAsset; getBlob: (asset: EditorAsset) => Promise<EditorMedia> }) {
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
        objectUrl = editorMediaUrl(blob)
        if (asset.kind === 'image') {
          const image = new Image()
          image.crossOrigin = 'anonymous'
          image.onload = () => { if (!cancelled) setThumbnail(objectUrl) }
          image.src = objectUrl
          return
        }
        const video = document.createElement('video')
        video.preload = 'metadata'
        video.crossOrigin = 'anonymous'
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
    return () => { cancelled = true; observer?.disconnect(); if (objectUrl) releaseEditorMediaUrl(objectUrl) }
  }, [asset, getBlob])
  const Icon = asset.kind === 'audio' ? FileAudio2 : asset.kind === 'image' ? FileImage : FileVideo2
  return <div ref={hostRef} className="grid h-12 w-[72px] shrink-0 place-items-center overflow-hidden border border-line bg-background/80 text-muted">
    {thumbnail ? <img src={thumbnail} alt="" className="h-full w-full object-cover" /> : <Icon size={19} />}
  </div>
}

function EditorSplitter({ label, onResize }: { label: string; onResize: (delta: number) => void }) {
  const start = useRef<number | null>(null)
  return <div role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} className="apx-editor-splitter" onPointerDown={(event) => { start.current = event.clientX; event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={(event) => { if (start.current === null || !(event.buttons & 1)) return; const delta = event.clientX - start.current; start.current = event.clientX; onResize(delta) }} onPointerUp={() => { start.current = null }} onKeyDown={(event) => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return; event.preventDefault(); onResize(event.key === 'ArrowLeft' ? -12 : 12) }} />
}

function MediaAssetCard({ asset, getBlob, onAdd, draggable = true }: { asset: EditorAsset; getBlob: (asset: EditorAsset) => Promise<EditorMedia>; onAdd: () => void; draggable?: boolean }) {
  return <div className="group flex items-center gap-2 border border-line bg-surface/75 p-2" draggable={draggable} onDragStart={(event) => { event.dataTransfer.setData('application/x-apx-editor-asset', asset.id); event.dataTransfer.effectAllowed = 'copy' }}>
    <ProjectThumbnail asset={asset} getBlob={getBlob} />
    <div className="min-w-0 flex-1"><p className="truncate text-[0.625rem] font-medium text-ink" title={asset.name}>{asset.name}</p><p className="mt-1 text-[0.5625rem] text-muted">{asset.kind.toUpperCase()} · {asset.kind === 'image' ? 'Still image' : asset.durationSeconds === null ? 'Duration pending' : formatTime(asset.durationSeconds)}{asset.width && asset.height ? ` · ${asset.width}×${asset.height}` : ''}</p></div>
    <button type="button" className="apx-editor-small-button opacity-80 group-hover:opacity-100" aria-label={`Add ${asset.name} to the timeline`} onClick={onAdd}><Plus size={13} /></button>
  </div>
}

export function StudioVideoEditor({ active = true, initialProject, recordings, onBack, getRecordingBlob, highlightDefaults = DEFAULT_HIGHLIGHT_RANGE }: Props) {
  const [initialView] = useState(() => readEditorProjectView(initialProject?.id))
  const [projects, setProjects] = useState<EditorProjectSummary[]>([])
  const [project, setProject] = useState<EditorProject | null>(initialProject)
  const projectRef = useRef<EditorProject | null>(initialProject)
  const [loading, setLoading] = useState(true)
  const [newProjectOpen, setNewProjectOpen] = useState(false)
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved')
  const [error, setError] = useState<string | null>(null)
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>(() => initialView.selectedClipIds.length ? initialView.selectedClipIds
    : initialProject?.tracks.flatMap((track) => track.clips).slice(0, 1).map((clip) => clip.id) ?? [])
  const [playhead, setPlayhead] = useState(() => Math.min(initialView.playhead, initialProject ? projectDuration(initialProject) : 0))
  const playheadRef = useRef(playhead)
  const [playing, setPlaying] = useState(false)
  const optional=useOptionalWork()
  useEffect(()=>{
    const pause=()=>{if(document.hidden)setPlaying(false)}
    document.addEventListener('visibilitychange',pause)
    return ()=>document.removeEventListener('visibilitychange',pause)
  },[])
  if (!active && playing) setPlaying(false)
  const [exportProgress, setExportProgress] = useState<number | null>(null)
  const [exportStage, setExportStage] = useState('')
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  const [exportPreferences, setExportPreferences] = useState(readExportPreferences)
  const [exportFolder, setExportFolder] = useState(() => exportPreferences.folder)
  const [exportPlan, setExportPlan] = useState<{ key: string; path: string } | null>(null)
  const [runningExportPath, setRunningExportPath] = useState('')
  const [exportPlanError, setExportPlanError] = useState('')
  const [exportPickerOpen, setExportPickerOpen] = useState(false)
  const [replaceExportKey, setReplaceExportKey] = useState('')
  const [copyOriginal, setCopyOriginal] = useState(false)
  const [offlineAvailable, setOfflineAvailable] = useState(false)
  const [checkingOriginalSources, setCheckingOriginalSources] = useState(false)
  const [useOfflineExport, setUseOfflineExport] = useState(true)
  const [offlineStats, setOfflineStats] = useState<{ frames: number; elapsed: number; totalFrames: number; frameRate: number } | null>(null)
  const [exportDetailsHidden, setExportDetailsHidden] = useState(false)
  const [exportElapsed, setExportElapsed] = useState(0)
  const [completedExport, setCompletedExport] = useState<{ path: string; size: number; duration: number; elapsed: number; action: (action: 'play' | 'folder') => Promise<void> } | null>(null)
  const [exportFilename, setExportFilename] = useState('')
  const exportCancelRef = useRef<(() => void) | null>(null)
  const [zoom, setZoom] = useState(initialView.zoom)
  const [search, setSearch] = useState('')
  const [assetKind, setAssetKind] = useState<'all' | EditorAsset['kind']>('all')
  const [assetSort, setAssetSort] = useState<'recent' | 'name' | 'type'>('recent')
  const [includeRipple, setIncludeRipple] = useState(false)
  const [showHighlights, setShowHighlights] = useState(true)
  const [leftWidth, setLeftWidth] = useState(() => readPanel('left', 250))
  const [rightWidth, setRightWidth] = useState(() => readPanel('right', 300))
  const [leftCollapsed, setLeftCollapsed] = useState(() => readPanelVisibility('leftCollapsed'))
  const [rightCollapsed, setRightCollapsed] = useState(() => readPanelVisibility('rightCollapsed'))
  const [mobilePanel, setMobilePanel] = useState<'media' | 'properties' | null>(null)
  const [timelineHeight, setTimelineHeight] = useState(() => readPanel('timeline', 0))
  const [selectedHighlights, setSelectedHighlights] = useState<string[]>([])
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(initialView.selectedAssetId ?? initialProject?.assets[0]?.id ?? null)
  const [relinking, setRelinking] = useState(false)
  const [relinkStatus, setRelinkStatus] = useState('')
  const [previewSource, setPreviewSource] = useState<{ assetId: string; url: string } | null>(null)
  const [outgoingSource, setOutgoingSource] = useState<{ assetId: string; url: string } | null>(null)
  const [clipAudioSource, setClipAudioSource] = useState<{ assetId: string; url: string } | null>(null)
  const [audioSource, setAudioSource] = useState<{ assetId: string; url: string } | null>(null)
  const [mediaRevision, setMediaRevision] = useState(0)
  const [playbackBoundary, setPlaybackBoundary] = useState(0)
  const [previewScale, setPreviewScale] = useState<'native' | 'half' | 'quarter' | 'fit' | 'project'>('fit')
  const [seekSequence, setSeekSequence] = useState(0)
  const [previewVolume, setPreviewVolume] = useState(1)
  const [past, setPast] = useState<EditorProject[]>([])
  const [future, setFuture] = useState<EditorProject[]>([])
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [followMouse, setFollowMouse] = useState(() => {
    try { return localStorage.getItem('apx-editor-follow-mouse') !== 'off' } catch { return true }
  })
  const [playheadPinned, setPlayheadPinned] = useState(false)
  const [timelineViewport, setTimelineViewport] = useState({ leftSeconds: 0, widthSeconds: 40 })
  const dragRef = useRef<{
    pointerId: number
    startX: number
    startScroll: number
    latestX: number
    bypassSnap: boolean
    frame: number
    clipId: string
    mode: ClipDragMode
    ids: string[]
    project: EditorProject
    snapPoints: number[]
    nodes: Map<string, HTMLElement>
    painted: Set<HTMLElement>
  } | null>(null)
  const zoomAnchor = useRef<{ time: number; offset: number; nextZoom: number } | null>(null)
  const scrubRef = useRef({ frame: 0, seconds: 0 })
  const timelineClick = useRef<{ pointerId: number; x: number; y: number } | null>(null)
  useEffect(() => () => {
    cancelAnimationFrame(scrubRef.current.frame)
    scrubRef.current.frame = 0
  }, [active, project?.id])
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const clipAudioRef = useRef<HTMLAudioElement>(null)
  const outgoingVideoRef = useRef<HTMLVideoElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const exportDialogRef = useRef<HTMLElement | null>(null)
  const laneScrollRef = useRef<HTMLDivElement>(null)
  const pendingViewport = useRef<number | null>(initialView.leftSeconds)
  const attemptedRestore = useRef(false)
  const committedClips = useRef<Set<string> | null>(null)
  const exportPercent = exportProgress === null ? null : Math.round(exportProgress)
  const duration = project ? projectDuration(project) : 0
  const exportFormat = project?.output.format ?? 'webm'
  const legacySourceKey = JSON.stringify(project?.assets.filter((asset) => asset.kind === 'video' && asset.source === 'imported-file'
    && !asset.offlineLocalMedia && project.tracks.some((track) => track.clips.some((clip) => clip.assetId === asset.id))).map((asset) => asset.id) ?? [])
  const originalAsset = project && exportDialogOpen ? originalExportAsset(project) : null
  const selectedOriginal = copyOriginal ? originalAsset : null
  const offlineMp4Plan = offlineAvailable && project && exportDialogOpen
    ? offlineExportPlan({ ...project, output: { ...project.output, format: 'mp4' } }, exportVideoBitrate(project)) : null
  const offlinePlan = exportFormat === 'mp4' ? offlineMp4Plan : null
  const selectedOffline = useOfflineExport && !selectedOriginal ? offlinePlan : null
  const plannedFilename = project ? safeExportName(exportFilename || project.name, exportFormat) : ''
  const estimatedExportBytes = selectedOriginal?.sizeBytes ?? (project ? Math.ceil((exportVideoBitrate(project) + 128_000) * duration / 8) : 0)
  const requestedExportPath = JSON.stringify([exportFolder, plannedFilename])
  const replaceExport = replaceExportKey === requestedExportPath
  const exportPlanKey = JSON.stringify([requestedExportPath, estimatedExportBytes, exportPreferences.increment, replaceExport])
  const exportDestination = exportPlan?.key === exportPlanKey ? exportPlan.path : ''

  useEffect(() => {
    try {
      localStorage.setItem(exportPreferencesKey, JSON.stringify({
        ...exportPreferences,
        folder: exportPreferences.remember ? exportFolder : '',
      }))
    } catch { /* Preferences remain usable for this session. */ }
  }, [exportPreferences, exportFolder])

  useEffect(() => {
    if (!exportDialogOpen || exportFolder) return
    let current = true
    void desktopBridge.studio.exportFolder('', false).then((folder) => {
      if (current && folder) setExportFolder(folder)
    }).catch((cause) => { if (current) setExportPlanError(cause.message) })
    return () => { current = false }
  }, [exportDialogOpen, exportFolder])

  useEffect(() => {
    if (!exportDialogOpen) return
    let current = true
    void desktopBridge.studio.offlineExportAvailable().then((available) => {
      if (current) setOfflineAvailable(available)
    }).catch(() => undefined)
    return () => { current = false }
  }, [exportDialogOpen])

  useEffect(() => {
    const snapshot = projectRef.current
    if (!snapshot || !desktopBridge.isAvailable || legacySourceKey === '[]') return
    const controller = new AbortController()
    const linked = new Map<string, { id: string; mimeType: string }>()
    setCheckingOriginalSources(true)
    void (async () => {
      for (const id of JSON.parse(legacySourceKey) as string[]) {
        const asset = snapshot.assets.find((item) => item.id === id)
        if (!asset || controller.signal.aborted) continue
        try {
          const modified = Date.parse(asset.modifiedAt)
          const source = await desktopBridge.studio.findLegacyVideoSource(id, asset.name, asset.sizeBytes, modified)
          if (!source) continue
          const blob = source.verified ? null : await readEditorAssetBlob(id)
          if (source.verified || (blob?.size === asset.sizeBytes
            && await verifyLegacySource(blob, localEditorMediaUrl(source.id), controller.signal))) {
            linked.set(id, { id: source.id, mimeType: source.mimeType })
            if (!source.verified) void desktopBridge.studio.rememberLegacyVideoSource(id, asset.name, asset.sizeBytes, modified, source.id).catch(console.warn)
          }
        } catch (error) {
          if (!controller.signal.aborted) console.warn('Studio could not verify a registered original recording', error)
        }
      }
      const current = projectRef.current
      if (controller.signal.aborted || current?.id !== snapshot.id) return
      setCheckingOriginalSources(false)
      if (linked.size) setCurrent({ ...current, assets: current.assets.map((asset) => {
        const source = linked.get(asset.id)
        return source ? { ...asset, offlineLocalMedia: source } : asset
      }) })
    })()
    return () => { controller.abort(); setCheckingOriginalSources(false) }
  }, [project?.id, legacySourceKey])

  useEffect(() => {
    if (!exportDialogOpen || !exportFolder || !plannedFilename) return
    let current = true
    setExportPlanError('')
    const timer = window.setTimeout(() => {
      void desktopBridge.studio.planExport(exportFolder, plannedFilename, estimatedExportBytes, exportPreferences.increment, replaceExport)
        .then((destination) => { if (current) setExportPlan({ key: exportPlanKey, path: destination }) })
        .catch((cause) => { if (current) setExportPlanError(cause.message) })
    }, 100)
    return () => { current = false; window.clearTimeout(timer) }
  }, [exportDialogOpen, exportFolder, plannedFilename, estimatedExportBytes, exportPreferences.increment, replaceExport, exportPlanKey])
  useEffect(() => {
    if (exportPercent === null) return
    publishWorkspaceActivity('studio-export', { label: `Export ${exportPercent}%`, stop: () => exportCancelRef.current?.() })
    return () => publishWorkspaceActivity('studio-export', null)
  }, [exportPercent])

  useLayoutEffect(() => {
    const changed = committedClips.current
    committedClips.current = null
    if (!changed || document.documentElement.dataset.apxReducedMotion === 'true' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const clip of laneScrollRef.current?.querySelectorAll<HTMLElement>('[data-clip-id]') ?? []) {
      if (!changed.has(clip.dataset.clipId ?? '')) continue
      clip.animate([
        { opacity: .72, outline: '1px solid var(--apx-accent-hover)' },
        { opacity: 1, outline: '1px solid transparent' },
      ], { duration: 160, easing: 'ease-out' })
    }
  }, [project])

  useEffect(() => {
    let live = true
    void listEditorProjects().then((items) => { if (live) setProjects(items) }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Projects could not be loaded.') }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [])

  useEffect(() => registerEditorFlush(async () => {
    const latest = projectRef.current
    if (!latest) return
    setSaveState('saving')
    try {
      await saveEditorProject(latest)
      if (projectRef.current === latest) setSaveState('saved')
    } catch (cause) {
      if (projectRef.current === latest) setSaveState('failed')
      throw new Error(cause instanceof Error ? `The current Editor project could not be saved before updating: ${cause.message}` : 'The current Editor project could not be saved before updating.')
    }
  }), [])

  useEffect(() => {
    if (!project) return
    const handle = window.setTimeout(() => {
      void saveEditorProject(project).then(() => {
        if (projectRef.current === project) setSaveState('saved')
      }).catch((cause) => {
        if (projectRef.current === project) {
          setSaveState('failed')
          setError(cause instanceof Error ? cause.message : 'The project could not be saved locally.')
        }
      })
    }, 250)
    return () => window.clearTimeout(handle)
  }, [project])

  useEffect(() => () => {
    exportCancelRef.current?.()
    const latest = projectRef.current
    if (latest) void saveEditorProject(latest).catch(console.error)
  }, [])

  useEffect(() => {
    try { localStorage.setItem('apx-studio-editor-layout-v1', JSON.stringify({ left: leftWidth, right: rightWidth, timeline: timelineHeight, leftCollapsed, rightCollapsed })) }
    catch { /* Layout can still be adjusted in this session. */ }
  }, [leftWidth, rightWidth, timelineHeight, leftCollapsed, rightCollapsed])

  const restoreLastProject = useEffectEvent(async () => {
    if (projectRef.current) {
      rememberEditorProject(projectRef.current.id)
      return
    }
    const id = readLastEditorProject()
    if (id) await openProject(id)
  })
  useEffect(() => {
    if (!active || attemptedRestore.current) return
    attemptedRestore.current = true
    void restoreLastProject()
  }, [active])

  const saveProjectView = useEffectEvent(() => {
    const id = projectRef.current?.id
    if (!id) return
    const scroller = laneScrollRef.current
    const leftSeconds = scroller?.clientWidth ? scroller.scrollLeft / zoom : timelineViewport.leftSeconds
    saveEditorProjectView(id, { zoom, leftSeconds, playhead: playheadRef.current, selectedClipIds, selectedAssetId })
  })
  useEffect(() => {
    if (!active || !project?.id) return
    const flush = () => saveProjectView()
    const timer = window.setTimeout(flush, 300)
    window.addEventListener('pagehide', flush)
    return () => { window.clearTimeout(timer); window.removeEventListener('pagehide', flush) }
  }, [active, playhead, project?.id, selectedAssetId, selectedClipIds, timelineViewport.leftSeconds, zoom])
  useEffect(() => {
    if (active) return () => { saveProjectView() }
  }, [active])

  useEffect(() => {
    const scroller = laneScrollRef.current
    if (!scroller) return
    const updateViewport = () => {
      if (!scroller.clientWidth) return
      const leftSeconds = scroller.scrollLeft / zoom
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
  const clipAudioTrack = project?.tracks.find((track) => track.kind === 'clip-audio')
  const safeDuration = Math.max(30, duration + 5)
  const minimumZoom = Math.min(4, 720 / safeDuration)
  useLayoutEffect(() => {
    const anchor = zoomAnchor.current
    const scroller = laneScrollRef.current
    if (scroller && active && pendingViewport.current !== null) {
      scroller.scrollLeft = pendingViewport.current * zoom
      pendingViewport.current = null
    } else if (anchor && scroller) scroller.scrollLeft = Math.max(0, anchor.time * zoom - anchor.offset)
    zoomAnchor.current = null
  }, [active, project?.id, zoom])
  const handleTimelineWheel = useEffectEvent((event: WheelEvent) => {
    const scroller = laneScrollRef.current
    if (!scroller || !event.deltaY || event.defaultPrevented) return
    const zooming = event.ctrlKey || event.metaKey
    if (!zooming && (event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY))) return
    event.preventDefault()
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scroller.clientHeight : 1
    const pixels = event.deltaY * unit
    const availableWidth = Math.max(0, scroller.clientWidth - 126)
    if (zooming) {
      const step = clamp(pixels / 100, -1, 1)
      const offset = clamp(event.clientX - scroller.getBoundingClientRect().left - 126, 0, availableWidth)
      changeZoom((zoomAnchor.current?.nextZoom ?? zoom) * Math.pow(1.25, step), offset)
      return
    }
    if (dragRef.current) return
    scroller.scrollLeft -= pixels
  })
  useEffect(() => {
    const scroller = laneScrollRef.current
    if (!active || !scroller) return
    const handleWheel = (event: WheelEvent) => handleTimelineWheel(event)
    scroller.addEventListener('wheel', handleWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', handleWheel)
  }, [active, loading, project?.id])
  const activeVideoClip = project ? activeClipAt(project, videoTrack, playhead) : null
  const activeAudioClip = project ? activeClipAt(project, musicTrack, playhead, true) : null
  const embeddedAudioClip = project ? activeClipAt(project, clipAudioTrack, playhead, true) : null
  const overlap = project ? timelineCrossfade(project, videoTrack, activeVideoClip, playhead) : null
  const outgoingClip = overlap?.outgoing ?? null
  const outgoingAssetId = outgoingClip?.assetId
  const outgoingUrl = outgoingSource?.assetId === outgoingAssetId ? outgoingSource?.url ?? null : null
  const reuseVideoAudio = canReuseVideoAudio(activeVideoClip, embeddedAudioClip)
  const detachedAudioClip = reuseVideoAudio ? null : embeddedAudioClip
  const selectedClip = project?.tracks.flatMap((track) => track.clips).find((clip) => selectedClipIds.includes(clip.id)) ?? null
  const visibleAssets = useMemo(() => (project?.assets ?? []).filter((asset) => (assetKind === 'all' || asset.kind === assetKind) && asset.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())).sort((a, b) => assetSort === 'name' ? a.name.localeCompare(b.name) : assetSort === 'type' ? a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name) : b.modifiedAt.localeCompare(a.modifiedAt)), [assetKind, assetSort, project?.assets, search])
  const getAssetBlob = useCallback((asset: EditorAsset): Promise<EditorMedia> => {
    if (asset.source === 'local-file') return Promise.resolve(localEditorMediaUrl(asset.offlineLocalMedia?.id ?? asset.id))
    return asset.source === 'studio-recording' && asset.recordingId ? getRecordingBlob(asset.recordingId) : readEditorAssetBlob(asset.id)
  }, [getRecordingBlob])
  const previewAssetId = !active?undefined:activeVideoClip?.assetId ?? project?.tracks.find((track) => track.kind === 'video')?.clips.find((clip) => project.assets.find((item) => item.id === clip.assetId)?.durationSeconds === null)?.assetId
  const source = project?.assets.find((asset) => asset.id === previewAssetId)
  const videoMediaId = source?.offlineLocalMedia?.id
  const projectWidth = project?.output.width ?? 1920
  const projectHeight = project?.output.height ?? 1080
  const sourceWidth = source?.width || projectWidth
  const sourceHeight = source?.height || projectHeight
  const frameWidth = previewScale === 'project' ? projectWidth : sourceWidth
  const frameHeight = previewScale === 'project' ? projectHeight : sourceHeight
  const pixelScale = previewScale === 'half' ? .5 : previewScale === 'quarter' ? .25 : 1
  const previewWidth = Math.max(1, Math.round(frameWidth * pixelScale))
  const previewHeight = Math.max(1, Math.round(frameHeight * pixelScale))
  const fitPreview = previewScale === 'fit' || previewScale === 'project'

  const previewUrl = previewSource?.assetId === previewAssetId ? previewSource?.url ?? null : null
  const thumbnailAsset = project?.thumbnail ? undefined : project?.assets.find((asset) => asset.kind === 'video')
  const thumbnailStart = videoTrack?.clips.find((clip) => clip.assetId === thumbnailAsset?.id)?.sourceStartSeconds ?? 0
  const thumbnailUsesPreview = Boolean(thumbnailAsset && thumbnailAsset.id === previewAssetId)
  const thumbnailPreviewUrl = thumbnailUsesPreview ? previewUrl : null
  const commitThumbnail = useEffectEvent((projectId: string, assetId: string, thumbnail: string) => {
    const current = projectRef.current
    if (current?.id !== projectId || current.thumbnail || !current.assets.some((asset) => asset.id === assetId)) return
    setCurrent({ ...current, thumbnail })
  })
  useEffect(() => {
    if (!optional || !active || !project?.id || !thumbnailAsset || (thumbnailUsesPreview && !thumbnailPreviewUrl)) return
    const controller = new AbortController()
    const projectId = project.id
    const media = thumbnailPreviewUrl ? Promise.resolve(thumbnailPreviewUrl) : getAssetBlob(thumbnailAsset)
    void media.then((source) => videoProjectThumbnail(source, thumbnailStart, controller.signal)).then((thumbnail) => {
      if (!controller.signal.aborted) commitThumbnail(projectId, thumbnailAsset.id, thumbnail)
    }).catch(() => { /* Use the project icon when the source cannot provide a frame. */ })
    return () => controller.abort()
  }, [optional, active, getAssetBlob, project?.id, thumbnailAsset, thumbnailPreviewUrl, thumbnailStart, thumbnailUsesPreview])
  const activeAudioAssetId = active?activeAudioClip?.assetId:undefined
  const musicMediaId = project?.assets.find((asset) => asset.id === activeAudioAssetId)?.offlineLocalMedia?.id
  const audioUrl = audioSource?.assetId === activeAudioAssetId ? audioSource?.url ?? null : null
  const clipAudioAssetId = active?detachedAudioClip?.assetId:undefined
  const detachedMediaId = project?.assets.find((asset) => asset.id === clipAudioAssetId)?.offlineLocalMedia?.id
  const outgoingMediaId = project?.assets.find((asset) => asset.id === outgoingAssetId)?.offlineLocalMedia?.id
  const clipAudioUrl = clipAudioSource?.assetId === clipAudioAssetId ? clipAudioSource?.url ?? null : null

  useEffect(() => {
    let live = true
    let objectUrl: string | null = null
    const sourceProject = projectRef.current
    const asset = sourceProject?.assets.find((item) => item.id === previewAssetId)
    if (!asset) return
    void getAssetBlob(asset).then(async (blob) => {
      const metadata = asset.width !== null && asset.height !== null && (asset.kind === 'image' || asset.durationSeconds !== null)
        ? { durationSeconds: asset.durationSeconds, width: asset.width, height: asset.height }
        : await measureEditorMedia(blob, asset.kind)
      if (!live) return
      objectUrl = editorMediaUrl(blob)
      setPreviewSource({ assetId: asset.id, url: objectUrl })
      if (sourceProject && projectRef.current?.id === sourceProject.id) {
        const latest = projectRef.current
        if (latest && (latest.assets.find((item) => item.id === asset.id)?.durationSeconds !== metadata.durationSeconds || latest.assets.find((item) => item.id === asset.id)?.width !== metadata.width || latest.assets.find((item) => item.id === asset.id)?.height !== metadata.height)) {
          const next = { ...latest, assets: latest.assets.map((item) => item.id === asset.id ? { ...item, ...metadata } : item), tracks: latest.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => clip.assetId === asset.id && clip.sourceEndSeconds === null && metadata.durationSeconds ? { ...clip, sourceEndSeconds: metadata.durationSeconds } : clip) })), modifiedAt: new Date().toISOString() }
          projectRef.current = next
          setProject(next)
        }
      }
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'This media could not be opened.') })
    return () => { live = false; if (objectUrl) releaseEditorMediaUrl(objectUrl) }
  }, [getAssetBlob, previewAssetId, project?.id, videoMediaId])

  useEffect(() => {
    const asset = projectRef.current?.assets.find((item) => item.id === activeAudioAssetId)
    if (!asset) return
    let live = true
    let url: string | undefined
    void getAssetBlob(asset).then((blob) => {
      if (!live) return
      url = editorMediaUrl(blob)
      setAudioSource({ assetId: asset.id, url })
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'The audio track could not be opened.') })
    return () => { live = false; if (url) releaseEditorMediaUrl(url) }
  }, [activeAudioAssetId, getAssetBlob, musicMediaId, project?.id])

  useEffect(() => {
    let live = true
    let url: string | undefined
    const asset = projectRef.current?.assets.find((item) => item.id === clipAudioAssetId)
    if (!asset) return
    void getAssetBlob(asset).then((blob) => {
      if (!live) return
      url = editorMediaUrl(blob)
      setClipAudioSource({ assetId: asset.id, url })
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'The video audio could not be opened.') })
    return () => { live = false; if (url) releaseEditorMediaUrl(url) }
  }, [clipAudioAssetId, detachedMediaId, getAssetBlob, project?.id])

  useEffect(() => {
    let live = true
    let url: string | undefined
    const asset = projectRef.current?.assets.find((item) => item.id === outgoingAssetId)
    if (!active || !asset) return
    void getAssetBlob(asset).then((source) => {
      if (!live) return
      url = editorMediaUrl(source)
      setOutgoingSource({ assetId: asset.id, url })
    }).catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'The transition source could not be opened.') })
    return () => { live = false; if (url) releaseEditorMediaUrl(url) }
  }, [active, getAssetBlob, outgoingAssetId, outgoingMediaId, project?.id])

  const frameRate = project?.output.frameRate ?? 60
  const updatePlayhead = useCallback((seconds: number) => {
    playheadRef.current = seconds
    setPlayhead(seconds)
  }, [])
  const seek = useCallback((seconds: number) => {
    updatePlayhead(Math.min(duration, Math.max(0, timelineFrame(seconds, frameRate))))
    setSeekSequence((value) => value + 1)
  }, [duration, frameRate, updatePlayhead])

  useEffect(() => {
    const video = videoRef.current
    const audio = audioRef.current
    const current = projectRef.current
    if (!current || !video || !audio) return
    const sync = (media: HTMLMediaElement, clip: EditorClip | null, source: string | null) => {
      if (!clip || !source || media.readyState < 1) { media.pause(); return }
      const target = sourceTimeAt(clip, playheadRef.current)
      if (Math.abs(media.currentTime - target) > .001) { media.pause(); media.currentTime = target }
      if (!playing) media.pause()
    }
    sync(video, activeVideoClip?.kind === 'video' ? activeVideoClip : null, previewUrl)
    sync(audio, activeAudioClip, audioUrl)
    if (clipAudioRef.current) sync(clipAudioRef.current, detachedAudioClip, clipAudioUrl)
    if (outgoingVideoRef.current) sync(outgoingVideoRef.current, outgoingClip, outgoingUrl)
  }, [activeVideoClip, activeAudioClip, detachedAudioClip, outgoingClip, previewUrl, audioUrl, clipAudioUrl, outgoingUrl, playing, seekSequence, mediaRevision, playbackBoundary])

  useEffect(() => {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (!active || !canvas || !context || !project) return
    const frameSize = { width: frameWidth, height: frameHeight }
    let frame = 0
    let lastUpdate = 0
    let lastPaint = -Infinity
    let lastClock = performance.now()
    let playRequested = false
    let disposed = false
    let started = playheadRef.current
    const segmentEnd = Math.min(duration, ...[videoTrack, musicTrack, clipAudioTrack].flatMap((track) => track?.clips.flatMap((clip) =>
      [clip.positionSeconds, clip.positionSeconds + clipDuration(project, clip)]).filter((seconds) => seconds > started + 1e-7) ?? []))
    const paint = (clock: number) => {
      const video = videoRef.current
      const audio = audioRef.current
      const clipAudio = clipAudioRef.current
      const outgoingVideo = outgoingVideoRef.current
      const pendingTransition = outgoingClip && (!outgoingUrl || !outgoingVideo || outgoingVideo.currentSrc !== outgoingUrl || outgoingVideo.seeking || outgoingVideo.readyState < 2)
      const hasVideo = activeVideoClip?.kind === 'video'
      const hasImage = activeVideoClip?.kind === 'image'
      const pendingVideo = hasVideo && (!previewUrl || !video || video.currentSrc !== previewUrl || video.seeking || video.readyState < 2)
      const pendingImage = hasImage && (!previewUrl || !imageRef.current?.complete)
      const pendingAudio = activeAudioClip && (!audioUrl || !audio || audio.currentSrc !== audioUrl || audio.seeking || audio.readyState < 2)
      const pendingClipAudio = detachedAudioClip && (!clipAudioUrl || !clipAudio || clipAudio.currentSrc !== clipAudioUrl || clipAudio.seeking || clipAudio.readyState < 2)
      if (playing && !pendingVideo && !pendingImage && !pendingAudio && !pendingClipAudio && !pendingTransition) {
        if (!playRequested) {
          playRequested = true
          const media = [hasVideo ? video : null, activeAudioClip ? audio : null, detachedAudioClip ? clipAudio : null, outgoingClip ? outgoingVideo : null].filter((item): item is HTMLVideoElement | HTMLAudioElement => item !== null)
          void Promise.all(media.map((item) => item.play())).catch((cause: unknown) => {
            if (disposed || (cause instanceof Error && cause.name === 'AbortError')) return
            setPlaying(false)
            setError(cause instanceof Error ? cause.message : 'Preview playback failed.')
          })
        }
        if (hasVideo && video && !video.paused) started = activeVideoClip.positionSeconds + video.currentTime - activeVideoClip.sourceStartSeconds
        else if (!hasVideo) started += Math.max(0, clock - lastClock) / 1000
        started = Math.max(playheadRef.current, Math.min(segmentEnd, started))
        playheadRef.current = started
        if (clock - lastUpdate >= 65 || started >= segmentEnd) {
          lastUpdate = clock
          setPlayhead(started)
        }
        if (started >= duration) setPlaying(false)
        if (started >= segmentEnd) {
          video?.pause()
          audio?.pause()
          clipAudio?.pause()
          outgoingVideo?.pause()
          if (started < duration) setPlaybackBoundary((value) => value + 1)
          return
        }
      } else if (playing && playRequested) {
        video?.pause()
        audio?.pause()
        clipAudio?.pause()
        outgoingVideo?.pause()
        playRequested = false
      }
      lastClock = clock
      const time = playheadRef.current
      const blend = overlap ? crossfadeProgress(overlap, time) : 1
      if (outgoingVideo && outgoingClip) {
        const audible = outgoingClip.audioDetached ? outgoingVideoAudio(clipAudioTrack, outgoingClip, time) : videoTrack?.muted ? null : outgoingClip
        outgoingVideo.volume = audible ? (1 - blend) * clipGainAt(audible, project, time, previewVolume) : 0
        if (playing && !pendingTransition && Math.abs(outgoingVideo.currentTime - sourceTimeAt(outgoingClip, time)) > .15) outgoingVideo.currentTime = sourceTimeAt(outgoingClip, time)
      }
      if (video) {
        const audible = reuseVideoAudio ? embeddedAudioClip : hasVideo && !activeVideoClip.audioDetached && !videoTrack?.muted ? activeVideoClip : null
        video.volume = audible ? blend * clipGainAt(audible, project, time, previewVolume) : 0
      }
      if (clipAudio) {
        clipAudio.volume = detachedAudioClip ? clipGainAt(detachedAudioClip, project, time, previewVolume) : 0
        if (playing && !pendingClipAudio && detachedAudioClip && Math.abs(clipAudio.currentTime - sourceTimeAt(detachedAudioClip, time)) > .15) {
          clipAudio.currentTime = sourceTimeAt(detachedAudioClip, time)
        }
      }
      if (audio) {
        audio.volume = activeAudioClip ? clipGainAt(activeAudioClip, project, time, previewVolume) : 0
        if (playing && !pendingAudio && activeAudioClip && Math.abs(audio.currentTime - sourceTimeAt(activeAudioClip, time)) > .15) {
          audio.currentTime = sourceTimeAt(activeAudioClip, time)
        }
      }
      if (!pendingVideo && !pendingImage && !pendingTransition && clock - lastPaint >= 1000 / project.output.frameRate - 1) {
        lastPaint = clock
        if (canvas.width !== previewWidth || canvas.height !== previewHeight) { canvas.width = previewWidth; canvas.height = previewHeight }
        drawTimelineFrame(context, project, time, activeVideoClip, hasImage ? imageRef.current : hasVideo ? video : null, frameSize,
          outgoingClip && outgoingVideo ? { clip: outgoingClip, media: outgoingVideo, progress: blend } : undefined)
      }
      if (playing) frame = requestAnimationFrame(paint)
    }
    paint(performance.now())
    return () => { disposed = true; cancelAnimationFrame(frame) }
  }, [active, project, duration, videoTrack, musicTrack, clipAudioTrack, activeVideoClip, activeAudioClip, embeddedAudioClip, detachedAudioClip, reuseVideoAudio, outgoingClip, outgoingUrl, overlap?.start, overlap?.end, previewUrl, audioUrl, clipAudioUrl, playing, seekSequence, mediaRevision, playbackBoundary, previewVolume, frameWidth, frameHeight, previewWidth, previewHeight])

  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target
      if (event.defaultPrevented || exportProgress !== null || exportDialogOpen || !project) return
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === 's') { event.preventDefault(); saveCurrentProject(); return }
      const editorShortcuts = readEditorShortcuts()
      if (!meta && !event.altKey && !event.shiftKey && event.key.toLowerCase() === editorShortcuts.marker && !event.repeat) {
        event.preventDefault()
        addSequenceMarker()
        return
      }
      if (!meta && !event.altKey && !event.shiftKey && event.key.toLowerCase() === editorShortcuts.snapping && !event.repeat) {
        event.preventDefault()
        setSnapEnabled((value) => !value)
        return
      }
      if (meta && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return }
      if (meta && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (event.code === 'Space' && !(target instanceof HTMLButtonElement)) { event.preventDefault(); togglePlay(); return }
      if (event.key.toLowerCase() === 's' && selectedClipIds[0]) { event.preventDefault(); splitSelected(); return }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedClipIds.length) { event.preventDefault(); deleteSelected(); return }
      if (event.key === 'Home') { event.preventDefault(); seek(0); return }
      if (event.key === 'End') { event.preventDefault(); seek(duration); return }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); seek(playhead + (event.key === 'ArrowLeft' ? -1 : 1) / (project?.output.frameRate ?? 60)); return }
      if (event.key === '+' || event.key === '=') changeZoom(zoom * 1.2)
      if (event.key === '-') changeZoom(zoom / 1.2)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const seekRef = useRef<(seconds: number) => void>(() => undefined)
  useEffect(() => { seekRef.current = seek }, [seek])

  useEffect(() => {
    if (!active) return
    const handleSeek = (event: Event) => {
      const seconds = (event as CustomEvent<number>).detail
      if (Number.isFinite(seconds)) seekRef.current(seconds)
    }
    window.addEventListener('apx-editor-seek', handleSeek)
    return () => window.removeEventListener('apx-editor-seek', handleSeek)
  }, [active])

  useEffect(() => {
    const handle = (event: BeforeUnloadEvent) => { if (saveState === 'saving' || exportProgress !== null) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', handle)
    return () => window.removeEventListener('beforeunload', handle)
  }, [saveState, exportProgress])

  useEffect(() => {
    if (!active || !exportDialogOpen) return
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
  }, [active, exportDialogOpen])

  async function refreshProjects() {
    try { setProjects(await listEditorProjects()) } catch (cause) { setError(cause instanceof Error ? cause.message : 'The project list could not be refreshed.') }
  }

  function saveCurrentProject() {
    const snapshot = projectRef.current
    if (!snapshot) return
    setSaveState('saving')
    void saveEditorProject(snapshot).then(() => {
      if (projectRef.current === snapshot) setSaveState('saved')
    }).catch((cause) => {
      setSaveState('failed')
      setError(cause instanceof Error ? cause.message : 'The project could not be saved locally.')
    })
  }

  function setCurrent(next: EditorProject | null, trackHistory = false) {
    const current = projectRef.current
    if (next && current?.id === next.id && current.thumbnail && !next.thumbnail) {
      next = { ...next, thumbnail: current.thumbnail }
    }
    if (trackHistory && current && next && current.id === next.id && next !== current) {
      setPast((previous) => [...previous.slice(-49), current])
      setFuture([])
      const oldClips = new Map(current.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, clip] as const)))
      committedClips.current = new Set(next.tracks.flatMap((track) => track.clips.filter((clip) => {
        const previous = oldClips.get(clip.id)
        return !previous || clip.positionSeconds !== previous.positionSeconds
          || clip.sourceStartSeconds !== previous.sourceStartSeconds || clip.sourceEndSeconds !== previous.sourceEndSeconds
          || clip.fadeIn !== previous.fadeIn || clip.fadeOut !== previous.fadeOut
      }).map((clip) => clip.id)))
    }
    projectRef.current = next
    setProject(next)
    if (next) {
      setSaveState('saving')
      const total = projectDuration(next)
      if (playheadRef.current > total) updatePlayhead(total)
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
      if (!next) {
        if (readLastEditorProject() === id) rememberEditorProject(null)
        throw new Error('This project is no longer available.')
      }
      const view = readEditorProjectView(id)
      const total = projectDuration(next)
      pendingViewport.current = Math.min(total, view.leftSeconds)
      setZoom(view.zoom)
      setCurrent(next)
      rememberEditorProject(id)
      setPlayheadPinned(false)
      setPast([])
      setFuture([])
      setSelectedClipIds(view.selectedClipIds.filter((clipId) => next.tracks.some((track) => track.clips.some((clip) => clip.id === clipId))))
      setSelectedAssetId(next.assets.some((asset) => asset.id === view.selectedAssetId) ? view.selectedAssetId : null)
      updatePlayhead(Math.min(total, view.playhead))
      setPlaying(false)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The project could not be opened.') }
  }

  async function createProject(name: string, thumbnail?: string) {
    const next = { ...createEditorProject(name), thumbnail }
    await saveEditorProject(next)
    setNewProjectOpen(false)
    setPlayheadPinned(false)
    pendingViewport.current = 0
    setZoom(28)
    rememberEditorProject(next.id)
    setSelectedAssetId(null)
    setCurrent(next); setPast([]); setFuture([]); setSelectedClipIds([]); updatePlayhead(0)
    void refreshProjects()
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
    editProject((current) => splitClips(current, selectedClipIds, playheadRef.current))
  }

  function deleteSelected() {
    if (!selectedClipIds.length) return
    editProject((current) => removeClips(current, selectedClipIds, includeRipple))
    setSelectedClipIds([])
  }

  function duplicateSelected() {
    if (!selectedClipIds.length) return
    let next = projectRef.current
    if (!next) return
    const ids: string[] = []
    const duplicated = new Set<string>()
    for (const id of selectedClipIds) {
      if (duplicated.has(id)) continue
      const track = next.tracks.find((item) => item.clips.some((clip) => clip.id === id))
      const clip = track?.clips.find((item) => item.id === id)
      if (clip?.linkId && (clip.audioDetached || track?.kind === 'clip-audio')) {
        for (const linked of linkedClipIds(next, [id])) duplicated.add(linked)
      }
      const before = new Set(next.tracks.flatMap((item) => item.clips.map((entry) => entry.id)))
      next = duplicateClip(next, id)
      ids.push(...next.tracks.flatMap((item) => item.clips.filter((entry) => !before.has(entry.id)).map((entry) => entry.id)))
    }
    if (next !== projectRef.current) { setCurrent(next, true); setSelectedClipIds(ids) }
  }

  async function importLocalFiles(files: FileList | File[]) {
    const projectId = projectRef.current?.id
    if (!projectId) return
    for (const file of Array.from(files)) {
      try {
        const registered = desktopBridge.isAvailable ? await desktopBridge.studio.registerLocalMedia(file) : null
        if (registered && projectRef.current?.assets.some((item) => item.id === registered.id)) {
          setError(`${file.name} is already in this project.`)
          continue
        }
        const mimeType = registered?.mimeType ?? file.type
        const kind = mimeType.startsWith('video/') ? 'video' : mimeType.startsWith('audio/') ? 'audio' : mimeType.startsWith('image/') ? 'image' : null
        if (!kind) throw new Error(`${file.name} is not a supported media file.`)
        const metadata = await measureEditorMedia(registered ? localEditorMediaUrl(registered.id) : file, kind)
        if (projectRef.current?.id !== projectId) return
        const asset: EditorAsset = {
          id: registered?.id ?? createAssetId(),
          source: registered ? 'local-file' : 'imported-file',
          recordingId: null,
          name: file.name,
          kind,
          mimeType,
          sizeBytes: file.size,
          ...metadata,
          modifiedAt: new Date(file.lastModified || Date.now()).toISOString(),
          highlights: [],
        }
        if (!registered) await saveEditorAsset(asset, file)
        if (projectRef.current?.id !== projectId) return
        if (projectRef.current.assets.some((item) => item.id === asset.id)) {
          setError(`${file.name} is already in this project.`)
          continue
        }
        editProject((current) => ({ ...current, assets: [...current.assets, asset], modifiedAt: new Date().toISOString() }))
        setSelectedAssetId(asset.id)
      } catch (cause) { setError(cause instanceof Error ? cause.message : `${file.name} could not be imported.`) }
    }
  }

  async function importRecording(recording: StudioRecordingFile) {
    if (!project) return
    try {
      const exists = project.assets.some((asset) => asset.id === recording.id)
      if (exists) { setError('That recording is already in this project.'); return }
      const asset = assetFromRecording(recording)
      editProject((current) => ({ ...current, assets: [...current.assets, asset], modifiedAt: new Date().toISOString() }))
      setSelectedAssetId(asset.id)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'This APX recording could not be added to the project.') }
  }

  async function relinkSource(asset: EditorAsset, file: File) {
    const projectId = projectRef.current?.id
    if (!projectId || relinking || !desktopBridge.isAvailable) return
    setRelinking(true)
    setRelinkStatus('')
    try {
      const registered = await desktopBridge.studio.registerLocalMedia(file)
      if (!registered.mimeType.startsWith(`${asset.kind}/`)) throw new Error('Choose the original file with the same media type.')
      const verified = await measureEditorMedia(localEditorMediaUrl(registered.id), asset.kind)
      const current = projectRef.current
      if (current?.id !== projectId) return
      const next = relinkEditorAsset(current, asset.id, { ...verified, localId: registered.id, mimeType: registered.mimeType, sizeBytes: file.size })
      setCurrent(next, true)
      await saveEditorProject(next)
      if (projectRef.current?.id === projectId) {
        if (projectRef.current === next) setSaveState('saved')
        setError(null)
        setRelinkStatus(`Relinked ${asset.name}.`)
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Studio could not relink the original media.') }
    finally { setRelinking(false) }
  }

  function addAsset(assetId: string, position?: number) {
    const current = projectRef.current
    if (!current) return
    const next = addAssetClip(current, assetId, position, true)
    if (next === current) return
    const clip = next.tracks.flatMap((track) => track.clips).find((item) => !current.tracks.some((track) => track.clips.some((old) => old.id === item.id)))
    setCurrent(next, true)
    if (clip) { setSelectedClipIds([clip.id]); seek(clip.positionSeconds) }
  }

  function addHighlights() {
    const current = projectRef.current
    if (!current || !selectedHighlights.length) return
    const selection = selectedHighlights.map((selection) => {
      const [assetId, rawTime] = selection.split('|')
      return { assetId, time: Number(rawTime) }
    })
    const { project: next, clipIds } = appendHighlightRanges(current, selection, highlightDefaults)
    if (next !== current) { setCurrent(next, true); setSelectedClipIds(clipIds); setSelectedHighlights([]) }
  }

  function updateHighlight(asset: EditorAsset, time: number, patch: NonNullable<EditorAsset['highlightEdits']>[string] | null) {
    const key = String(time)
    editProject((current) => ({ ...current, assets: current.assets.map((item) => {
      if (asset.id !== item.id) return item
      const highlightEdits = { ...item.highlightEdits }
      if (patch) highlightEdits[key] = { ...highlightEdits[key], ...patch }
      else delete highlightEdits[key]
      return { ...item, highlightEdits, highlights: patch ? item.highlights : item.highlights.filter((mark) => mark !== time) }
    }) }))
    if (!patch) setSelectedHighlights((current) => current.filter((selection) => selection !== `${asset.id}|${time}`))
  }

  async function exportHighlight(asset: EditorAsset, time: number) {
    if(deferEditorExport()){setError('New exports are deferred during gameplay. Retry after the game or change Resource and Performance settings.');return}
    const range = highlightClipRange(asset, time, highlightDefaults)
    const current = projectRef.current
    if (!range || !current || exportCancelRef.current) return
    const name = asset.highlightEdits?.[String(time)]?.name || `${asset.name} highlight`
    let next = { ...createEditorProject(name, asset, true), output: { ...current.output } }
    const clip = next.tracks.find((track) => track.kind === 'video')?.clips[0]
    if (!clip) return
    for (const id of linkedClipIds(next, [clip.id])) next = updateClip(next, id, range)
    try {
      await saveEditorProject(current)
      await saveEditorProject(next)
      await openProject(next.id)
      setExportPlan(null)
      setCopyOriginal(false)
      setReplaceExportKey('')
      setExportFilename(safeExportName(name, next.output.format))
      setExportDialogOpen(true)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The highlight export could not be prepared.') }
  }

  function updateSelected(patch: Partial<EditorClip>) {
    if (!selectedClipIds[0]) return
    editProject((current) => updateClip(current, selectedClipIds[0], patch))
  }

  function updateMediaDuration(assetId: string | null, durationSeconds: number, width: number, height: number) {
    if (!assetId) return
    const current = projectRef.current
    const asset = current?.assets.find((item) => item.id === assetId)
    if (!current || !asset) return
    const measuredDuration = Number.isFinite(durationSeconds) && durationSeconds > 0 ? durationSeconds : asset.durationSeconds
    const measuredWidth = width || asset.width
    const measuredHeight = height || asset.height
    if (asset.durationSeconds === measuredDuration && asset.width === measuredWidth && asset.height === measuredHeight) return
    setCurrent({
      ...current,
      assets: current.assets.map((item) => item.id === assetId ? { ...item, durationSeconds: measuredDuration, width: measuredWidth, height: measuredHeight } : item),
      tracks: measuredDuration === null ? current.tracks : current.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => clip.assetId === assetId && clip.sourceEndSeconds === null ? { ...clip, sourceEndSeconds: measuredDuration } : clip) })),
      modifiedAt: new Date().toISOString(),
    })
  }

  function handleAssetDrop(event: DragEvent<HTMLDivElement>, track: EditorTrack) {
    event.preventDefault()
    const assetId = event.dataTransfer.getData('application/x-apx-editor-asset')
    if (!assetId || !laneScrollRef.current || track.locked || exportProgress !== null) return
    const lanes = event.currentTarget.querySelector('.apx-editor-lane-content')
    if (!lanes) return
    const rect = lanes.getBoundingClientRect()
    const at = Math.max(0, (event.clientX - rect.left) / zoom)
    const asset = project?.assets.find((item) => item.id === assetId)
    if (track.kind === 'text' || (asset && asset.kind === 'audio' && track.kind !== 'music') || (asset && asset.kind !== 'audio' && track.kind !== 'video')) return
    addAsset(assetId, at)
  }

  function changeZoom(value: number, pointerOffset?: number) {
    const scroller = laneScrollRef.current
    const next = clamp(value, minimumZoom, 240)
    if (scroller && next !== zoom) {
      const center = Math.max(0, (scroller.clientWidth - 126) / 2)
      const headOffset = playheadRef.current * zoom - scroller.scrollLeft
      const offset = pointerOffset ?? (headOffset >= 0 && headOffset <= scroller.clientWidth - 126 ? headOffset : center)
      zoomAnchor.current = { offset, time: (scroller.scrollLeft + offset) / zoom, nextZoom: next }
    } else zoomAnchor.current = null
    setZoom(next)
  }

  function scrub(event: ReactPointerEvent<HTMLDivElement>, flush = false) {
    scheduleScrub((event.clientX - event.currentTarget.getBoundingClientRect().left) / zoom, flush)
  }

  function scheduleScrub(seconds: number, flush = false) {
    const input = scrubRef.current
    input.seconds = seconds
    if (input.frame) cancelAnimationFrame(input.frame)
    if (flush) { input.frame = 0; seek(input.seconds); return }
    input.frame = requestAnimationFrame(() => { input.frame = 0; seek(input.seconds) })
  }

  function followTimelinePointer(event: ReactPointerEvent<HTMLDivElement>) {
    const press = timelineClick.current
    if (press?.pointerId === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) timelineClick.current = null
    if (!followMouse || playheadPinned || playing || exportProgress !== null || dragRef.current || event.buttons || event.pointerType !== 'mouse') return
    if (!(event.target instanceof Element) || !event.target.closest('.apx-editor-ruler, .apx-editor-lane-content')) return
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - 126
    if (offset >= 0) scheduleScrub(offset / zoom)
  }

  function pinTimelinePointer(event: ReactPointerEvent<HTMLDivElement>) {
    const press = timelineClick.current
    timelineClick.current = null
    if (!press || press.pointerId !== event.pointerId || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) return
    if (!(event.target instanceof Element) || !event.target.closest('.apx-editor-ruler, .apx-editor-lane-content')) return
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - 126
    if (offset < 0) return
    videoRef.current?.pause()
    audioRef.current?.pause()
    clipAudioRef.current?.pause()
    outgoingVideoRef.current?.pause()
    setPlaying(false)
    scheduleScrub(offset / zoom, true)
    setPlayheadPinned(true)
  }

  function selectClip(clip: EditorClip, additive: boolean) {
    setSelectedClipIds((previous) => !additive ? [clip.id]
      : previous.includes(clip.id) ? previous.filter((id) => id !== clip.id) : [...previous, clip.id])
  }

  function startClipDrag(event: ReactPointerEvent<HTMLElement>, clip: EditorClip, mode: ClipDragMode) {
    if (event.button !== 0 || !project || exportProgress !== null) return
    event.stopPropagation()
    if (event.shiftKey) { selectClip(clip, true); return }
    const isFade = mode === 'fadeIn' || mode === 'fadeOut'
    const ids = !isFade && selectedClipIds.includes(clip.id) ? selectedClipIds : [clip.id]
    if (ids !== selectedClipIds) setSelectedClipIds(ids)
    const linked = linkedClipIds(project, mode === 'move' ? ids : [clip.id])
    const lane = laneScrollRef.current
    const points = timelineSnapPoints(project, playheadRef.current, linked)
    points.push(0, ...(project.sequenceMarkers ?? []).map((marker) => marker.time))
    for (const track of project.tracks) for (const item of track.clips) {
      if (!linked.has(item.id)) points.push(item.positionSeconds, item.positionSeconds + clipDuration(project, item))
    }
    dragRef.current = {
      pointerId: event.pointerId, startX: event.clientX, latestX: event.clientX, bypassSnap: event.altKey, startScroll: lane?.scrollLeft ?? 0,
      clipId: clip.id, mode, ids, project, snapPoints: points, frame: 0, painted: new Set(),
      nodes: new Map(Array.from(lane?.querySelectorAll<HTMLElement>('[data-clip-id]') ?? [], (node) => [node.dataset.clipId!, node])),
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function projectForDrag(drag: NonNullable<typeof dragRef.current>) {
    const pixels = drag.latestX - drag.startX + (laneScrollRef.current?.scrollLeft ?? 0) - drag.startScroll
    if (Math.abs(pixels) < 3) return drag.project
    const tolerance = snapEnabled && !drag.bypassSnap ? 8 / zoom : 0
    const delta = pixels / zoom
    if (drag.mode === 'fadeIn' || drag.mode === 'fadeOut') {
      const clip = drag.project.tracks.flatMap((track) => track.clips).find((item) => item.id === drag.clipId)
      if (!clip) return drag.project
      const fade = clipEdgeFade(clip, drag.mode)
      return setClipFade(drag.project, clip.id, drag.mode, { ...fade, durationSeconds: fade.durationSeconds + (drag.mode === 'fadeIn' ? delta : -delta) })
    }
    return drag.mode === 'move'
      ? rearrangeClips(drag.project, drag.ids, delta, drag.snapPoints, tolerance)
      : trimClips(drag.project, drag.clipId, drag.mode === 'trim-start' ? 'start' : 'end', delta, drag.snapPoints, tolerance)
  }

  function clearDrag(drag: NonNullable<typeof dragRef.current>) {
    for (const node of drag.painted) {
      node.style.removeProperty('transform')
      node.style.width = `${node.dataset.width}px`
      node.style.removeProperty('--apx-preview-fade-in')
      node.style.removeProperty('--apx-preview-fade-out')
      node.classList.remove('is-dragging')
    }
    drag.painted.clear()
  }

  function moveClipDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    drag.latestX = event.clientX
    drag.bypassSnap = event.altKey
    if (drag.frame) return
    drag.frame = requestAnimationFrame(() => {
      drag.frame = 0
      const next = projectForDrag(drag)
      clearDrag(drag)
      if (next === drag.project) return
      for (const track of next.tracks) for (const clip of track.clips) {
        const node = drag.nodes.get(clip.id)
        if (!node) continue
        if (drag.mode === 'fadeIn' || drag.mode === 'fadeOut') {
          if (clip.id !== drag.clipId) continue
          const property = drag.mode === 'fadeIn' ? '--apx-preview-fade-in' : '--apx-preview-fade-out'
          node.style.setProperty(property, `${clipEdgeFade(clip, drag.mode).durationSeconds * zoom}px`)
          drag.painted.add(node)
          continue
        }
        const left = clip.positionSeconds * zoom
        const width = Math.max(3, clipDuration(next, clip) * zoom)
        const offset = left - Number(node.dataset.left)
        if (Math.abs(offset) < .01 && Math.abs(width - Number(node.dataset.width)) < .01) continue
        node.style.transform = `translateX(${offset}px)`
        node.style.width = `${width}px`
        node.classList.add('is-dragging')
        drag.painted.add(node)
      }
    })
  }

  function finishClipDrag(event: ReactPointerEvent<HTMLElement>, cancel = false) {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (drag.frame) cancelAnimationFrame(drag.frame)
    clearDrag(drag)
    drag.latestX = event.clientX
    drag.bypassSnap = event.altKey
    if (cancel || projectRef.current !== drag.project) return
    const next = projectForDrag(drag)
    if (next !== drag.project) {
      setCurrent(next, true)
      if (drag.mode === 'fadeIn' || drag.mode === 'fadeOut') setRightCollapsed(false)
    }
  }

  function togglePlay() {
    if (!duration || exportProgress !== null) return
    if (playheadRef.current >= duration && duration > 0) seek(0)
    setPlaying((value) => !value)
  }

  async function exportProject() {
    if(deferEditorExport()){setError('New exports are deferred during gameplay. Retry after the game or change Resource and Performance settings.');return}
    if (exportCancelRef.current || !exportDestination) return
    if (!project || !duration) { setError('Add media to the timeline before exporting.'); return }
    const resolutionWarning = exportResolutionWarning(project.output.width, project.output.height)
    if (!selectedOriginal && resolutionWarning) { setError(resolutionWarning); return }
    if (!selectedOriginal && !selectedOffline && (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function')) { setError('Studio project export is unavailable on this system.'); return }
    const format = project.output.format ?? 'webm'
    const preferredCodec = project.output.codec ?? 'auto'
    const supportedTypes = supportedExportMimeTypes()
    const mimeType = format === 'mp4' ? supportedMp4MimeType() : (preferredCodec === 'auto' ? supportedTypes[0] : supportedTypes.find((option) => option.codec === preferredCodec))?.mimeType ?? 'video/webm'
    if (!selectedOriginal && !selectedOffline && !mimeType) { setError('MP4 export with H.264 and Opus is unavailable on this system. Choose WebM.'); return }
    if (project.tracks.some((track) => track.clips.some((clip) => clip.transitionOut && !['fade-to-black', 'fade-from-black'].includes(clip.transitionOut.type)))) { setError('Remove the legacy transition before exporting. Studio creates crossfades from overlapping video clips.'); return }
    setError(null)
    setExportStage('Preparing export')
    setExportProgress(0)
    setExportElapsed(0)
    setOfflineStats(null)
    setRunningExportPath(exportDestination)
    setExportDetailsHidden(false)
    setCompletedExport(null)
    let output: Awaited<ReturnType<typeof desktopBridge.studio.startExport>> = null
    const controller = new AbortController()
    let processingNative = false
    setPlaying(false)
    exportCancelRef.current = () => {
      controller.abort()
      if (processingNative) void output?.abort().catch(() => undefined)
    }
    let lastProgress = -1
    const started = performance.now()
    try {
      output = await desktopBridge.studio.startExport(exportDestination, format, estimatedExportBytes, replaceExport)
      if (!output) throw new DOMException('Export cancelled', 'AbortError')
      controller.signal.throwIfAborted()
      const updateProgress = (fraction: number) => {
        const progress = Math.min(100, Math.floor(fraction * 100))
        if (lastProgress === progress) return
        lastProgress = progress
        setExportProgress(progress)
        setExportElapsed((performance.now() - started) / 1000)
      }
      let usedOffline = false
      if (selectedOriginal) {
        setExportStage('Copying original recording')
        await copyOriginalExport(await getAssetBlob(selectedOriginal), selectedOriginal.sizeBytes, controller.signal, output.write, updateProgress)
      } else if (selectedOffline) {
        setExportStage('Preparing offline cut render')
        const nativeOutput = output
        const totalFrames = offlineFrameCount(selectedOffline)
        const statsTimer = window.setInterval(() => {
          void nativeOutput.offlineProgress().then((stats) => {
            if (!stats || controller.signal.aborted) return
            setExportStage(`Offline rendering · ${stats.encoder}${stats.gpuResident ? ' · GPU frames' : stats.cudaDecode ? ' · CUDA decode' : ''}`)
            setOfflineStats({ ...stats, totalFrames, frameRate: selectedOffline.frameRate })
            updateProgress(stats.frames / totalFrames)
          }).catch(() => undefined)
        }, 350)
        processingNative = true
        try {
          const titles = await renderOfflineTitles(project, selectedOffline, controller.signal)
          controller.signal.throwIfAborted()
          usedOffline = await nativeOutput.renderOffline(selectedOffline, titles)
          if (usedOffline) updateProgress(1)
        } finally {
          processingNative = false
          window.clearInterval(statsTimer)
        }
      }
      if (!selectedOriginal && !usedOffline) {
        if (!mimeType || typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') {
          throw new Error('The source did not qualify for offline rendering, and Studio could not start the regular renderer.')
        }
        setExportStage('Rendering timeline')
        await renderEditorExport({
          project,
          getBlob: getAssetBlob,
          signal: controller.signal,
          recorder: { mimeType, videoBitsPerSecond: exportVideoBitrate(project), audioBitsPerSecond: 128_000 },
          onChunk: output.write,
          onProgress: (seconds) => updateProgress(seconds / duration),
        })
      }
      controller.signal.throwIfAborted()
      if (format === 'mp4' && offlineAvailable && !selectedOriginal && !usedOffline) {
        setExportStage('Finalizing H.264 / AAC MP4')
        processingNative = true
        try {
          await output.finalizeMp4()
        } finally {
          processingNative = false
        }
      }
      controller.signal.throwIfAborted()
      setExportStage('Checking exported video')
      const { url, size } = await output.seal(format === 'webm' && !selectedOriginal)
      await validateVideoFile(url, duration, project.output, controller.signal)
      controller.signal.throwIfAborted()
      setExportStage('Saving verified export')
      await output.publish(exportPreferences.notify, exportPreferences.openFolder, exportPreferences.sound)
      setCompletedExport({ path: exportDestination, size, duration, elapsed: (performance.now() - started) / 1000, action: output.action })
      output = null
      setExportStage('Export complete')
    } catch (cause) {
      if (output) await output.abort().catch(() => undefined)
      const cancelled = controller.signal.aborted || (cause instanceof DOMException && cause.name === 'AbortError')
      if (!cancelled) {
        setError(cause instanceof Error ? cause.message : 'The project export failed.')
        if (exportPreferences.notifyFailure) void desktopBridge.studio.notifyExportFailed().catch(() => undefined)
      }
      setExportStage(cancelled ? 'Export cancelled' : 'Export failed')
    } finally {
      exportCancelRef.current = null
      setExportProgress(null)
    }
  }

  async function chooseExportFolder() {
    setExportPickerOpen(true)
    try {
      const folder = await desktopBridge.studio.exportFolder(exportFolder, true)
      if (folder) setExportFolder(folder)
    } catch (cause) {
      setExportPlanError(cause instanceof Error ? cause.message : 'Could not open the export folder picker.')
    } finally {
      setExportPickerOpen(false)
    }
  }

  if (loading) return <div className="grid h-full place-items-center bg-background/75 text-xs text-muted" role="status">Loading Studio projects…</div>

  if (!project) return <>
    <ProjectBrowser projects={projects} initialProject={initialProject} error={error} onClearError={() => setError(null)} onOpen={openProject} onNew={() => setNewProjectOpen(true)} onDuplicate={async (id) => { const source = await readEditorProject(id); if (!source) return; const next = duplicateProject(source); await saveEditorProject(next); await refreshProjects() }} onDelete={(id) => void deleteProjectById(id)} onBack={onBack} />
    {active && newProjectOpen ? <NewProjectDialog onCreate={createProject} onClose={() => setNewProjectOpen(false)} /> : null}
  </>

  const selectedGroup = linkedClipIds(project, selectedClipIds)
  const selectedKinds = new Set(project.tracks.flatMap((track) => track.clips.filter((clip) => selectedGroup.has(clip.id)).map((clip) => clip.kind)))
  const canLinkSelection = selectedKinds.has('video') && selectedKinds.has('audio')
  const longest = Math.max(30, safeDuration)
  const timelineWidth = Math.max(900, Math.ceil(timelineViewport.widthSeconds * zoom), Math.ceil(longest * zoom))
  const assetForClip = (clip: EditorClip) => project.assets.find((asset) => asset.id === clip.assetId)
  const selectedProjectAsset = project.assets.find((asset) => asset.id === selectedAssetId)
  function addSequenceMarker() {
    editProject((current) => {
      const time = timelineFrame(playheadRef.current, current.output.frameRate)
      return { ...current, sequenceMarkers: [...(current.sequenceMarkers ?? []),
        { id: crypto.randomUUID(), time, name: 'Sequence marker', color: '#38bdf8' }] }
    })
  }

  const timelineHighlights = [...new Set(timelineSnapPoints(project, -1, new Set()).filter((time) => time >= 0))].sort((a, b) => a - b)
  const previousHighlight = timelineHighlights.findLast((time) => time < playhead - .01)
  const nextHighlight = timelineHighlights.find((time) => time > playhead + .01)
  const rightSelectedAsset = selectedClip ? assetForClip(selectedClip) ?? null : null
  const supportedCodecs = supportedExportMimeTypes()
  const outputSizeChoices = project.output.aspectRatio === '9:16' ? [[1080, 1920], [720, 1280], [2160, 3840]] : project.output.aspectRatio === '1:1' ? [[1080, 1080], [720, 720], [2160, 2160]] : [[1920, 1080], [2560, 1440], [3840, 2160]]
  const estimatedExportSizeMb = estimatedExportBytes / 1_000_000
  const offlineFps = offlineStats && offlineStats.elapsed > 0 ? offlineStats.frames / offlineStats.elapsed : 0
  const exportResolutionIssue = exportResolutionWarning(project.output.width, project.output.height)
  const rulerStep = Math.max(1, Math.ceil(80 / zoom))
  const rulerStart = Math.max(0, Math.floor(timelineViewport.leftSeconds / rulerStep) * rulerStep - rulerStep)
  const rulerEnd = Math.min(longest, timelineViewport.leftSeconds + timelineViewport.widthSeconds + rulerStep)
  const rulerTickCount = Math.max(1, Math.ceil((rulerEnd - rulerStart) / rulerStep) + 1)

  return <div key={project.id} className="apx-studio-editor apx-editor-project-enter flex h-full min-h-0 flex-col overflow-hidden text-ink" style={{ '--editor-left-width': leftCollapsed ? '36px' : `${leftWidth}px`, '--editor-right-width': rightCollapsed ? '36px' : `${rightWidth}px`, '--editor-timeline-height': timelineHeight ? `${timelineHeight}px` : '34%' } as React.CSSProperties}>
    <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-card/75 px-2.5">
      <button type="button" className="apx-studio-tool-button" disabled={exportProgress !== null} onClick={() => { const current = projectRef.current; if (!current) return; const leftSeconds = (laneScrollRef.current?.scrollLeft ?? 0) / zoom; saveEditorProjectView(current.id, { zoom, leftSeconds, playhead: playheadRef.current, selectedClipIds, selectedAssetId }); void saveEditorProject(current).then(refreshProjects).then(() => { projectRef.current = null; rememberEditorProject(null); setProject(null); setPlaying(false) }).catch((cause) => setError(cause instanceof Error ? cause.message : 'The project could not be saved before leaving.')) }} aria-label="Return to project list"><ChevronLeft size={14} />Projects</button>
      <button type="button" className="apx-editor-mobile-panel-button" aria-pressed={mobilePanel === 'media'} onClick={() => setMobilePanel((value) => value === 'media' ? null : 'media')}>Media</button>
      <button type="button" className="apx-editor-mobile-panel-button" aria-pressed={mobilePanel === 'properties'} onClick={() => setMobilePanel((value) => value === 'properties' ? null : 'properties')}>Properties</button>
      <div className="mx-1 h-5 w-px bg-line" />
      <AttachEvidence module="Studio" read={()=>({kind:'Editor project',at:Date.parse(project.modifiedAt),lines:[label(project.name),'Export at selection · '+(exportProgress!==null?'in progress':completedExport?'completed':exportStage==='Export failed'?'failed':'unavailable')]})}/><input aria-label="Project name" value={project.name} maxLength={80} onChange={(event) => editProject((current) => withProjectName(current, event.target.value))} className="apx-editor-name min-w-0 max-w-64 flex-1" />
      <span className={`hidden items-center gap-1 text-[0.625rem] sm:flex ${saveState === 'failed' ? 'text-amber-300' : 'text-muted'}`} role="status">{saveState === 'saving' ? <><span className="apx-editor-saving-dot" />Saving…</> : saveState === 'failed' ? 'Save failed' : 'Saved locally'}</span>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" className="apx-studio-icon-button" disabled={!past.length || exportProgress !== null} onClick={undo} aria-label="Undo" title="Undo · Ctrl/Cmd+Z"><Undo2 size={14} /></button>
        <button type="button" className="apx-studio-icon-button" disabled={!future.length || exportProgress !== null} onClick={redo} aria-label="Redo" title="Redo · Ctrl/Cmd+Shift+Z"><Redo2 size={14} /></button>
        <button type="button" className="apx-studio-primary-button apx-editor-export" disabled={!duration} onClick={() => {
          if (exportProgress !== null) { setExportDetailsHidden((hidden) => !hidden); return }
          setExportPlan(null)
          setCopyOriginal(false)
          setReplaceExportKey('')
          setExportFilename(safeExportName(project.name))
          setExportDialogOpen(true)
        }}><Film size={13} />{exportProgress === null ? 'Export' : `${Math.round(exportProgress)}%`}</button>
      </div>
    </header>

    <div className="apx-editor-main min-h-0 flex-1" style={{ gridTemplateColumns: 'var(--editor-left-width) 5px minmax(0,1fr) 5px var(--editor-right-width)' }}>
      <aside className={`apx-editor-panel apx-editor-media ${leftCollapsed ? 'is-collapsed' : ''} ${mobilePanel === 'media' ? 'is-mobile-open' : ''}`} aria-label="Media and highlights">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-2.5"><h2 className="text-[0.625rem] font-semibold uppercase tracking-[.15em] text-muted">Media</h2><div className="flex gap-1"><button type="button" className="apx-studio-icon-button h-6 w-6" aria-label="Collapse media panel" onClick={() => setLeftCollapsed((value) => !value)}><ChevronLeft size={12} /></button><label className="apx-studio-icon-button h-6 w-6 cursor-pointer" title="Import local media"><Plus size={12} /><input className="sr-only" type="file" multiple accept="video/*,audio/*,image/*" onChange={(event) => { if (event.target.files) void importLocalFiles(event.target.files); event.currentTarget.value = '' }} /></label></div></div>
        {!leftCollapsed ? <div className="flex min-h-0 flex-1 flex-col">
          <label className="relative m-2"><Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted" /><input className="apx-editor-input w-full pl-7" placeholder="Search project media" aria-label="Search project media" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <div className="flex gap-1 px-2 pb-2">{(['all', 'video', 'audio', 'image'] as const).map((kind) => <button type="button" key={kind} aria-pressed={assetKind === kind} className={`apx-editor-filter ${assetKind === kind ? 'is-active' : ''}`} onClick={() => setAssetKind(kind)}>{kind === 'all' ? 'All' : kind}</button>)}</div>
          <label className="sr-only" htmlFor="apx-studio-media-sort">Sort project media</label><select id="apx-studio-media-sort" className="apx-editor-select mx-2 mb-2 w-[calc(100%-1rem)]" value={assetSort} onChange={(event) => setAssetSort(event.target.value as typeof assetSort)}><option value="recent">Recently added</option><option value="name">Name · A to Z</option><option value="type">Media type</option></select>
          <div className="min-h-0 flex-1 space-y-1.5 overflow-auto px-2 pb-3" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (event.dataTransfer.files.length) void importLocalFiles(event.dataTransfer.files) }}>
            {visibleAssets.length ? visibleAssets.map((asset) => <div key={asset.id} onClick={() => setSelectedAssetId(asset.id)} className={selectedAssetId === asset.id ? 'rounded-sm outline outline-1 outline-accent/55' : ''}><MediaAssetCard asset={asset} getBlob={getAssetBlob} onAdd={() => addAsset(asset.id)} /></div>) : <div className="px-2 py-5 text-center"><ImagePlus size={17} className="mx-auto text-muted" /><p className="mt-2 text-[0.625rem] text-muted">No media in this project.</p><p className="mt-1 text-[0.5625rem] text-muted">Import files or add an APX recording.</p></div>}
            {recordings.length ? <details className="mt-3 border-t border-line pt-2"><summary className="cursor-pointer text-[0.5625rem] font-semibold uppercase tracking-[.12em] text-muted">APX recordings</summary><div className="mt-2 space-y-1">{recordings.map((recording) => <button type="button" key={recording.id} className="flex w-full items-center gap-2 border border-line bg-card/75 p-2 text-left hover:border-accent/35 disabled:cursor-not-allowed disabled:opacity-45" onClick={() => void importRecording(recording)}><FileVideo2 size={13} className="shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate text-[0.5625rem]">{recording.name}</span><Plus size={12} /></button>)}</div></details> : null}
          {selectedProjectAsset && (selectedProjectAsset.highlights.length > 0 || Boolean(selectedProjectAsset.unavailableHighlights?.length)) ? <section className="mt-3 space-y-2 border-t border-line pt-2">
            <div className="flex flex-wrap items-center gap-2 text-[0.625rem]">
              <button type="button" aria-expanded={showHighlights} onClick={() => setShowHighlights((value) => !value)}>Highlights · {selectedProjectAsset.highlights.length}</button>
              <button type="button" disabled={previousHighlight === undefined} onClick={() => seek(previousHighlight!)}>Previous</button>
              <button type="button" disabled={nextHighlight === undefined} onClick={() => seek(nextHighlight!)}>Next</button>
              {showHighlights && selectedHighlights.length > 0 && <button type="button" className="text-accent" onClick={addHighlights}>Add selected to montage</button>}
            </div>
            {showHighlights && <div className="space-y-2">
              {selectedProjectAsset.highlights.map((time, index) => {
                const asset = selectedProjectAsset
                const key = `${asset.id}|${time}`
                const marker = asset.eventMarkers?.find((event) => event.recordingTimestampSeconds === time)
                const label = marker?.eventType === 'manual_highlight' ? 'Manual marker' : marker?.eventType.replaceAll('_', ' ') ?? 'Highlight'
                const changes = asset.highlightEdits?.[String(time)]
                const clip = videoTrack?.clips.find((entry) => entry.assetId === asset.id && time >= entry.sourceStartSeconds &&
                  time < (entry.sourceEndSeconds ?? asset.durationSeconds ?? Infinity))
                return <div className="space-y-1 rounded border border-line p-2 text-[0.625rem]" key={`${key}-${index}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="checkbox" aria-label={`Select highlight at ${formatTime(time)}`} checked={selectedHighlights.includes(key)}
                      onChange={(event) => setSelectedHighlights((values) => event.target.checked ? [...values, key] : values.filter((value) => value !== key))} />
                    <button type="button" disabled={!clip} onClick={() => clip && seek(clip.positionSeconds + time - clip.sourceStartSeconds)}>{formatTime(time)}</button>
                    <button type="button" disabled={exportProgress !== null} onClick={() => void exportHighlight(asset, time)}>Export</button>
                    <button type="button" aria-label={`Delete highlight at ${formatTime(time)}`} onClick={() => updateHighlight(asset, time, null)}><Trash2 size={12} /></button>
                  </div>
                  <input className="w-full" aria-label={`Name of highlight at ${formatTime(time)}`} defaultValue={changes?.name ?? label} maxLength={60}
                    onBlur={(event) => { const name = event.target.value.trim(); if (name !== (changes?.name ?? label)) updateHighlight(asset, time, { name }) }} />
                  <div className="grid grid-cols-2 gap-1 text-muted">{(['before', 'after'] as const).map((edge) => <label key={edge}>
                    {edge === 'before' ? 'Seconds before' : 'Seconds after'}
                    <input key={changes?.[edge] ?? highlightDefaults[edge]} type="number" min={edge === 'before' ? 0 : 0.1} max={300} className="w-full"
                      defaultValue={changes?.[edge] ?? highlightDefaults[edge]}
                      onBlur={(event) => {
                        if (!event.target.value.trim()) return
                        const value = Math.min(300, Math.max(edge === 'before' ? 0 : .1, Number(event.target.value)))
                        if (Number.isFinite(value) && value !== (changes?.[edge] ?? highlightDefaults[edge])) updateHighlight(asset, time, { [edge]: value })
                      }} />
                  </label>)}</div>
                </div>
              })}
              {selectedProjectAsset.unavailableHighlights?.map((time) => <p className="text-xs text-muted" key={time}>{formatTime(time)} · Outside recovered footage</p>)}
            </div>}
          </section> : null}
          {selectedProjectAsset && desktopBridge.isAvailable && <div className="mt-3 space-y-1 border-t border-line pt-2">
            <label className="apx-editor-small-button inline-flex cursor-pointer">
              {relinking ? 'Checking source…' : 'Relink original file'}
              <input type="file" className="sr-only" aria-label="Relink original file" accept={`${selectedProjectAsset.kind}/*`} disabled={relinking}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  if (file) void relinkSource(selectedProjectAsset, file)
                  event.currentTarget.value = ''
                }} />
            </label>
            {relinkStatus && <p role="status" className="text-xs text-muted">{relinkStatus}</p>}
          </div>}
          {selectedProjectAsset && active && desktopBridge.isAvailable && selectedProjectAsset.hasAudio !== false &&
            (selectedProjectAsset.kind === 'video' || selectedProjectAsset.kind === 'audio') &&
            Boolean(selectedProjectAsset.durationSeconds) && (selectedProjectAsset.source === 'local-file' || selectedProjectAsset.offlineLocalMedia) &&
            <AudioStreamDetails key={selectedProjectAsset.id} asset={selectedProjectAsset} />}
          </div>
        </div> : null}
      </aside>
      <EditorSplitter label="Resize media panel" onResize={(delta) => setLeftWidth((value) => clamp(value + delta, 170, 360))} />

      <section className="apx-editor-center min-w-0" aria-label="Video preview">
        <div className="apx-editor-preview-wrap">
          <div className={`apx-editor-preview-stage ${fitPreview ? 'is-fit' : 'is-native-scale'}`}
            tabIndex={fitPreview ? undefined : 0} aria-label={fitPreview ? undefined : 'Scrollable video preview'}>
            {activeVideoClip?.kind === 'image' && previewUrl ? <img crossOrigin="anonymous" ref={imageRef} src={previewUrl} onLoad={() => setMediaRevision((value) => value + 1)} alt="" aria-hidden="true" className="apx-editor-media-source" /> : null}
            <video crossOrigin="anonymous" ref={videoRef} src={activeVideoClip?.kind === 'video' ? previewUrl ?? undefined : undefined} playsInline preload="auto"
              onError={() => { if (previewUrl) { setPlaying(false); setError('Studio could not open this clip. Check that the original file is still in its import location.')}}}
              onLoadedMetadata={(event) => { updateMediaDuration(activeVideoClip?.assetId ?? null, event.currentTarget.duration, event.currentTarget.videoWidth, event.currentTarget.videoHeight); setMediaRevision((value) => value + 1) }}
              onLoadedData={() => setMediaRevision((value) => value + 1)}
              onSeeked={() => { if (!playing) setMediaRevision((value) => value + 1) }}
              onEnded={() => { if (playing && activeVideoClip) updatePlayhead(Math.min(duration, activeVideoClip.positionSeconds + clipDuration(project, activeVideoClip))) }}
              className="apx-editor-media-source" aria-hidden="true" />
            <video crossOrigin="anonymous" ref={outgoingVideoRef} src={outgoingUrl ?? undefined} playsInline preload="auto"
              onLoadedData={() => setMediaRevision((value) => value + 1)} onSeeked={() => setMediaRevision((value) => value + 1)}
              className="apx-editor-media-source" aria-hidden="true" />
            <canvas ref={canvasRef} className="apx-editor-preview-canvas" role="img" aria-label="Composited video preview"
              style={fitPreview ? undefined : { width: previewWidth, height: previewHeight }} />
            {!activeVideoClip ? <div className="apx-editor-preview-empty"><Clapperboard size={20} /><span>Select a clip or move the playhead to media.</span></div> : activeVideoClip.kind === 'video' && !previewUrl ? <div className="apx-editor-preview-empty"><Clapperboard size={20} /><span>Loading preview…</span></div> : null}
          </div>
          <audio crossOrigin="anonymous" ref={clipAudioRef} src={clipAudioUrl ?? undefined} preload="auto"
            onLoadedData={() => setMediaRevision((value) => value + 1)} onSeeked={() => setMediaRevision((value) => value + 1)} />
          <audio crossOrigin="anonymous" ref={audioRef} src={audioUrl ?? undefined} preload="auto" onLoadedMetadata={() => setMediaRevision((value) => value + 1)}
            onError={() => { if (audioUrl) { setPlaying(false); setError('Studio could not open this audio. Check that the original file is still in its import location.') } }} />
          <div className="apx-editor-preview-controls">
            <div className="flex items-center gap-1"><button className="apx-studio-icon-button" aria-label="Jump to start" onClick={() => seek(0)}><ChevronLeft size={13} /></button><button className="apx-studio-icon-button" aria-label="Previous frame" onClick={() => seek(playhead - 1 / project.output.frameRate)}><Scissors size={13} className="rotate-180" /></button><button className="apx-studio-icon-button apx-editor-play" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>{playing ? <Pause size={14} /> : <Play size={14} />}</button><button className="apx-studio-icon-button" aria-label="Next frame" onClick={() => seek(playhead + 1 / project.output.frameRate)}><Scissors size={13} /></button><button className="apx-studio-icon-button" aria-label="Jump to end" onClick={() => seek(duration)}><ChevronLeft size={13} className="rotate-180" /></button></div>
            <span className="font-mono text-[0.625rem] tabular-nums text-ink">{formatTimecode(playhead, project.output.frameRate)} <span className="text-muted">/</span> {formatTimecode(duration, project.output.frameRate)}</span>
            <label className="flex items-center gap-1.5 text-muted" title="Preview volume"><Volume2 size={13} /><input className="apx-editor-volume" aria-label="Preview volume" type="range" min="0" max="1" step=".05" value={previewVolume} onChange={(event) => setPreviewVolume(Number(event.target.value))} /></label>
            <select className="apx-editor-select" aria-label="Preview scale" value={previewScale} title={`Preview · ${previewWidth} × ${previewHeight}`}
              onChange={(event) => setPreviewScale(event.target.value as typeof previewScale)}>
              <option value="native">Native · {sourceWidth} × {sourceHeight}</option>
              <option value="fit">Fit preview</option>
              <option value="half">50% scale</option>
              <option value="quarter">25% scale</option>
              <option value="project">Project framing</option>
            </select>
          </div>
        </div>
        {exportProgress !== null && !exportDetailsHidden ? <div className="flex shrink-0 items-center gap-2 border-y border-line bg-accent-muted px-3 py-2">
          <div className="min-w-0 flex-1">
            <progress className="block h-1.5 w-full accent-[var(--accent)]" max={100} value={exportProgress} aria-label="Timeline rendered" />
            <p className="mt-1 text-[0.625rem]">{exportStage} · {exportPercent}% · {formatTime(exportElapsed)} elapsed
              {exportStage === 'Rendering timeline' && exportProgress >= 5 && exportProgress < 100 ? ` · ~${formatTime(exportElapsed * (100 - exportProgress) / exportProgress)} left to render` : ''}
            </p>
            {offlineStats && offlineFps > 0 ? <p className="text-[0.625rem] text-muted">
              {offlineStats.frames}/{offlineStats.totalFrames} frames · {offlineFps.toFixed(1)} fps · {(offlineFps / offlineStats.frameRate).toFixed(2)}× real time
              {offlineStats.frames < offlineStats.totalFrames ? ` · ~${formatTime((offlineStats.totalFrames - offlineStats.frames) / offlineFps)} left to render` : ''}
            </p> : null}
            <p className="truncate text-[0.625rem] text-muted" title={runningExportPath}>{runningExportPath}</p>
          </div>
          <button type="button" className="apx-editor-small-button" onClick={() => setExportDetailsHidden(true)}>Hide</button>
          <button type="button" className="apx-editor-small-button" disabled={exportStage === 'Saving verified export'} onClick={() => exportCancelRef.current?.()} aria-label="Cancel export"><Pause size={12} />Cancel</button>
        </div> : exportProgress === null && exportStage && !completedExport ? <div role={exportStage === 'Export failed' ? 'alert' : 'status'} className="shrink-0 border-y border-line px-3 py-1.5 text-[0.5625rem] text-muted">{exportStage}</div> : null}
      </section>

      <EditorSplitter label="Resize properties panel" onResize={(delta) => setRightWidth((value) => clamp(value - delta, 220, 380))} />
      <aside className={`apx-editor-panel apx-editor-properties ${rightCollapsed ? 'is-collapsed' : ''} ${mobilePanel === 'properties' ? 'is-mobile-open' : ''}`} aria-label="Properties">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-line px-2.5"><h2 className="text-[0.625rem] font-semibold uppercase tracking-[.15em] text-muted">{selectedClip ? 'Clip properties' : 'Project settings'}</h2><button type="button" className="apx-studio-icon-button h-6 w-6" aria-label="Collapse properties panel" onClick={() => setRightCollapsed((value) => !value)}><ChevronLeft size={12} className="rotate-180" /></button></div>
        {!rightCollapsed ? selectedClip ? <ClipProperties clip={selectedClip} asset={rightSelectedAsset} duration={clipDuration(project, selectedClip)} onChange={updateSelected} onFadeChange={(edge, fade) => editProject((current) => setClipFade(current, selectedClip.id, edge, fade))} /> : <ProjectProperties project={project} onChange={(patch) => editProject((current) => ({ ...current, output: { ...current.output, ...patch }, modifiedAt: new Date().toISOString() }))} /> : null}
      </aside>
    </div>
    <section className="apx-editor-timeline" aria-label="Multitrack timeline">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-line px-2">
        <button type="button" className="apx-studio-icon-button" title="Split selected clip at playhead · S" aria-label="Split selected clip at playhead" disabled={!selectedClipIds.length || exportProgress !== null} onClick={splitSelected}><Scissors size={13} /></button>
        <button type="button" className="apx-studio-icon-button" title="Duplicate selected" aria-label="Duplicate selected clips" disabled={!selectedClipIds.length} onClick={duplicateSelected}><Copy size={13} /></button>
        <button type="button" className="apx-studio-icon-button" title={includeRipple ? 'Ripple delete enabled' : 'Remove selected clip'} aria-label="Delete selected clips" disabled={!selectedClipIds.length} onClick={deleteSelected}><Trash2 size={13} /></button>
        <button type="button" className="apx-studio-icon-button" aria-label="Link or unlink selected video and audio clips"
          title="Shift-select video and audio to link their edits" disabled={!canLinkSelection || exportProgress !== null}
          onClick={() => editProject((current) => toggleClipLink(current, selectedClipIds))}><Link2 size={13} /></button>
        <label className="ml-1 flex items-center gap-1 text-[0.5625rem] text-muted"><input type="checkbox" checked={includeRipple} onChange={(event) => setIncludeRipple(event.target.checked)} />Ripple</label>
        <span className="mx-1 h-4 w-px bg-line" />
        <button type="button" className="apx-studio-icon-button" aria-label="Add title" title="Add title overlay" onClick={() => editProject((current) => addTextClip(current, playhead))}><Type size={13} /></button>
        <button type="button" className="apx-studio-icon-button" aria-label="Add a video clip" title="Add video clip from project media" disabled={!project.assets.some((asset) => asset.kind === 'video' || asset.kind === 'image')} onClick={() => { const asset = project.assets.find((item) => item.kind === 'video' || item.kind === 'image'); if (asset) addAsset(asset.id) }}><Plus size={13} /></button>
        <button type="button" className="apx-studio-tool-button" title={`Add a sequence marker (${readEditorShortcuts().marker.toUpperCase()})`} onClick={addSequenceMarker}>Add marker</button>
        <button type="button" title="Previous sequence marker" className="apx-studio-tool-button" onClick={() => {
          const marker = [...(project.sequenceMarkers ?? [])].sort((a, b) => b.time - a.time).find(({ time }) => time < playhead - .01)
          if (marker) seek(marker.time)
        }}>‹</button>
        <button type="button" title="Next sequence marker" className="apx-studio-tool-button" onClick={() => {
          const marker = [...(project.sequenceMarkers ?? [])].sort((a, b) => a.time - b.time).find(({ time }) => time > playhead + .01)
          if (marker) seek(marker.time)
        }}>›</button>
        <details className="relative z-10"><summary>Sequence markers</summary><div className="absolute z-20 max-h-64 w-72 space-y-2 overflow-auto rounded-lg border border-line bg-card p-3">
          {(project.sequenceMarkers ?? []).map((marker) => <div className="flex items-center gap-1" key={marker.id}>
            <button type="button" onClick={() => seek(marker.time)}>{formatTime(marker.time)}</button>
            <input aria-label="Marker name" className="min-w-0 flex-1" maxLength={64} defaultValue={marker.name} onBlur={(event) => {
              const name = event.target.value.trim() || 'Sequence marker'
              if (name !== marker.name) editProject((current) => ({ ...current, sequenceMarkers: current.sequenceMarkers?.map((item) => item.id === marker.id ? { ...item, name } : item) }))
            }} />
            <input aria-label="Marker color" type="color" value={marker.color} onChange={(event) => {
              const color = event.target.value
              editProject((current) => ({ ...current, sequenceMarkers: current.sequenceMarkers?.map((item) => item.id === marker.id ? { ...item, color } : item) }))
            }} />
            <button type="button" aria-label={`Delete ${marker.name}`} onClick={() => editProject((current) => ({
              ...current, sequenceMarkers: current.sequenceMarkers?.filter((item) => item.id !== marker.id),
            }))}><Trash2 size={12} /></button>
          </div>)}
          {!project.sequenceMarkers?.length && <p>No sequence markers.</p>}
        </div></details>
        <button type="button" className="apx-studio-tool-button ml-auto" title="Toggle snapping. Hold Alt while dragging to bypass." aria-pressed={snapEnabled} onClick={() => setSnapEnabled((value) => !value)}>Snap {snapEnabled ? "on" : "off"}</button>
        <button type="button" className="apx-studio-icon-button apx-editor-follow-mouse" aria-pressed={followMouse}
          aria-label={playheadPinned ? 'Resume follow mouse' : 'Follow mouse'}
          title={playheadPinned ? 'Resume following the mouse' : 'Move the playhead with the mouse while paused. Left-click to pin it.'} onClick={() => {
          if (playheadPinned) { setPlayheadPinned(false); return }
          const next = !followMouse
          setFollowMouse(next)
          try { localStorage.setItem('apx-editor-follow-mouse', next ? 'on' : 'off') } catch { /* The toggle still applies to this session. */ }
        }}>{playheadPinned ? <Pin size={15} aria-hidden="true" /> : <MousePointer2 size={15} aria-hidden="true" />}</button>
        <button type="button" className="apx-studio-icon-button ml-2" aria-label="Zoom timeline out" onClick={() => changeZoom(zoom / 1.5)}>−</button><input aria-label="Timeline zoom" className="apx-editor-zoom" type="range" min={Math.log(minimumZoom)} max={Math.log(240)} step=".01" value={Math.log(zoom)} onChange={(event) => changeZoom(Math.exp(Number(event.target.value)))} /><button type="button" className="apx-studio-icon-button" aria-label="Zoom timeline in" onClick={() => changeZoom(zoom * 1.5)}>+</button>
        <button type="button" className="apx-studio-icon-button ml-1" aria-label="Resize timeline" title="Drag the timeline edge to resize" onPointerDown={(event) => { event.preventDefault(); const startY = event.clientY; const startHeight = event.currentTarget.closest('.apx-editor-timeline')?.getBoundingClientRect().height ?? 270; const move = (moveEvent: PointerEvent) => setTimelineHeight(clamp(startHeight + startY - moveEvent.clientY, 170, 520)); const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }; window.addEventListener('pointermove', move); window.addEventListener('pointerup', up, { once: true }) }}><Grid2X2 size={12} /></button>
      </div>
      <div className="apx-editor-timeline-scroller" ref={laneScrollRef}>
        <div className="apx-editor-timeline-content" style={{ width: timelineWidth + 126 }} onPointerMove={followTimelinePointer}
          onPointerDownCapture={(event) => {
            cancelAnimationFrame(scrubRef.current.frame)
            scrubRef.current.frame = 0
            timelineClick.current = followMouse && exportProgress === null && event.button === 0 && event.pointerType === 'mouse'
              && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey
              ? { pointerId: event.pointerId, x: event.clientX, y: event.clientY } : null
          }}
          onPointerUp={pinTimelinePointer} onPointerCancel={() => { timelineClick.current = null }}>
          <div className="apx-editor-timeline-ruler-row"><div className="apx-editor-track-label">TIME</div><div className="apx-editor-ruler" onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); setPlaying(false); scrub(event, true) }} onPointerMove={(event) => { if (event.buttons & 1) scrub(event) }} onPointerUp={(event) => scrub(event, true)} onPointerCancel={() => { cancelAnimationFrame(scrubRef.current.frame); scrubRef.current.frame = 0 }}>
            {Array.from({ length: rulerTickCount }, (_, index) => { const time = rulerStart + index * rulerStep; return <div key={time} className="apx-editor-ruler-tick" style={{ left: time * zoom }}><span>{formatTime(time)}</span></div> })}
            {timelineHighlights.filter((time) => time >= rulerStart && time <= rulerStart + rulerTickCount * rulerStep).map((time) =>
              <span key={time} className="pointer-events-none absolute bottom-0 h-2 w-1 rounded-sm bg-amber-400" style={{ left: time * zoom }} title={`Highlight at ${formatTime(time)}`} />)}
            {(project.sequenceMarkers ?? []).map((marker) => <button key={marker.id} type="button" title={marker.name}
              aria-label={`Seek to ${marker.name}`} className="absolute bottom-0 h-2.5 w-2 rounded-sm"
              style={{ left: marker.time * zoom, backgroundColor: marker.color }} onPointerDown={(event) => event.stopPropagation()}
              onClick={() => seek(marker.time)} />)}
          </div></div>
          <div className="apx-editor-track-lanes" onPointerMove={(event) => { if (dragRef.current) moveClipDrag(event) }} onPointerUp={(event) => { if (dragRef.current) finishClipDrag(event) }} onPointerCancel={(event) => finishClipDrag(event, true)} onLostPointerCapture={(event) => finishClipDrag(event, true)}>
            {project.tracks.map((track) => <TrackLane active={active} key={track.id} project={project} track={track} zoom={zoom} durationWidth={timelineWidth} visibleFromSeconds={timelineViewport.leftSeconds - 10} visibleToSeconds={timelineViewport.leftSeconds + timelineViewport.widthSeconds + 10} selectedClipIds={selectedGroup} getBlob={getAssetBlob} onSelect={selectClip} onStartDrag={startClipDrag} onDrop={(event) => handleAssetDrop(event, track)} onToggle={(patch) => editProject((current) => updateTrack(current, track.id, patch))} />)}
            <div className="apx-editor-playhead" style={{ left: 126 + playhead * zoom }} aria-label={`Playhead at ${formatTimecode(playhead, project.output.frameRate)}`} />
          </div>
        </div>
      </div>
    </section>
    {error ? <div className="apx-editor-toast" role="alert"><span>{error}</span><button type="button" onClick={() => setError(null)} aria-label="Dismiss error"><Trash2 size={12} /></button></div> : null}
    {exportDialogOpen && exportProgress === null ? <div className="fixed inset-0 z-[120] grid place-items-center bg-black/75 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setExportDialogOpen(false) }}>
      <section ref={exportDialogRef} role="dialog" aria-modal="true" aria-labelledby="apx-editor-export-title" className="max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-card p-4">
        <header className="mb-4 flex items-start justify-between gap-3"><div><p className="text-[0.5625rem] font-semibold uppercase tracking-[.16em] text-accent">APX Studio</p><h2 id="apx-editor-export-title" className="mt-1 text-sm font-semibold">Export video</h2><p className="mt-1 text-[0.625rem] text-muted">Choose settings and a destination for this export.</p></div><button type="button" className="apx-editor-small-button" aria-label="Close export settings" onClick={() => setExportDialogOpen(false)}>×</button></header>
        <div className="space-y-3">
          <label className="apx-editor-property-label">File name<input className="apx-editor-input mt-1 w-full" value={exportFilename.replace(/\.(webm|mp4)$/i, '')} onChange={(event) => setExportFilename(event.target.value)} autoFocus /></label>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1 text-[0.625rem]"><p className="text-muted">Destination folder</p><p className="break-all">{exportFolder || 'Choose a folder'}</p></div>
            <button type="button" className="apx-editor-small-button" disabled={exportPickerOpen} onClick={() => void chooseExportFolder()}>Browse…</button>
          </div>
          <div className="rounded-md border border-line p-2 text-[0.625rem]">
            <p className="text-muted">Output path</p>
            <p className="break-all" aria-live="polite">{exportPlanError || exportDestination || 'Checking destination…'}</p>
          </div>
          <label className="flex items-center gap-1.5 text-[0.625rem]">
            <input type="checkbox" checked={replaceExport} onChange={(event) => setReplaceExportKey(event.target.checked ? requestedExportPath : '')} />
            Confirm replacement of a verified export with this name
          </label>
          <label className="apx-editor-property-label">File format<select className="apx-editor-select mt-1 w-full" value={project.output.format ?? 'webm'}
            onChange={(event) => {
              const format = event.target.value as 'mp4' | 'webm'
              editProject((current) => ({ ...current, output: { ...current.output, format }, modifiedAt: new Date().toISOString() }))
            }}>
            <option value="webm">WebM</option><option value="mp4" disabled={!supportedMp4MimeType()}>MP4 · H.264 + {offlineAvailable ? 'AAC' : 'Opus'}{supportedMp4MimeType() ? '' : ' (unavailable)'}</option>
          </select></label>
          {originalAsset ? <label className="flex items-center gap-1.5 text-[0.625rem]">
            <input type="checkbox" checked={copyOriginal} onChange={(event) => setCopyOriginal(event.target.checked)} />
            Original quality · keep the source frame rate and codecs
          </label> : null}
          {offlinePlan && !selectedOriginal ? <label className="flex items-center gap-1.5 text-[0.625rem]">
            <input type="checkbox" checked={useOfflineExport} onChange={(event) => setUseOfflineExport(event.target.checked)} />
            Offline rendering · H.264 / AAC
          </label> : null}
          {offlineMp4Plan && exportFormat !== 'mp4' ? <button type="button" className="apx-editor-small-button"
            onClick={() => editProject((current) => ({ ...current, output: { ...current.output, format: 'mp4' }, modifiedAt: new Date().toISOString() }))}>
            Use faster MP4 export
          </button> : null}
          {checkingOriginalSources ? <p role="status" className="text-[0.625rem] text-muted">Verifying an original recording for offline export…</p> : null}
          {offlineAvailable && !checkingOriginalSources && !offlineMp4Plan && !selectedOriginal ? <p className="text-[0.625rem] text-muted">
            Studio will render this timeline at playback speed because its sources or edits need the regular renderer.
          </p> : null}
          <div className="grid grid-cols-2 gap-2">
            <label className="apx-editor-property-label">Aspect ratio<select className="apx-editor-select mt-1 w-full" value={project.output.aspectRatio} onChange={(event) => { const ratio = event.target.value as EditorProject['output']['aspectRatio']; const dimensions = ratio === '9:16' ? [1080, 1920] : ratio === '1:1' ? [1080, 1080] : ratio === 'custom' ? [project.output.width, project.output.height] : [1920, 1080]; editProject((current) => ({ ...current, output: { ...current.output, aspectRatio: ratio, width: dimensions[0], height: dimensions[1] }, modifiedAt: new Date().toISOString() })) }}><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option><option value="custom">Custom dimensions</option></select></label>
            {project.output.aspectRatio === 'custom' ? <><label className="apx-editor-property-label">Width<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.width} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, width: normalizeOutputDimension(Number(event.target.value)) }, modifiedAt: new Date().toISOString() }))} /></label><label className="apx-editor-property-label">Height<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.height} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, height: normalizeOutputDimension(Number(event.target.value)) }, modifiedAt: new Date().toISOString() }))} /></label></> : <label className="apx-editor-property-label">Resolution<select className="apx-editor-select mt-1 w-full" value={`${project.output.width}x${project.output.height}`} onChange={(event) => { const [width, height] = event.target.value.split('x').map(Number); editProject((current) => ({ ...current, output: { ...current.output, width, height }, modifiedAt: new Date().toISOString() })) }}>{outputSizeChoices.map(([width, height]) => <option key={`${width}x${height}`} value={`${width}x${height}`}>{width} × {height}</option>)}</select></label>}
            <label className="apx-editor-property-label">Frame rate<select className="apx-editor-select mt-1 w-full" disabled={Boolean(selectedOriginal)} value={project.output.frameRate} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, frameRate: Number(event.target.value) as 30 | 60 }, modifiedAt: new Date().toISOString() }))}><option value="30">30 FPS</option><option value="60">60 FPS</option></select></label>
            <label className="apx-editor-property-label">Quality<select className="apx-editor-select mt-1 w-full" disabled={Boolean(selectedOriginal)} value={project.output.quality ?? 'balanced'} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, quality: event.target.value as NonNullable<EditorProject['output']['quality']> }, modifiedAt: new Date().toISOString() }))}><option value="compact">Smaller file</option><option value="balanced">Balanced</option><option value="high">High quality</option></select></label>
            {project.output.format !== 'mp4' ? <label className="apx-editor-property-label">Codec<select className="apx-editor-select mt-1 w-full" disabled={Boolean(selectedOriginal)} value={project.output.codec ?? 'auto'} onChange={(event) => editProject((current) => ({ ...current, output: { ...current.output, codec: event.target.value as NonNullable<EditorProject['output']['codec']> }, modifiedAt: new Date().toISOString() }))}><option value="auto">Auto · WebM</option>{supportedCodecs.map((codec) => <option key={codec.codec} value={codec.codec}>{codec.label} · WebM</option>)}</select></label> : null}
          </div>
          <div className="border border-line bg-background/75 p-3 text-[0.625rem] text-muted"><div className="flex justify-between gap-2"><span>Approx. size</span><span className="text-ink">~{estimatedExportSizeMb < 1000 ? `${estimatedExportSizeMb.toFixed(0)} MB` : `${(estimatedExportSizeMb / 1000).toFixed(1)} GB`}</span></div><p className="mt-2 text-[0.5625rem] leading-4 text-muted">Choose a save location before rendering. Use a new filename to protect existing files.</p>{exportResolutionIssue ? <p className="mt-2 text-[0.5625rem] leading-4 text-ink">{exportResolutionIssue}</p> : null}</div>
        </div>
        <fieldset className="mt-3 grid grid-cols-2 gap-2 text-[0.625rem]">
          <legend className="mb-1 text-muted">Export preferences</legend>
          {([
            ['remember', 'Remember this destination'],
            ['increment', 'Keep both when a filename is taken'],
            ['notify', 'Notify when export completes'],
            ['notifyFailure', 'Notify when export fails'],
            ['openFolder', 'Open destination after export'],
            ['sound', 'Play completion sound'],
          ] as const).map(([key, label]) => <label key={key} className="flex items-center gap-1.5">
            <input type="checkbox" checked={exportPreferences[key]} onChange={(event) => setExportPreferences((previous) => ({ ...previous, [key]: event.target.checked }))} />
            {label}
          </label>)}
        </fieldset>
        <footer className="mt-4 flex justify-end gap-2"><button type="button" className="apx-editor-small-button" onClick={() => setExportDialogOpen(false)}>Cancel</button><button type="button" className="apx-studio-primary-button" disabled={!exportDestination || (!selectedOriginal && Boolean(exportResolutionIssue)) || exportPickerOpen || checkingOriginalSources} onClick={() => { setExportDialogOpen(false); void exportProject() }}><Film size={12} />Start Export</button></footer>
      </section>
    </div> : null}
    {active && completedExport ? <div className="fixed inset-0 z-[120] grid place-items-center bg-black/75 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="apx-export-complete" className="w-full max-w-lg rounded-xl border border-line bg-card p-4">
        <h2 id="apx-export-complete" className="text-sm font-semibold">That's a wrap.</h2>
        <p className="mt-1 text-xs text-muted">Your moments are ready.</p>
        <p className="mt-3 break-all text-xs">{completedExport.path}</p>
        <p className="mt-1 text-xs text-muted">{(completedExport.size / 1_000_000).toFixed(1)} MB · {formatTime(completedExport.duration)} video · {completedExport.elapsed.toFixed(1)} s export time</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="apx-editor-small-button" onClick={() => void completedExport.action('play').catch((cause) => setError(cause.message))}>Play video</button>
          <button type="button" className="apx-editor-small-button" onClick={() => void completedExport.action('folder').catch((cause) => setError(cause.message))}>Open file location</button>
          <button type="button" className="apx-editor-small-button" onClick={() => void navigator.clipboard.writeText(completedExport.path).catch((cause) => setError(cause.message))}>Copy file path</button>
          <button type="button" className="apx-studio-primary-button" onClick={() => setCompletedExport(null)}>Return to editing</button>
        </div>
      </section>
    </div> : null}
    <button type="button" className="apx-editor-mobile-back" onClick={onBack}><ChevronLeft size={13} />Studio</button>
    <div className="sr-only" aria-live="polite">{saveState === 'saving' ? 'Saving project' : saveState === 'saved' ? 'Project saved locally' : 'Project save failed'}</div>
  </div>
}

function AudioStreamDetails({ asset }: { asset: EditorAsset }) {
  const [open, setOpen] = useState(false)
  const source = asset.offlineLocalMedia?.id ?? asset.id
  return <details className="mt-3 space-y-2 border-t border-line pt-2 text-[0.625rem]" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">Source audio streams</summary>
    {open && asset.durationSeconds !== null && <EditorAudioStreams source={source} duration={asset.durationSeconds} />}
  </details>
}

function TrackLane({ active, project, track, zoom, durationWidth, visibleFromSeconds, visibleToSeconds, selectedClipIds, getBlob, onSelect, onStartDrag, onDrop, onToggle }: { active:boolean; project: EditorProject; track: EditorTrack; zoom: number; durationWidth: number; visibleFromSeconds: number; visibleToSeconds: number; selectedClipIds: Set<string>; getBlob: (asset: EditorAsset) => Promise<EditorMedia>; onSelect: (clip: EditorClip, additive: boolean) => void; onStartDrag: (event: ReactPointerEvent<HTMLElement>, clip: EditorClip, mode: ClipDragMode) => void; onDrop: (event: DragEvent<HTMLDivElement>) => void; onToggle: (patch: Partial<Pick<EditorTrack, 'visible' | 'muted' | 'locked'>>) => void }) {
  const audioLane = track.kind === 'music' || track.kind === 'clip-audio'
  const Icon = track.kind === 'text' ? Type : audioLane ? Music2 : FileVideo2
  const gridStepSeconds = 10
  const gridStartSeconds = Math.max(0, Math.floor(visibleFromSeconds / gridStepSeconds) * gridStepSeconds)
  const gridCount = Math.max(1, Math.ceil((visibleToSeconds - gridStartSeconds) / gridStepSeconds) + 1)
  const clipsInViewport = clipsInTimelineWindow(project, track.id, visibleFromSeconds, visibleToSeconds)
  return <div className="apx-editor-track-row" onDragOver={(event) => event.preventDefault()} onDrop={onDrop}>
    <div className="apx-editor-track-label"><div className="flex min-w-0 items-center gap-1.5"><Icon size={12} className="shrink-0 text-muted" /><span className="truncate">{track.name}</span></div><div className="flex items-center gap-0.5"><button type="button" className="apx-editor-track-tool" aria-label={`${track.visible ? 'Hide' : 'Show'} ${track.name}`} onClick={() => onToggle({ visible: !track.visible })}><span className={!track.visible ? 'opacity-40' : ''}>◉</span></button><button type="button" className="apx-editor-track-tool" aria-label={`${track.muted ? 'Unmute' : 'Mute'} ${track.name}`} onClick={() => onToggle({ muted: !track.muted })}>{track.muted ? <VolumeX size={10} /> : <Volume2 size={10} />}</button><button type="button" className="apx-editor-track-tool" aria-label={`${track.locked ? 'Unlock' : 'Lock'} ${track.name}`} onClick={() => onToggle({ locked: !track.locked })}>{track.locked ? <Lock size={10} /> : <Unlock size={10} />}</button></div></div>
    <div className={`apx-editor-lane-content ${track.kind === 'text' ? 'is-text-lane' : audioLane ? 'is-audio-lane' : 'is-video-lane'}`} style={{ width: durationWidth }} onClick={(event) => { if ((event.target as HTMLElement).closest('.apx-editor-clip')) return; const rect = event.currentTarget.getBoundingClientRect(); window.dispatchEvent(new CustomEvent('apx-editor-seek', { detail: (event.clientX - rect.left) / zoom })) }}>
      {Array.from({ length: gridCount }, (_, index) => { const time = gridStartSeconds + index * gridStepSeconds; return <span className="apx-editor-grid-line" key={time} style={{ left: time * zoom }} /> })}
      {clipsInViewport.map((clip) => {
        const clipLength = clipDuration(project, clip)
        const asset = project.assets.find((item) => item.id === clip.assetId)
        const selected = selectedClipIds.has(clip.id)
        const left = clip.positionSeconds * zoom
        const width = Math.max(3, clipLength * zoom)
        const crossfade = track.kind === 'video' && timelineCrossfade(project, track, clip, clip.positionSeconds)
        return <div key={clip.id} className={`apx-editor-clip ${track.kind === 'text' ? 'is-text' : audioLane ? 'is-music' : 'is-video'} ${selected ? 'is-selected' : ''} ${track.locked ? 'is-locked' : ''} ${width < 24 ? 'is-narrow' : ''}`} style={{ left, width }} data-clip-id={clip.id} data-left={left} data-width={width} role="button" aria-pressed={selected} tabIndex={0} aria-label={`${asset?.name ?? clip.textStyle?.text ?? 'Timeline clip'}, ${formatTime(clip.positionSeconds)}, duration ${formatTime(clipLength)}`} onPointerDown={(event) => onStartDrag(event, clip, 'move')} onClick={(event) => { event.stopPropagation(); if (event.detail === 0) onSelect(clip, event.shiftKey) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onSelect(clip, event.shiftKey) } }}>
          {active && asset && !audioLane && (asset.kind === 'video' || asset.kind === 'image') ? <TimelineClipPreview asset={asset} sourceStartSeconds={clip.sourceStartSeconds} sourceEndSeconds={clip.sourceEndSeconds} duration={clipLength} getBlob={getBlob} /> : null}
          {active && asset && audioLane ? <TimelineAudioWaveform asset={asset} getBlob={getBlob} start={clip.sourceStartSeconds} duration={clipLength} pixels={width} /> : null}
          {crossfade && <span className="apx-editor-crossfade-band" style={{ width: (crossfade.end - crossfade.start) * zoom }}
            aria-label={`Crossfade ${(crossfade.end - crossfade.start).toFixed(2)} seconds`} title={`Crossfade · ${(crossfade.end - crossfade.start).toFixed(2)} s`} />}
          {clip.kind !== 'text' ? <span className="apx-editor-clip-content"><span className="truncate">{asset?.name ?? clip.kind}</span><span className="apx-editor-clip-time">{formatTime(clip.sourceStartSeconds)} – {formatTime(clip.sourceEndSeconds ?? asset?.durationSeconds ?? 0)}</span></span> : <span className="apx-editor-clip-content"><Type size={11} />{clip.textStyle?.text ?? 'Text overlay'}</span>}
          {!track.locked && clip.kind !== 'text' ? <><span className="apx-editor-trim-handle is-start" role="presentation" onPointerDown={(event) => onStartDrag(event, clip, 'trim-start')} /><span className="apx-editor-trim-handle is-end" role="presentation" onPointerDown={(event) => onStartDrag(event, clip, 'trim-end')} /></> : null}
          {clip.linkId ? <Link2 size={10} className="pointer-events-none absolute right-1 top-0.5 text-current opacity-80" aria-label="Linked clip" /> : null}
          {(['fadeIn', 'fadeOut'] as const).map((edge) => {
            const fade = clipEdgeFade(clip, edge)
            const incoming = edge === 'fadeIn'
            const curve = fadePaths[fade.curve][edge]
            const edgeClass = incoming ? 'is-start' : 'is-end'
            const label = incoming ? 'Fade in' : 'Fade out'
            return <span key={edge}>
              <svg aria-hidden="true" className={`apx-editor-fade-band ${edgeClass}`} viewBox="0 0 100 100" preserveAspectRatio="none" style={{ '--apx-fade-width': `${Math.min(clipLength, fade.durationSeconds) * zoom}px` } as React.CSSProperties}>
                <path d={`M0 0 L${curve} L100 0 Z`} fill="black" fillOpacity=".35" />
                <path d={`M${curve}`} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              </svg>
              {!track.locked && width >= 24 ? <button type="button" className={`apx-editor-fade-handle ${edgeClass}`} aria-label={`${label} handle`}
                title={`Drag to set ${label.toLowerCase()}. Choose the curve in Properties.`}
                onPointerDown={(event) => onStartDrag(event, clip, edge)}
                onClick={(event) => { event.stopPropagation(); if (!event.detail) onSelect(clip, false) }}
                onKeyDown={(event) => event.stopPropagation()} /> : null}
            </span>
          })}
        </div>
      })}
    </div>
  </div>
}

function ClipFadeControls({ clip, duration, onFadeChange }: { clip: EditorClip; duration: number; onFadeChange: (edge: EditorFadeEdge, fade: EditorFade) => void }) {
  return <fieldset className="grid gap-2 border-y border-line py-2">
    <legend className="pr-2 text-xs font-medium text-ink">Clip fades</legend>
    {(['fadeIn', 'fadeOut'] as const).map((edge) => {
      const fade = clipEdgeFade(clip, edge)
      const label = edge === 'fadeIn' ? 'Fade in' : 'Fade out'
      return <div key={edge} className="grid gap-2">
        <label className="apx-editor-property-label">{label} · {Math.min(duration, fade.durationSeconds).toFixed(2)}s
          <input className="apx-editor-range" type="range" min="0" max={Math.max(.001, duration)} step=".01"
            value={Math.min(duration, fade.durationSeconds)} onChange={(event) => onFadeChange(edge, { ...fade, durationSeconds: Number(event.target.value) })} />
        </label>
        <label className="apx-editor-property-label">{label} curve
          <select className="apx-editor-select mt-1 w-full" value={fade.curve} disabled={!fade.durationSeconds}
            onChange={(event) => onFadeChange(edge, { ...fade, curve: event.target.value as EditorFadeCurve })}>
            {fadeCurves.map(({ id, label: name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>
    })}
  </fieldset>
}

function ClipProperties({ clip, asset, duration, onChange, onFadeChange }: { clip: EditorClip; asset: EditorAsset | null; duration: number; onChange: (patch: Partial<EditorClip>) => void; onFadeChange: (edge: EditorFadeEdge, fade: EditorFade) => void }) {
  if (clip.kind === 'text' && clip.textStyle) return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <label className="apx-editor-property-label">Text<input className="apx-editor-input mt-1 w-full" value={clip.textStyle.text} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, text: event.target.value } })} /></label>
    <label className="apx-editor-property-label">Font<select className="apx-editor-select mt-1 w-full" value={clip.textStyle.fontFamily} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, fontFamily: event.target.value } })}><option>Arial</option><option>Georgia</option><option>Impact</option><option>Verdana</option><option>Trebuchet MS</option></select></label>
    <label className="apx-editor-property-label">Font size · {clip.textStyle.fontSize}px<input className="apx-editor-range" type="range" min="20" max="120" value={clip.textStyle.fontSize} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, fontSize: Number(event.target.value) } })} /></label>
    <label className="apx-editor-property-label">Color<input className="mt-1 h-8 w-full cursor-pointer rounded border border-line bg-card/75" type="color" value={clip.textStyle.color} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, color: event.target.value } })} /></label>
    <label className="apx-editor-property-label">Alignment<select className="apx-editor-select mt-1 w-full" value={clip.textStyle.align} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, align: event.target.value as 'left' | 'center' | 'right' } })}><option>left</option><option>center</option><option>right</option></select></label>
    <div className="grid grid-cols-2 gap-2"><label className="apx-editor-property-label">Position X<input className="apx-editor-input mt-1 w-full" type="number" min="0" max="100" value={clip.textStyle.x} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, x: clamp(Number(event.target.value), 0, 100) } })} /></label><label className="apx-editor-property-label">Position Y<input className="apx-editor-input mt-1 w-full" type="number" min="0" max="100" value={clip.textStyle.y} onChange={(event) => onChange({ textStyle: { ...clip.textStyle!, y: clamp(Number(event.target.value), 0, 100) } })} /></label></div>
    <label className="apx-editor-property-label">Start · {clip.positionSeconds.toFixed(2)}s<input className="apx-editor-input mt-1 w-full" type="number" min="0" step=".1" value={clip.positionSeconds.toFixed(1)} onChange={(event) => onChange({ positionSeconds: Math.max(0, Number(event.target.value)) })} /></label>
    <label className="apx-editor-property-label">Duration<input className="apx-editor-input mt-1 w-full" type="number" min=".1" step=".1" value={((clip.sourceEndSeconds ?? 0) - clip.sourceStartSeconds).toFixed(1)} onChange={(event) => onChange({ sourceEndSeconds: clip.sourceStartSeconds + Math.max(.1, Number(event.target.value)) })} /></label>
    <ClipFadeControls clip={clip} duration={duration} onFadeChange={onFadeChange} />
  </div>
  return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <div className="border-b border-line pb-3"><p className="text-[0.5625rem] uppercase tracking-[.14em] text-muted">{clip.kind} clip</p><p className="mt-1 break-words text-[0.625rem] font-medium text-ink">{asset?.name ?? 'Missing source media'}</p>{asset?.durationSeconds !== null && asset?.durationSeconds !== undefined ? <p className="mt-1 text-[0.5625rem] text-muted">Source · {formatTime(asset.durationSeconds)} {asset.width && asset.height ? `· ${asset.width}×${asset.height}` : ''}</p> : null}</div>
    <label className="apx-editor-property-label">Timeline position<input className="apx-editor-input mt-1 w-full" type="number" min="0" step=".1" value={clip.positionSeconds.toFixed(1)} onChange={(event) => onChange({ positionSeconds: Math.max(0, Number(event.target.value)) })} /></label>
    {clip.kind !== 'image' ? <><label className="apx-editor-property-label">Source in<input className="apx-editor-input mt-1 w-full" type="number" min="0" max={clip.sourceEndSeconds ?? asset?.durationSeconds ?? undefined} step=".1" value={clip.sourceStartSeconds.toFixed(1)} onChange={(event) => onChange({ sourceStartSeconds: Math.max(0, Math.min(Number(event.target.value), (clip.sourceEndSeconds ?? asset?.durationSeconds ?? Number.MAX_SAFE_INTEGER) - .1)) })} /></label><label className="apx-editor-property-label">Source out<input className="apx-editor-input mt-1 w-full" type="number" min={clip.sourceStartSeconds + .1} max={asset?.durationSeconds ?? undefined} step=".1" value={(clip.sourceEndSeconds ?? asset?.durationSeconds ?? 0).toFixed(1)} onChange={(event) => onChange({ sourceEndSeconds: Math.max(clip.sourceStartSeconds + .1, Number(event.target.value)) })} /></label></> : null}
    {clip.kind === 'video' || clip.kind === 'image' ? <div className="space-y-3 border-y border-line py-3">
      <p className="text-[0.5625rem] font-semibold uppercase tracking-[.14em] text-muted">Framing</p>
      <label className="apx-editor-property-label">Fit<select className="apx-editor-select mt-1 w-full" value={clip.fitMode ?? 'contain'} onChange={(event) => onChange({ fitMode: event.target.value as 'contain' | 'cover' })}><option value="contain">Fit · show full image</option><option value="cover">Fill · crop edges</option></select></label>
      <label className="apx-editor-property-label">Scale · {clip.scalePercent ?? 100}%<input className="apx-editor-range" type="range" min="10" max="300" step="1" value={clip.scalePercent ?? 100} onChange={(event) => onChange({ scalePercent: Number(event.target.value) })} /></label>
      <div className="grid grid-cols-2 gap-2"><label className="apx-editor-property-label">Position X · {clip.offsetXPercent ?? 0}%<input className="apx-editor-range" type="range" min="-100" max="100" step="1" value={clip.offsetXPercent ?? 0} onChange={(event) => onChange({ offsetXPercent: Number(event.target.value) })} /></label><label className="apx-editor-property-label">Position Y · {clip.offsetYPercent ?? 0}%<input className="apx-editor-range" type="range" min="-100" max="100" step="1" value={clip.offsetYPercent ?? 0} onChange={(event) => onChange({ offsetYPercent: Number(event.target.value) })} /></label></div>
      <label className="apx-editor-property-label">Rotation · {clip.rotationDegrees ?? 0}°<input className="apx-editor-range" type="range" min="-180" max="180" step="1" value={clip.rotationDegrees ?? 0} onChange={(event) => onChange({ rotationDegrees: Number(event.target.value) })} /></label>
      <label className="apx-editor-property-label">Opacity · {clip.opacityPercent ?? 100}%<input className="apx-editor-range" type="range" min="0" max="100" step="1" value={clip.opacityPercent ?? 100} onChange={(event) => onChange({ opacityPercent: Number(event.target.value) })} /></label>
    </div> : null}
    {clip.kind !== 'image' ? <><label className="apx-editor-property-label">Volume · {Math.round(clip.volume * 100)}%<input className="apx-editor-range" type="range" min="0" max="1" step=".01" value={clip.volume} onChange={(event) => onChange({ volume: Number(event.target.value) })} /></label>{clip.kind === 'video' ? <><label className="apx-editor-property-label">Audio fade in · {(clip.audioFadeInSeconds ?? 0).toFixed(1)}s<input className="apx-editor-range" type="range" min="0" max="4" step=".1" value={clip.audioFadeInSeconds ?? 0} onChange={(event) => onChange({ audioFadeInSeconds: Number(event.target.value) })} /></label><label className="apx-editor-property-label">Audio fade out · {(clip.audioFadeOutSeconds ?? 0).toFixed(1)}s<input className="apx-editor-range" type="range" min="0" max="4" step=".1" value={clip.audioFadeOutSeconds ?? 0} onChange={(event) => onChange({ audioFadeOutSeconds: Number(event.target.value) })} /></label></> : null}</> : null}
    <ClipFadeControls clip={clip} duration={duration} onFadeChange={onFadeChange} />
    {clip.transitionOut && (clip.transitionOut.type === 'crossfade' || clip.transitionOut.type === 'dissolve') ? <button type="button" className="apx-editor-small-button" onClick={() => onChange({ transitionOut: undefined })}>Remove unsupported transition</button> : null}
    {clip.kind !== 'image' ? <label className="flex items-center gap-2 text-[0.625rem] text-muted"><input type="checkbox" checked={clip.muted} onChange={(event) => onChange({ muted: event.target.checked })} />Mute clip audio</label> : null}
    <p className="text-[0.5625rem] leading-4 text-muted">Original media is referenced by this project and remains unchanged.</p>
  </div>
}

function ProjectProperties({ project, onChange }: { project: EditorProject; onChange: (patch: Partial<EditorProject['output']>) => void }) {
  const sizes = project.output.aspectRatio === '9:16' ? [[1080, 1920], [720, 1280], [2160, 3840]] : project.output.aspectRatio === '1:1' ? [[1080, 1080], [720, 720], [2160, 2160]] : [[1920, 1080], [2560, 1440], [3840, 2160]]
  return <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
    <label className="apx-editor-property-label">Aspect ratio<select className="apx-editor-select mt-1 w-full" value={project.output.aspectRatio} onChange={(event) => { const ratio = event.target.value as EditorProject['output']['aspectRatio']; const dimensions = ratio === '9:16' ? [1080, 1920] : ratio === '1:1' ? [1080, 1080] : ratio === 'custom' ? [project.output.width, project.output.height] : [1920, 1080]; onChange({ aspectRatio: ratio, width: dimensions[0], height: dimensions[1] }) }}><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option><option value="custom">Custom dimensions</option></select></label>
    {project.output.aspectRatio === 'custom' ? <div className="grid grid-cols-2 gap-2"><label className="apx-editor-property-label">Width<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.width} onChange={(event) => onChange({ width: normalizeOutputDimension(Number(event.target.value)) })} /></label><label className="apx-editor-property-label">Height<input className="apx-editor-input mt-1 w-full" type="number" min="320" max="7680" step="2" value={project.output.height} onChange={(event) => onChange({ height: normalizeOutputDimension(Number(event.target.value)) })} /></label></div> : <label className="apx-editor-property-label">Resolution<select className="apx-editor-select mt-1 w-full" value={`${project.output.width}x${project.output.height}`} onChange={(event) => { const [width, height] = event.target.value.split('x').map(Number); onChange({ width, height }) }}>{sizes.map(([width, height]) => <option key={`${width}x${height}`} value={`${width}x${height}`}>{width} × {height}</option>)}</select></label>}
    <label className="apx-editor-property-label">Frame rate<select className="apx-editor-select mt-1 w-full" value={project.output.frameRate} onChange={(event) => onChange({ frameRate: Number(event.target.value) as 30 | 60 })}><option value="30">30 FPS</option><option value="60">60 FPS</option></select></label>
    <div className="border-t border-line pt-3"><p className="text-[0.5625rem] uppercase tracking-[.14em] text-muted">Project</p><p className="mt-2 text-[0.625rem] text-ink">{project.tracks.reduce((count, track) => count + track.clips.length, 0)} clips</p><p className="mt-1 text-[0.625rem] text-muted">{project.assets.length} source files · {formatTime(projectDuration(project))}</p></div>
    <div className="rounded border border-line bg-surface/70 p-2 text-[0.5625rem] leading-4 text-muted">Compatible timelines can render offline as MP4. Export settings show the available options for your timeline.</div>
  </div>
}

function ProjectBrowser({ projects, initialProject, error, onClearError, onOpen, onNew, onDuplicate, onDelete, onBack }: { projects: EditorProjectSummary[]; initialProject: EditorProject | null; error: string | null; onClearError: () => void; onOpen: (id: string) => void; onNew: () => void; onDuplicate: (id: string) => void; onDelete: (id: string) => void; onBack: () => void }) {
  return <section className="apx-editor-project-browser h-full min-h-0 overflow-auto bg-background/75 p-4 sm:p-6" aria-label="Studio projects">
    <header className="mx-auto flex max-w-5xl items-center justify-between gap-3 border-b border-line pb-4"><div><p className="text-[0.5625rem] font-semibold uppercase tracking-[.18em] text-accent">APX Studio</p><h1 className="mt-1 text-lg font-semibold">Video projects</h1><p className="mt-1 text-[0.625rem] text-muted">Saved locally in APX Desktop.</p></div><div className="flex gap-2"><button type="button" className="apx-studio-tool-button" onClick={onBack}><ChevronLeft size={13} />Studio</button><button type="button" className="apx-studio-primary-button" onClick={onNew}><Plus size={14} />New project</button></div></header>
    {error ? <div role="alert" className="mx-auto mt-4 max-w-5xl border border-rose-500/25 bg-rose-500/10 p-3 text-xs text-ink">{error}<button type="button" className="ml-3 underline" onClick={onClearError}>Dismiss</button></div> : null}
    <div className="mx-auto mt-4 grid max-w-5xl grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">{projects.map((item) => <article key={item.id} className="border border-line bg-card p-3"><button type="button" className="flex w-full items-center gap-3 text-left" onClick={() => onOpen(item.id)}><span className="grid h-14 w-20 shrink-0 place-items-center overflow-hidden rounded border border-line bg-background/80 text-muted">{item.thumbnail ? <img src={item.thumbnail} alt="" className="size-full object-cover" /> : <Clapperboard size={22} />}</span><span className="min-w-0 flex-1"><span className="block truncate text-xs font-semibold">{item.name}</span><span className="mt-1 block text-[0.5625rem] text-muted">{item.clipCount} clips · {formatTime(item.durationSeconds)}</span><span className="mt-1 block text-[0.5625rem] text-muted">Saved {new Date(item.modifiedAt).toLocaleString()}</span></span></button><div className="mt-3 flex justify-end gap-1"><button type="button" className="apx-editor-small-button" onClick={() => onDuplicate(item.id)} aria-label={`Duplicate ${item.name}`}><Copy size={12} /></button><button type="button" className="apx-editor-small-button" onClick={() => onDelete(item.id)} aria-label={`Delete ${item.name}`}><Trash2 size={12} /></button></div></article>)}
      {!projects.length ? <div className="col-span-full grid min-h-52 place-items-center border border-dashed border-line text-center"><div><Film size={22} className="mx-auto text-muted" /><p className="mt-2 text-xs text-ink">No projects yet</p><p className="mt-1 text-[0.625rem] text-muted">Open a recording from the Library or start a new project.</p><button type="button" className="apx-studio-primary-button mt-3" onClick={onNew}><Plus size={13} />Create project</button></div></div> : null}
      {initialProject && !projects.some((item) => item.id === initialProject.id) ? <article className="border border-line bg-card p-3"><button type="button" className="w-full text-left" onClick={() => onOpen(initialProject.id)}><span className="text-xs font-medium">{initialProject.name}</span><span className="mt-1 block text-[0.5625rem] text-muted">Recently opened project</span></button></article> : null}
    </div>
  </section>
}

function readPanel(name: 'left' | 'right' | 'timeline', fallback: number) {
  try {
    const values = JSON.parse(localStorage.getItem('apx-studio-editor-layout-v1') ?? '{}') as Record<string, unknown>
    const value = Number(values[name])
    return Number.isFinite(value) && value > 0 ? clamp(value, name === 'right' ? 220 : 170, name === 'timeline' ? 520 : 380) : fallback
  } catch { return fallback }
}

function readPanelVisibility(name: 'leftCollapsed' | 'rightCollapsed') {
  try { return JSON.parse(localStorage.getItem('apx-studio-editor-layout-v1') ?? '{}')?.[name] === true }
  catch { return false }
}

function clamp(value: number, min: number, max: number) { return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min)) }

async function renderOfflineTitles(project: EditorProject, plan: OfflineExportPlan, signal: AbortSignal) {
  if (!plan.titles?.length) return []
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = plan.width
  canvas.height = plan.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Studio could not create the export title canvas.')
  const titles: Uint8Array[] = []
  for (const { clipId } of plan.titles) {
    signal.throwIfAborted()
    const clip = project.tracks.find((track) => track.kind === 'text')?.clips.find((item) => item.id === clipId)
    if (!clip?.textStyle) throw new Error('An export title is missing.')
    context.clearRect(0, 0, plan.width, plan.height)
    drawEditorTitle(context, clip, plan)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((frame) => frame ? resolve(frame) : reject(new Error('Studio could not rasterize the export title.')), 'image/png')
    })
    titles.push(new Uint8Array(await blob.arrayBuffer()))
  }
  return titles
}

async function validateVideoFile(url: string, expectedDuration: number, output: EditorProject['output'], signal: AbortSignal) {
  const video = document.createElement('video')
  video.preload = 'auto'
  video.crossOrigin = 'anonymous'

  function waitForFrame(event: 'loadeddata' | 'seeked') {
    signal.throwIfAborted()
    return new Promise<void>((resolve, reject) => {
      const listeners = new AbortController()
      const timeout = window.setTimeout(() => finish(new Error('The exported video did not finish validating.')), 20_000)
      const abort = () => finish(signal.reason)
      function finish(error?: unknown) {
        window.clearTimeout(timeout)
        listeners.abort()
        signal.removeEventListener('abort', abort)
        if (error) reject(error)
        else resolve()
      }
      signal.addEventListener('abort', abort, { once: true })
      video.addEventListener(event, () => finish(), { once: true, signal: listeners.signal })
      video.addEventListener('error', () => finish(new Error('Studio could not decode the exported video.')), { once: true, signal: listeners.signal })
    })
  }

  try {
    const firstFrame = waitForFrame('loadeddata')
    video.src = url
    await firstFrame
    if (!Number.isFinite(video.duration) || video.duration <= 0 || Math.abs(video.duration - expectedDuration) > Math.max(.5, expectedDuration * .01)) {
      throw new Error('The exported video duration did not match the timeline.')
    }
    if (video.videoWidth !== output.width || video.videoHeight !== output.height) {
      throw new Error('The exported video dimensions did not match the export settings.')
    }
    if (video.duration > .5) {
      const finalFrames = waitForFrame('seeked')
      video.currentTime = video.duration - .25
      await finalFrames
      if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) throw new Error('Studio could not decode the end of the export.')
    }
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
