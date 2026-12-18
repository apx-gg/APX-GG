import {AttachEvidence} from '../intel/AttachEvidence.tsx'
import {recordingCard,runtimeCard} from '../intel/deviceEvidence.ts'
import {useLocation} from 'react-router-dom'
import {running as gameRunning,type Activity} from '../library/launch.ts'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Clapperboard, Download, Eye, EyeOff, FileVideo2, Gauge, HardDrive, Library, Maximize2, Minus, Pause, Play, Plus, Radio, Redo2, RotateCcw, Search, Settings2, Sparkles, Square, Trash2, Undo2, Video, X } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { glassPanel, quietButton } from '../styles/ui.ts'
import { STUDIO_REPLAY_DURATIONS, type StudioFoundation, type StudioRecordingFile, type StudioSettings, type StudioSnapshot } from './types.ts'
import { StudioOutputControls } from './StudioOutputControls.tsx'
import { StudioNativeAudioControls } from './StudioNativeAudioControls.tsx'
import { StudioSourcePicker } from './StudioSourcePicker.tsx'
const StudioVideoEditor=lazy(()=>import('./StudioVideoEditor.tsx').then(m=>({default:m.StudioVideoEditor})))
import { appendHighlightRanges, assetFromRecording, createEditorProject } from './editorModel.ts'
import { NewProjectDialog } from './NewProjectDialog.tsx'
import { editorMediaUrl, localEditorMediaUrl, releaseEditorMediaUrl, saveEditorProject } from './editorStore.ts'
import type { EditorProject } from './editorTypes.ts'
import { gameById, games } from '../data/library.ts'
import { GAME_EVENT_ADAPTERS } from './gameEvents.ts'
import type { GameId } from '../types/index.ts'
import { StudioLayersDock, StudioMixerDock, StudioRecordingMicrophone, StudioScenesDock } from './StudioCaptureDocks.tsx'
import { baseVideoLayer, compositionWidth, createCaptureScene, moveSceneEntry, patchSceneLayer, readSceneArrangement, sceneStorageKey, type CaptureLayer } from './studioScenes.ts'
import { StudioCompositionOverlay } from './StudioCompositionOverlay.tsx'
import { StudioSourceInspector, StudioSourceMenu, type SourceInspectorMode } from './StudioSourceInspector.tsx'
import { StudioTransformHistory } from './studioTransformHistory.ts'
import { recommendStudioOutput } from './recordingProfile.ts'
import { mediaTimestamp, type QueuedOverlayEvent } from '../overlay/events.ts'
import type { OverlayShortcutStatus } from '../overlay/types.ts'

type View = 'capture' | 'library' | 'editor'
type Props = {
  active: boolean
  snapshot: StudioSnapshot
  gameId: GameId
  playerId: string
  saving: boolean
  activeSeconds: number
  onSave: (patch: Partial<StudioSettings>) => void
  onCapture: (action: () => Promise<unknown>, fallback: string) => Promise<boolean>
  onError: (message: string) => void
}

const foundations: { id: StudioFoundation; label: string; tagline: string }[] = [
  { id: 'simple', label: 'Simple', tagline: 'Select a source and record with recommended settings.' },
  { id: 'custom', label: 'Guided', tagline: 'Configure scenes, audio and output with guidance.' },
  { id: 'advanced', label: 'Advanced', tagline: 'Show the production docks and advanced output controls.' },
]

const layoutKey = 'apx-studio-layout-v1'
const favoritesKey = 'apx-studio-favorites-v1'
const snapSensitivityKey = 'apx-studio-snap-sensitivity-v1'
const rotationSnappingKey = 'apx-studio-rotation-snapping-v1'
const tabOrderKey = 'apx-studio-tab-order-v1'
const closedDocksKey = 'apx-studio-capture-collapsed-v1'
const hiddenDocksKey = 'apx-studio-capture-hidden-v1'
const dockLabels = { recording: 'Recording', scenes: 'Scenes', sources: 'Sources', mixer: 'Audio Mixer', stats: 'Performance Statistics' }
const bottomDocks = ['scenes', 'sources', 'mixer', 'stats', 'controls'] as const
const dockWidths = { scenes: 'minmax(128px, var(--studio-scenes-width))', sources: 'minmax(155px, var(--studio-sources-width))', mixer: 'minmax(200px, var(--studio-mixer-width))', stats: 'minmax(220px, var(--studio-stats-width))', controls: 'minmax(180px, 1.2fr)' }
const defaultLayout = { scenes: 174, sources: 224, mixer: 270, inspector: 252, controls: 206, stats: 300 }
const layoutLimits = { controls: [132, 280], scenes: [132, 320], sources: [160, 360], mixer: [220, 440], inspector: [204, 360], stats: [220, 440] }
const defaultTabOrder: View[] = ['capture', 'library', 'editor']
const destinations = {
  capture: { label: 'Capture', icon: Video },
  library: { label: 'Library', icon: Library },
  editor: { label: 'Editor', icon: Clapperboard },
}

function readTabOrder(): View[] {
  try {
    const order = JSON.parse(localStorage.getItem(tabOrderKey) ?? 'null')
    if (Array.isArray(order) && order.length === defaultTabOrder.length
      && defaultTabOrder.every((tab) => order.includes(tab))) return order as View[]
  } catch { /* Restore the default order if stored preferences cannot be read. */ }
  return defaultTabOrder
}

function formatDuration(seconds: number) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

function formatBytes(bytes: number | null) {
  if (bytes === null || !Number.isFinite(bytes)) return 'Unavailable'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1 }
  return `${value.toFixed(value > 10 ? 0 : 1)} ${units[unit]}`
}

function readLayout() {
  try {
    const stored = JSON.parse(localStorage.getItem(layoutKey) ?? 'null') as Partial<typeof defaultLayout> | null
    return {
      scenes: Math.min(320, Math.max(132, Number(stored?.scenes) || defaultLayout.scenes)),
      inspector: Math.min(360, Math.max(204, Number(stored?.inspector) || defaultLayout.inspector)),
      controls: Math.min(280, Math.max(132, Number(stored?.controls) || defaultLayout.controls)),
      sources: Math.min(360, Math.max(160, Number(stored?.sources) || defaultLayout.sources)),
      mixer: Math.min(440, Math.max(190, Number(stored?.mixer) || defaultLayout.mixer)),
      stats: Math.min(440, Math.max(220, Number(stored?.stats) || defaultLayout.stats)),
    }
  } catch { return { ...defaultLayout } }
}

function readFavorites() {
  try {
    const value = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]')
    return new Set<string>(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  } catch { return new Set<string>() }
}

function readDockPreference(key: string): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(stored) ? stored.filter((entry): entry is string => typeof entry === 'string' && Object.hasOwn(dockLabels, entry)) : []
  } catch { return [] }
}

function Dock({ title, children, className = '', collapsed, onToggle }: {
  title: string; children: ReactNode; className?: string; collapsed?: boolean; onToggle?: () => void
}) {
  return <section className={`${glassPanel} apx-studio-dock flex min-h-0 min-w-0 flex-col overflow-hidden ${className}`} aria-label={title}>
    <header className="flex h-9 shrink-0 items-center justify-between border-b border-line px-3"><h2 className="truncate text-[0.8125rem] font-semibold text-ink">{title}</h2>
      {onToggle ? <button type="button" className="apx-studio-icon-button" onClick={onToggle} aria-expanded={!collapsed} aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${title}`}><ChevronDown size={14} className={collapsed ? '-rotate-90' : ''} /></button> : null}
    </header>
    {!collapsed ? children : null}
  </section>
}

function ResizeGrip({ axis, onResize, label }: { axis: 'horizontal' | 'vertical'; onResize: (delta: number) => void; label: string }) {
  const origin = useRef<{ x: number; y: number } | null>(null)
  return <div
    className={`apx-studio-resize-grip ${axis === 'horizontal' ? 'cursor-col-resize' : 'cursor-row-resize'}`}
    role="separator" aria-orientation={axis === 'horizontal' ? 'vertical' : 'horizontal'} aria-label={label} tabIndex={0}
    onPointerDown={(event) => { origin.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId) }}
    onPointerMove={(event) => { if (!origin.current || !(event.buttons & 1)) return; const delta = axis === 'horizontal' ? event.clientX - origin.current.x : origin.current.y - event.clientY; origin.current = { x: event.clientX, y: event.clientY }; onResize(delta) }}
    onPointerUp={() => { origin.current = null }}
    onKeyDown={(event) => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return; event.preventDefault(); onResize(event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -12 : 12) }}
  />
}

export function StudioWorkspace({ active, snapshot, gameId, playerId, saving, activeSeconds, onSave, onCapture, onError }: Props) {
  const [view, setView] = useState<View>('capture')
  useEffect(()=>{
    if(!desktopBridge.isAvailable||!active||view!=='editor')return
    const api=desktopBridge.studio.resources()
    api.resourceActivity('editor','active')
    return ()=>api.resourceActivity('editor','inactive')
  },[view,active])
  const [highlightShortcut, setHighlightShortcut] = useState<OverlayShortcutStatus['markHighlight']>()
  const [replayShortcut, setReplayShortcut] = useState<OverlayShortcutStatus['saveReplay']>()
  const [markedAt, setMarkedAt] = useState<number | null>(null)
  const [recapSession, setRecapSession] = useState<string | null>(null)
  const [dismissedRecap, setDismissedRecap] = useState<string | null>(null)
  const [guardHistory, setGuardHistory] = useState<QueuedOverlayEvent[]>([])
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [tabOrder, setTabOrder] = useState(readTabOrder)
  const [tabDropTarget, setTabDropTarget] = useState<View | null>(null)
  const draggedTab = useRef<View | null>(null)
  const [editorOpened, setEditorOpened] = useState(false)
  const [editorProject, setEditorProject] = useState<EditorProject | null>(null)
  const [projectRecording, setProjectRecording] = useState<StudioRecordingFile | null>(null)
  const [layout, setLayout] = useState(readLayout)
  const [favorites, setFavorites] = useState(readFavorites)
  const [previewEnabled, setPreviewEnabled] = useState(true)
  const [nativePreviewQuality, setNativePreviewQuality] = useState<'low' | 'standard'>('standard')
  const nativeCanvas = useRef<HTMLCanvasElement>(null)
  const nativeFrame = useRef<{ source: string; image: ImageData } | null>(null)
  const [previewFrameSource, setPreviewFrameSource] = useState<string | null>(null)
  const [nativePreviewFresh, setNativePreviewFresh] = useState(false)
  const [previewScale, setPreviewScale] = useState(1)
  const [snapSensitivity, setSnapSensitivity] = useState(() => {
    const stored = localStorage.getItem(snapSensitivityKey)
    if (stored === null) return 12
    const saved = Number(stored)
    return [0, 4, 8, 12, 24].includes(saved) ? saved : 12
  })
  const [rotationSnapping, setRotationSnapping] = useState(() => localStorage.getItem(rotationSnappingKey) !== 'false')
  const [query, setQuery] = useState('')
  const hubRoute=useLocation()
  const handledHub=useRef('')
  useEffect(()=>{
    if(!active||handledHub.current===hubRoute.key||hubRoute.state?.hubOwner!==playerId)return
    const f=snapshot.recordings.find(r=>r.status==='ready'&&r.id===hubRoute.state?.recording)
    if(!f&&!hubRoute.state?.capture)return
    handledHub.current=hubRoute.key
    if(!f){setView('capture');return}
    setView('library');setQuery(f.name);setLibraryFilter('all')
    if(hubRoute.state?.editor)setProjectRecording(f)
  },[active,hubRoute,playerId,snapshot.recordings])
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'favorites' | 'ready' | 'incomplete'>('all')
  const [sort, setSort] = useState<'newest' | 'oldest' | 'largest'>('newest')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [outputOpen, setOutputOpen] = useState(false)
  const [arrangement, setArrangement] = useState(readSceneArrangement)
  const [scenePersistenceReady, setScenePersistenceReady] = useState(false)
  const [scenePersistenceFallback, setScenePersistenceFallback] = useState(false)
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null)
  const [sourceMenu, setSourceMenu] = useState<{ id: string; x: number; y: number } | null>(null)
  const [sourceInspector, setSourceInspector] = useState<{ id: string; mode: SourceInspectorMode } | null>(null)
  const [historyRevision, setHistoryRevision] = useState(0)
  const transformHistory = useRef(new StudioTransformHistory<CaptureLayer[]>(50))
  const [closedDocks, setClosedDocks] = useState(() => readDockPreference(closedDocksKey))
  const [hiddenDocks, setHiddenDocks] = useState(() => readDockPreference(hiddenDocksKey))
  const [fullscreenError, setFullscreenError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const previewBackdropVideoRef = useRef<HTMLVideoElement>(null)
  const nativeBackdropCanvas = useRef<HTMLCanvasElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const sourceInspectorRef = useRef<HTMLDivElement>(null)
  const getRecordingBlob = useCallback((id: string) => desktopBridge.studio.getRecordingBlob(id), [])
  const foundation = snapshot.settings.foundation ?? 'simple'
  const isAdvanced = foundation === 'advanced'
  const backend = snapshot.runtime.backend
  const native = backend === 'native'
  const highlightDefaults = { before: snapshot.settings.highlightBeforeSeconds, after: snapshot.settings.highlightAfterSeconds }
  const showDocks = !native
  const visibleBottomDocks = bottomDocks.filter((name) => !hiddenDocks.includes(name)
    && (name === 'stats' ? foundation !== 'simple' : showDocks))
  const showRecordingDock = !hiddenDocks.includes('recording')
  const captureActive = snapshot.runtime.recordingState === 'recording' || snapshot.runtime.recordingState === 'buffering' || snapshot.runtime.recordingState === 'paused'
  const captureBusy = captureActive || snapshot.runtime.recordingState === 'stopping' || Boolean(snapshot.runtime.nativeStarting)
  const recap = !captureBusy && recapSession && dismissedRecap !== recapSession ? snapshot.recordings.find((item) =>
    item.status === 'ready' && (item.backend === 'native' || item.verifiedPlayable) &&
    !item.replayOfSessionId && (item.captureSessionId ?? item.id) === recapSession) : undefined
  const savedReplays = recap ? snapshot.recordings.filter((item) => item.replayOfSessionId === recapSession &&
    item.status === 'ready' && (item.backend === 'native' || item.verifiedPlayable)).length : 0
  const scene = arrangement.scenes.find((item) => item.id === arrangement.active) ?? arrangement.scenes[0]
  const selectedInspectorLayer = sourceInspector ? scene.layers.find((item) => item.id === sourceInspector.id) : undefined
  const disconnectedCameras = !native && snapshot.runtime.sourceSelected ? scene.layers.filter((layer) =>
    layer.kind === 'camera' && layer.visible && desktopBridge.studio.getSceneCameraTrack(layer.deviceId)?.readyState !== 'live') : []
  const sourceSize = snapshot.runtime.sourceWidth && snapshot.runtime.sourceHeight
    ? { x: snapshot.runtime.sourceWidth, y: snapshot.runtime.sourceHeight } : undefined
  const closeSourceMenu = useCallback(() => setSourceMenu(null), [])
  const { sourceWidth, sourceHeight } = snapshot.runtime
  const selectedOutput = snapshot.settings.output ?? recommendStudioOutput(snapshot.system, snapshot.settings.performancePreference,
    sourceWidth && sourceHeight ? { width: sourceWidth, height: sourceHeight } : undefined)
  const displayStream = native ? null : desktopBridge.studio.getPreviewStream()
  const showNativePreview = native && snapshot.runtime.sourceSelected && active && view === 'capture' && previewEnabled &&
    (!captureBusy || snapshot.runtime.recordingState === 'recording')
  const nativePreviewSource = native ? snapshot.runtime.nativeSourceId ?? snapshot.runtime.sourceLabel : null
  const retainNativePreview = Boolean(nativePreviewSource && previewFrameSource === nativePreviewSource)

  useEffect(() => {
    if (captureActive && snapshot.runtime.activeRecordingId && snapshot.runtime.activeCaptureMode !== 'moments') {
      setRecapSession(snapshot.runtime.activeRecordingId)
    }
  }, [captureActive, snapshot.runtime.activeCaptureMode, snapshot.runtime.activeRecordingId])

  useEffect(() => {
    let mounted = true
    const update = (status: OverlayShortcutStatus) => { if (mounted) { setHighlightShortcut(status.markHighlight); setReplayShortcut(status.saveReplay) } }
    void desktopBridge.overlay.getShortcutStatuses().then(update).catch(() => undefined)
    const unsubscribe = desktopBridge.overlay.onShortcutStatus(update)
    return () => {
      mounted = false
      unsubscribe()
      clearTimeout(highlightTimer.current)
    }
  }, [])

  useEffect(() => {
    if (nativeFrame.current?.source !== nativePreviewSource) {
      nativeFrame.current = null
      setPreviewFrameSource(null)
    }
  }, [nativePreviewSource])

  useEffect(() => {
    const canvas = nativeCanvas.current
    const backdrop = nativeBackdropCanvas.current
    const context = canvas?.getContext('2d', { alpha: false })
    const backdropContext = backdrop?.getContext('2d', { alpha: false })
    if (!canvas || !context || !nativePreviewSource || !previewEnabled || view !== 'capture') return
    const draw = (image: ImageData) => {
      if (canvas.width !== image.width) canvas.width = image.width
      if (canvas.height !== image.height) canvas.height = image.height
      context.putImageData(image, 0, 0)
      if (backdrop && backdropContext) {
        if (backdrop.width !== image.width) backdrop.width = image.width
        if (backdrop.height !== image.height) backdrop.height = image.height
        backdropContext.putImageData(image, 0, 0)
      }
    }
    if (nativeFrame.current?.source === nativePreviewSource) draw(nativeFrame.current.image)
    if (!showNativePreview) return
    setNativePreviewFresh(false)
    const width = nativePreviewQuality === 'low' ? 320 : 640
    const frameSource = nativePreviewSource
    const image = context.createImageData(width, width * 9 / 16)
    let canceled = false
    let lastFrameAt = performance.now()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      if (!document.hidden) {
        const pixels = await desktopBridge.studio.nativePreviewFrame(nativePreviewQuality).catch(() => null)
        if (!canceled && pixels?.length === image.data.length) {
          for (let index = 0; index < pixels.length; index += 4) {
            image.data[index] = pixels[index + 2]
            image.data[index + 1] = pixels[index + 1]
            image.data[index + 2] = pixels[index]
            image.data[index + 3] = 255
          }
          nativeFrame.current = { source: frameSource, image }
          setPreviewFrameSource(frameSource)
          setNativePreviewFresh(true)
          lastFrameAt = performance.now()
          draw(image)
        } else if (!canceled && performance.now() - lastFrameAt > 1500) setNativePreviewFresh(false)
      }
      if (!canceled) timer = setTimeout(refresh, nativePreviewQuality === 'low' ? 350 : 250)
    }
    void refresh()
    return () => { canceled = true; clearTimeout(timer) }
  }, [showNativePreview, nativePreviewQuality, nativePreviewSource, previewEnabled, view])
  const activeGame = gameById(gameId)
  const rigProfiles=useRef(snapshot.settings.rigGameProfiles)
  rigProfiles.current=snapshot.settings.rigGameProfiles
  const [detectedGame,detected]=useState('')
  useEffect(()=>{
    if(!active||!desktopBridge.isAvailable)return
    let live=true
    function read(entries:Activity[]){
      if(!live)return
      const matches=entries.filter(e=>gameRunning(e.state))
      detected(matches.length===1?rigProfiles.current.find(p=>p.id===matches[0].profile)?.name??'':'')
    }
    const off=desktopBridge.studio.onGameActivity(read)
    void desktopBridge.studio.launchGame({action:'observe'}).then(read).catch(()=>{})
    return ()=>{live=false;off()}
  },[active])

  useEffect(() => {
    let mounted = true
    if (!desktopBridge.isAvailable) { setScenePersistenceReady(true); return () => { mounted = false } }
    void desktopBridge.studio.getSceneArrangement().then(async (saved) => {
      if (!mounted) return
      if (saved) setArrangement(saved)
      else await desktopBridge.studio.updateSceneArrangement(arrangement)
      if (mounted) setScenePersistenceReady(true)
    }).catch(() => { if (mounted) { setScenePersistenceFallback(true); setScenePersistenceReady(true) } })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    localStorage.setItem(layoutKey, JSON.stringify(layout))
  }, [layout])
  useEffect(() => { localStorage.setItem(closedDocksKey, JSON.stringify(closedDocks)) }, [closedDocks])
  useEffect(() => { localStorage.setItem(hiddenDocksKey, JSON.stringify(hiddenDocks)) }, [hiddenDocks])
  useEffect(() => {
    if (!scenePersistenceReady) return
    if (!desktopBridge.isAvailable || scenePersistenceFallback) {
      localStorage.setItem(sceneStorageKey, JSON.stringify(arrangement))
      return
    }
    const timer = window.setTimeout(() => {
      void desktopBridge.studio.updateSceneArrangement(arrangement).catch(() => {
        localStorage.setItem(sceneStorageKey, JSON.stringify(arrangement))
        setScenePersistenceFallback(true)
      })
    }, 350)
    return () => window.clearTimeout(timer)
  }, [arrangement, scenePersistenceReady, scenePersistenceFallback])
  useEffect(() => { localStorage.setItem(snapSensitivityKey, String(snapSensitivity)) }, [snapSensitivity])
  useEffect(() => { localStorage.setItem(rotationSnappingKey, String(rotationSnapping)) }, [rotationSnapping])
  useEffect(() => {
    transformHistory.current.clear()
    setHistoryRevision((value) => value + 1)
  }, [scene.id])
  useEffect(() => {
    if (!captureBusy) {
      desktopBridge.studio.setSceneLayers(scene.layers)
      desktopBridge.studio.removeUnusedSceneCameras(arrangement.scenes.flatMap((item) => item.layers))
    }
  }, [scene.layers, arrangement.scenes, captureBusy])
  useEffect(() => {
    const syncVisibility = () => desktopBridge.studio.setCapturePreviewVisible(active && view === 'capture' && previewEnabled && !document.hidden && document.hasFocus())
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    window.addEventListener('blur', syncVisibility)
    window.addEventListener('focus', syncVisibility)
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      window.removeEventListener('blur', syncVisibility)
      window.removeEventListener('focus', syncVisibility)
      desktopBridge.studio.setCapturePreviewVisible(false)
    }
  }, [active, view, previewEnabled])
  useEffect(() => {
    localStorage.setItem(tabOrderKey, JSON.stringify(tabOrder))
  }, [tabOrder])
  useEffect(() => {
    localStorage.setItem(favoritesKey, JSON.stringify([...favorites]))
  }, [favorites])
  useEffect(() => {
    const video = videoRef.current
    const backdrop = previewBackdropVideoRef.current
    if (!video) return
    if (video.srcObject !== displayStream) video.srcObject = displayStream
    if (backdrop && backdrop.srcObject !== displayStream) backdrop.srcObject = displayStream
    const syncPlayback = () => {
      if (active && view==='capture' && displayStream && previewEnabled && !document.hidden && document.hasFocus()) {
        void video.play().catch(() => undefined)
        if (backdrop) void backdrop.play().catch(() => undefined)
      } else { video.pause(); backdrop?.pause() }
    }
    syncPlayback()
    document.addEventListener('visibilitychange', syncPlayback)
    window.addEventListener('blur', syncPlayback)
    window.addEventListener('focus', syncPlayback)
    return () => {
      document.removeEventListener('visibilitychange', syncPlayback)
      window.removeEventListener('blur', syncPlayback)
      window.removeEventListener('focus', syncPlayback)
    }
  }, [active, displayStream, previewEnabled, view])
  useEffect(() => {
    if (!fullscreenError) return
    const id = window.setTimeout(() => setFullscreenError(null), 3500)
    return () => window.clearTimeout(id)
  }, [fullscreenError])

  const recordings = useMemo(() => {
    const matching = snapshot.recordings.filter((recording) => {
      const matchesQuery = `${recording.name} ${recording.extension}`.toLowerCase().includes(query.toLowerCase())
      const matchesFilter = libraryFilter === 'all' || libraryFilter === 'favorites' && favorites.has(recording.id) || libraryFilter === 'ready' && recording.status === 'ready' || libraryFilter === 'incomplete' && (recording.status === 'interrupted' || recording.status === 'failed')
      return matchesQuery && matchesFilter
    })
    return matching.sort((a, b) => sort === 'largest' ? b.sizeBytes - a.sizeBytes : sort === 'oldest' ? a.modifiedAt.localeCompare(b.modifiedAt) : b.modifiedAt.localeCompare(a.modifiedAt))
  }, [favorites, libraryFilter, query, snapshot.recordings, sort])

  function resize(key: keyof typeof defaultLayout, delta: number) {
    const [minimum, maximum] = layoutLimits[key]
    setLayout((previous) => ({ ...previous, [key]: Math.min(maximum, Math.max(minimum, previous[key] + delta)) }))
  }

  async function chooseSource() {
    if (!await onCapture(() => desktopBridge.studio.selectSource(scene.input, backend), 'The source picker could not be opened.')) return
    if (!native && !scene.layers.some((layer) => layer.kind === 'video')) updateScene({ layers: [{ ...baseVideoLayer }, ...scene.layers] })
  }

  async function markHighlight() {
    await onCapture(async () => {
      const seconds = await desktopBridge.studio.markHighlight(backend)
      clearTimeout(highlightTimer.current)
      setMarkedAt(seconds)
      highlightTimer.current = setTimeout(() => setMarkedAt(null), 2500)
    }, 'The highlight could not be saved.')
  }

  async function startRecordingFromWorkspace() {
    if (!snapshot.runtime.sourceSelected) return
    await onCapture(() => desktopBridge.studio.startRecording({ gameId, playerId }, snapshot.settings, snapshot.system), 'Studio could not start recording.')
  }

  async function previewRecording(recording: StudioRecordingFile) {
    try {
      const url = recording.localFile
        ? localEditorMediaUrl(recording.id)
        : editorMediaUrl(await desktopBridge.studio.getRecordingBlob(recording.id))
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${recording.name}.${recording.extension.toLowerCase()}`
      anchor.click()
      if (!recording.localFile) window.setTimeout(() => releaseEditorMediaUrl(url), 60_000)
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'This recording could not be downloaded.') }
  }

  async function createRecordingProject(recording: StudioRecordingFile, name: string, thumbnail?: string) {
    const next = { ...createEditorProject(name, assetFromRecording(recording), true), thumbnail }
    await saveEditorProject(next)
    setProjectRecording(null)
    setEditorProject(next)
    setEditorOpened(true)
    setView('editor')
  }

  async function createRecapMontage(recording: StudioRecordingFile) {
    const asset = assetFromRecording(recording)
    const empty = { ...createEditorProject(`${recording.name} highlights`), assets: [asset] }
    const { project, clipIds } = appendHighlightRanges(empty, asset.highlights.map((time) => ({ assetId: asset.id, time })), highlightDefaults)
    if (!clipIds.length) return
    await onCapture(async () => {
      await saveEditorProject(project)
      setEditorProject(project)
      setEditorOpened(true)
      setView('editor')
    }, 'Studio could not save the montage.')
  }

  async function importMedia(file: File | undefined) {
    if (!file) return
    await onCapture(() => desktopBridge.studio.importVideo(file), 'This video could not be imported into the Studio library.')
  }

  function toggleDock(name: string) {
    setClosedDocks((closed) => closed.includes(name) ? closed.filter((item) => item !== name) : [...closed, name])
  }

  function updateScene(next: Partial<typeof scene>) {
    const preservesSources = Boolean(next.layers && next.layers.length === scene.layers.length
      && next.layers.every((layer) => scene.layers.some((current) => current.id === layer.id)))
    if (next.layers && next.layers !== scene.layers && preservesSources) {
      transformHistory.current.record(scene.layers)
      setHistoryRevision((value) => value + 1)
    }
    setArrangement((current) => ({ ...current, scenes: current.scenes.map((item) => item.id === scene.id ? { ...item, ...next } : item) }))
  }

  function undoTransform() {
    const layers = transformHistory.current.undo(scene.layers)
    if (!layers) return
    setArrangement((current) => ({ ...current, scenes: current.scenes.map((item) => item.id === scene.id ? { ...item, layers } : item) }))
    setHistoryRevision((value) => value + 1)
  }

  function redoTransform() {
    const layers = transformHistory.current.redo(scene.layers)
    if (!layers) return
    setArrangement((current) => ({ ...current, scenes: current.scenes.map((item) => item.id === scene.id ? { ...item, layers } : item) }))
    setHistoryRevision((value) => value + 1)
  }

  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      if (!active || view !== 'capture' || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      const focused = document.activeElement
      const hasWorkspaceFocus = Boolean(focused && (previewRef.current?.contains(focused) || sourceInspectorRef.current?.contains(focused)))
      if (!hasWorkspaceFocus) return
      event.preventDefault()
      if (event.shiftKey) redoTransform()
      else undoTransform()
    }
    window.addEventListener('keydown', keyDown)
    return () => window.removeEventListener('keydown', keyDown)
  }, [active, view, scene.id, scene.layers, historyRevision])

  function openSourceMenu(id: string, x: number, y: number) {
    setSelectedLayer(id)
    setSourceMenu({ id, x, y })
  }

  async function addCamera(cameraRole: 'webcam' | 'handcam', deviceId: string) {
    await onCapture(async () => {
      const settings = await desktopBridge.studio.connectSceneCamera(deviceId)
      const id = crypto.randomUUID()
      const width = compositionWidth / 4
      const height = width * (settings.height || 720) / (settings.width || 1280)
      const layer: CaptureLayer = { id, kind: 'camera', cameraRole, deviceId: settings.deviceId ?? deviceId,
        visible: true, locked: false, x: cameraRole === 'webcam' ? 86 : 14, y: 84, scale: 100, width, height,
        naturalWidth: settings.width, naturalHeight: settings.height }
      updateScene({ layers: [...scene.layers, layer] })
      setSelectedLayer(id)
    }, 'The camera could not be connected.')
  }

  async function addCapture(_requestedType: 'display' | 'window') {
    if (!snapshot.runtime.sourceSelected) {
      await chooseSource()
      return
    }
    await onCapture(async () => {
      const captureId = crypto.randomUUID()
      desktopBridge.capture.setNextStudioLayerCapture()
      let settings: Awaited<ReturnType<typeof desktopBridge.studio.addSceneCapture>>
      try { settings = await desktopBridge.studio.addSceneCapture(captureId) }
      finally { desktopBridge.capture.clearNextStudioLayerCapture() }
      const id = crypto.randomUUID()
      const layer: CaptureLayer = { id, kind: 'capture', captureId, captureType: settings.captureType,
        name: settings.label || (settings.captureType === 'window' ? 'Window Capture' : 'Display Capture'),
        visible: true, locked: false, x: 50, y: 50, scale: 100,
        naturalWidth: settings.width, naturalHeight: settings.height }
      updateScene({ layers: [...scene.layers, layer] })
      setSelectedLayer(id)
    }, 'The additional display or window could not be captured.')
  }

  async function addImage(file: File) {
    await onCapture(async () => {
      const asset = await desktopBridge.studio.registerLocalMedia(file)
      if (!asset.mimeType.startsWith('image/')) throw new Error('Choose a supported image file.')
      const image = new Image()
      image.src = localEditorMediaUrl(asset.id)
      await image.decode()
      const id = crypto.randomUUID()
      updateScene({ layers: [...scene.layers, { id, kind: 'image', assetId: asset.id, name: file.name,
        visible: true, locked: false, x: 50, y: 50, scale: 40, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight }] })
      setSelectedLayer(id)
    }, 'The image could not be added.')
  }

  async function addMedia(file: File | undefined) {
    if (!file) return
    await onCapture(async () => {
      const asset = await desktopBridge.studio.registerLocalMedia(file)
      if (!asset.mimeType.startsWith('video/')) throw new Error('Choose a supported video file.')
      const video = document.createElement('video')
      video.src = localEditorMediaUrl(asset.id)
      await new Promise<void>((resolve, reject) => {
        video.addEventListener('loadedmetadata', () => resolve(), { once: true })
        video.addEventListener('error', () => reject(new Error('Studio could not read this video.')), { once: true })
      })
      const id = crypto.randomUUID()
      updateScene({ layers: [...scene.layers, { id, kind: 'media', assetId: asset.id, name: file.name, visible: true, locked: false,
        x: 50, y: 50, scale: 100, width: compositionWidth * .4, height: compositionWidth * .4 * video.videoHeight / video.videoWidth,
        naturalWidth: video.videoWidth, naturalHeight: video.videoHeight }] })
      setSelectedLayer(id)
    }, 'The video could not be added to this scene.')
  }

  async function addSlideshow(files: File[]) {
    if (!files.length) return
    await onCapture(async () => {
      const ids: string[] = []
      let width = 0
      let height = 0
      for (const file of files) {
        if (!file.type.startsWith('image/')) throw new Error('Choose image files for a slideshow.')
        const asset = await desktopBridge.studio.registerLocalMedia(file)
        const image = new Image()
        image.src = localEditorMediaUrl(asset.id)
        await image.decode()
        ids.push(asset.id)
        width ||= image.naturalWidth
        height ||= image.naturalHeight
      }
      const id = crypto.randomUUID()
      updateScene({ layers: [...scene.layers, { id, kind: 'slideshow', assetIds: ids, intervalSeconds: 5, name: `${files.length} image slideshow`,
        visible: true, locked: false, x: 50, y: 50, scale: 100, width: compositionWidth * .4, height: compositionWidth * .4 * height / width,
        naturalWidth: width, naturalHeight: height }] })
      setSelectedLayer(id)
    }, 'The slideshow could not be added to this scene.')
  }

  async function addAudioInput(deviceId: string) {
    await onCapture(() => desktopBridge.studio.enableMicrophone(deviceId), 'The audio input could not be added.')
  }

  async function selectScene(id: string) {
    if (id === scene.id || captureBusy) return
    setSelectedLayer(null)
    setArrangement((current) => ({ ...current, active: id }))
  }

  function addScene(duplicate: boolean) {
    const next = duplicate ? { ...structuredClone(scene), id: crypto.randomUUID(), name: `${scene.name || 'Scene'} copy`,
      layers: scene.layers.map((layer) => ({ ...structuredClone(layer), id: crypto.randomUUID() })) }
      : createCaptureScene(`Scene ${arrangement.scenes.length + 1}`)
    setArrangement((current) => ({ ...current, scenes: [...current.scenes, next] }))
    void selectScene(next.id)
  }

  async function removeScene() {
    if (arrangement.scenes.length < 2) return
    const next = arrangement.scenes.find((item) => item.id !== scene.id)!
    setSelectedLayer(null)
    setArrangement((current) => ({ active: next.id, scenes: current.scenes.filter((item) => item.id !== scene.id) }))
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await previewRef.current?.requestFullscreen()
      else await document.exitFullscreen()
    } catch { setFullscreenError('Fullscreen preview could not start in this window.') }
  }

  const compactButton = 'apx-studio-icon-button'
  const status = snapshot.runtime.recordingState
  function moveTab(id: View, destination: number) {
    setTabOrder((current) => {
      const from = current.indexOf(id)
      if (destination < 0 || destination >= current.length || from === destination) return current
      const next = [...current]
      next.splice(from, 1)
      next.splice(destination, 0, id)
      return next
    })
  }

  return <div className="apx-studio-workspace h-full min-h-0 w-full overflow-hidden text-ink" style={{
    '--studio-scenes-width': `${layout.scenes}px`, '--studio-sources-width': `${layout.sources}px`, '--studio-mixer-width': `${layout.mixer}px`,
    '--studio-inspector-width': `${layout.inspector}px`, '--studio-controls-height': `${layout.controls}px`,
    '--studio-stats-width': `${layout.stats}px`,
  } as CSSProperties}>
    <header className="apx-studio-topnav flex h-12 shrink-0 items-center gap-3 border-b border-line bg-background/70 px-2.5 sm:px-3">
      <span className="hidden text-xs font-semibold text-ink sm:inline">Studio</span>
      <nav className={`${glassPanel} apx-studio-tabs`} aria-label="Studio destinations" style={{ '--apx-tab-index': tabOrder.indexOf(view) } as CSSProperties}>
        <span className="apx-studio-tab-indicator" aria-hidden="true" />
        {tabOrder.map((id, index) => {
          const { label, icon: Icon } = destinations[id]
          return <button key={id} type="button" aria-current={view === id ? 'page' : undefined}
            className={`${quietButton} apx-studio-tab ${tabDropTarget === id ? 'is-drop-target' : ''}`} draggable
            title={`Drag ${label} to reorder, or press Alt + Left or Right`}
            onDragStart={(event) => { draggedTab.current = id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('application/x-apx-studio-tab', id) }}
            onDragOver={(event) => { if (!draggedTab.current) return; event.preventDefault(); setTabDropTarget(id) }}
            onDrop={(event) => { if (!draggedTab.current) return; event.preventDefault(); moveTab(draggedTab.current, index); draggedTab.current = null; setTabDropTarget(null) }}
            onDragEnd={() => { draggedTab.current = null; setTabDropTarget(null) }}
            onKeyDown={(event) => {
              if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
              event.preventDefault()
              moveTab(id, index + (event.key === 'ArrowLeft' ? -1 : 1))
            }}
            onClick={() => { if (id === 'editor') setEditorOpened(true); setView(id) }}>
            <Icon size={15} aria-hidden="true" /><span>{label}</span>
          </button>
        })}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {view === 'capture' ? <button type="button" className="apx-studio-tool-button hidden sm:inline-flex" onClick={() => void chooseSource()} disabled={saving || captureBusy || !snapshot.runtime.engineAvailable}>{snapshot.runtime.sourceSelected ? 'Change source' : 'Select source'}</button> : null}
        <label className="hidden items-center gap-1.5 text-[0.625rem] text-muted sm:flex"><span>Workspace mode</span><select value={foundation} disabled={saving} onChange={(event) => onSave({ foundation: event.target.value as StudioFoundation })} className="apx-studio-select">{foundations.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label>
        <button type="button" className={compactButton} aria-label="Studio settings" title="Studio settings" onClick={() => setSettingsOpen(true)}><Settings2 size={15} /></button>
      </div>
    </header>

    {view === 'capture' ? <div role="region" aria-label="Studio capture workspace" className="apx-studio-view-enter apx-capture-booth min-h-0 flex-1">
      <div className={`apx-capture-main ${!showRecordingDock ? 'controls-hidden' : closedDocks.includes('recording') ? 'controls-collapsed' : ''}`}>
        <section className="apx-studio-preview-pane flex min-h-0 min-w-0 flex-col" aria-label="Capture preview">
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 border border-line bg-card/75 px-3">
            <span className="truncate text-xs">{snapshot.runtime.sourceLabel || (native ? 'Recording source' : 'Live preview')}</span>
            {native ? <div className="flex shrink-0 items-center gap-1">
              <select aria-label="Native preview quality" className="apx-studio-select" value={nativePreviewQuality}
                onChange={(event) => setNativePreviewQuality(event.target.value === 'low' ? 'low' : 'standard')}>
                <option value="standard">640 × 360 · Clear</option><option value="low">320 × 180 · Performance</option>
              </select>
              <button type="button" className={compactButton} aria-label={previewEnabled ? 'Disable preview' : 'Enable preview'} onClick={() => setPreviewEnabled((value) => !value)}>{previewEnabled ? <Eye size={14} /> : <EyeOff size={14} />}</button>
            </div> : <div className="flex shrink-0 items-center gap-1">
              <button type="button" className="apx-studio-tool-button" aria-label="Zoom preview out" onClick={() => setPreviewScale((value) => Math.max(.5, value - .1))}><Minus size={12} /></button>
              <button type="button" className="apx-studio-tool-button" onClick={() => setPreviewScale(1)}>Fit</button>
              <button type="button" className="apx-studio-tool-button" aria-label="Zoom preview in" onClick={() => setPreviewScale((value) => Math.min(1.5, value + .1))}><Plus size={12} /></button>
              <button type="button" className={compactButton} aria-label="Undo source transform" title="Undo · Ctrl+Z" disabled={!transformHistory.current.canUndo} onClick={undoTransform}><Undo2 size={14} /></button>
              <button type="button" className={compactButton} aria-label="Redo source transform" title="Redo · Ctrl+Shift+Z" disabled={!transformHistory.current.canRedo} onClick={redoTransform}><Redo2 size={14} /></button>
              <button type="button" className={compactButton} aria-label={previewEnabled ? 'Disable preview' : 'Enable preview'} onClick={() => setPreviewEnabled((value) => !value)}>{previewEnabled ? <Eye size={14} /> : <EyeOff size={14} />}</button>
              <button type="button" className={compactButton} aria-label="Fullscreen preview" onClick={() => void toggleFullscreen()}><Maximize2 size={14} /></button>
            </div>}
          </div>
          <div ref={previewRef} className="apx-studio-preview-canvas relative flex min-h-0 flex-1 items-center justify-center overflow-hidden border-x border-b border-line bg-[#15171c]">
            {native && nativePreviewSource && previewEnabled && <canvas ref={nativeBackdropCanvas} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-2xl" />}
            {!native && snapshot.runtime.sourceSelected && previewEnabled && <video ref={previewBackdropVideoRef} autoPlay muted playsInline aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover opacity-45 blur-2xl" />}
            {native && nativePreviewSource && previewEnabled && <canvas ref={nativeCanvas}
              className={`relative h-full w-full object-contain ${showNativePreview || retainNativePreview ? '' : 'hidden'}`}
              aria-label={showNativePreview && nativePreviewFresh ? 'Native live capture preview' : 'Last captured preview frame'} />}
            {native && (!showNativePreview || !nativePreviewFresh) && retainNativePreview && previewEnabled &&
              <span className="absolute bottom-2 right-2 rounded bg-black/80 px-2 py-1 text-xs text-white">Last captured frame</span>}
            {native && <span className="absolute left-2 top-2 rounded bg-black/80 px-2 py-1 text-[10px] text-white">Native Experimental · single-source capture; multi-source scenes require Compatibility</span>}
            {native ? !showNativePreview && (!retainNativePreview || !previewEnabled) && <div className="space-y-3 px-4 text-center">
              <p className="text-sm text-ink">{snapshot.runtime.sourceLabel ?? 'Choose a display or window'}</p>
              <p className="text-xs text-muted">Native Experimental · 1080p · up to 60 fps · single-source capture. Multi-source scenes and overlays require Compatibility.</p>
              <button type="button" className="apx-studio-tool-button" disabled={saving || captureBusy || !snapshot.runtime.engineAvailable} onClick={() => void chooseSource()}>Choose source</button>
            </div> : snapshot.runtime.sourceSelected && previewEnabled ? <video ref={videoRef} autoPlay muted playsInline className="apx-composition-preview relative object-contain" style={{ transform: `scale(${previewScale})` }} aria-label="Live capture preview" />
              : snapshot.runtime.sourceSelected ? <div className="space-y-2 text-center"><p className="text-sm text-muted">Preview disabled</p><button type="button" className="apx-studio-tool-button" onClick={() => setPreviewEnabled(true)}>Enable preview</button></div>
                : <div className="space-y-3 text-center"><p className="text-sm text-ink">No capture source selected</p><button type="button" className="apx-studio-primary-button" disabled={saving || captureBusy || !snapshot.runtime.engineAvailable} onClick={() => void chooseSource()}>{scene.input === 'camera' ? 'Select camera' : 'Select display or window'}</button></div>}
            {!native && snapshot.runtime.sourceSelected && previewEnabled && <StudioCompositionOverlay layers={scene.layers} selectedId={selectedLayer}
              source={sourceSize} zoom={previewScale} snapSensitivity={snapSensitivity} rotationSnapping={rotationSnapping} disabled={saving || (captureBusy && (status !== 'recording' || !desktopBridge.studio.isSceneComposed()))} select={setSelectedLayer}
              preview={desktopBridge.studio.setSceneLayers} commit={(layers) => updateScene({ layers })} contextMenu={openSourceMenu} />}
          </div>
        </section>
        {showRecordingDock && <><ResizeGrip axis="horizontal" label="Resize recording control dock" onResize={(delta) => resize('inspector', -delta)} />
        <Dock title="Recording" collapsed={closedDocks.includes('recording')} onToggle={() => toggleDock('recording')}>
          <div className="apx-capture-dock-scroll space-y-3 p-3.5">
            {recap && <section aria-label="Recording recap" className="grid gap-2 rounded-lg border border-line bg-background/70 p-3">
              <div className="flex items-start justify-between gap-2">
                <div><h3 className="font-semibold">Recording saved</h3><p className="break-all text-muted">{recap.name}</p></div>
                <button type="button" className={compactButton} aria-label="Dismiss recording recap" onClick={() => setDismissedRecap(recapSession)}><X size={13} /></button>
              </div>
              <dl className="grid grid-cols-2 gap-2">
                <div><dt className="text-muted">Duration</dt><dd>{recap.durationSeconds !== null ? formatDuration(recap.durationSeconds) : 'Unavailable'}</dd></div>
                <div><dt className="text-muted">File size</dt><dd>{formatBytes(recap.sizeBytes)}</dd></div>
                <div><dt className="text-muted">Highlights</dt><dd>{recap.highlights.length}</dd></div>
                <div><dt className="text-muted">Replays saved</dt><dd>{savedReplays}</dd></div>
              </dl>
              <p className="break-all text-muted">{recap.destinationFolder ?? 'Studio Library'}</p>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="apx-studio-tool-button" onClick={() => setProjectRecording(recap)}>{recap.highlights.length ? 'Review in Editor' : 'Open in Editor'}</button>
                {!!recap.highlights.length && <button type="button" className="apx-studio-tool-button" onClick={() => void createRecapMontage(recap)}>Create montage</button>}
                {recap.destinationFolder && <button type="button" className="apx-studio-tool-button"
                  onClick={() => void onCapture(() => desktopBridge.studio.revealLocalRecording(recap.id), 'The recording location is unavailable.')}>Show saved file</button>}
              </div>
            </section>}
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium"><span className={`h-2 w-2 rounded-full ${captureActive ? 'bg-accent' : 'bg-muted'}`} />
                {snapshot.runtime.nativeStarting ? 'Starting' : status === 'stopping' ? 'Finalizing' : status === 'paused' ? 'Paused' : status === 'buffering' ? 'Replay active' : status === 'recording' ? 'Recording' : snapshot.runtime.sourceSelected ? 'Source connected' : 'No source'}
              </span>
              <span className="font-mono tabular-nums text-muted">{captureBusy ? formatDuration(activeSeconds) : '0:00'}</span>
            </div>
            {disconnectedCameras.length > 0 && <div className="space-y-1 border-t border-line pt-2">
              <p role="status" className="text-amber-300">{disconnectedCameras.length === 1 ? 'A scene camera is disconnected.' : `${disconnectedCameras.length} scene camera layers are disconnected.`}</p>
              {!captureBusy && <button type="button" className="apx-studio-tool-button" disabled={saving} onClick={() => void onCapture(async () => {
                const devices = new Set(disconnectedCameras.flatMap((layer) => layer.kind === 'camera' ? [layer.deviceId] : []))
                for (const deviceId of devices) await desktopBridge.studio.connectSceneCamera(deviceId)
              }, 'A scene camera could not be reconnected.')}>Reconnect cameras</button>}
            </div>}
            {!captureBusy && <div className="space-y-1 border-t border-line pt-2">
              <p className="font-semibold">Recording folder</p>
              <p className="break-all text-muted">{snapshot.settings.recordingsDirectory ||
                (native ? 'Studio asks where to save when you start.' : 'Recordings stay in the local Studio Library.')}</p>
              {snapshot.settings.recordingsDirectory && !native && <p className="text-muted">Studio also saves a copy here when the recording finishes.</p>}
              <button type="button" className="apx-studio-tool-button" disabled={saving}
                onClick={() => void onCapture(() => desktopBridge.studio.chooseRecordingsDirectory(), 'The recording folder picker could not be opened.')}>
                <HardDrive size={13} />Choose recording folder
              </button>
            </div>}
            <section className="space-y-2 border-t border-line pt-2" aria-labelledby="studio-recording-audio">
              <h3 id="studio-recording-audio" className="font-semibold">Recording audio</h3>
              {native
                ? <StudioNativeAudioControls settings={snapshot.settings} disabled={saving || captureBusy} onChange={onSave}
                    selectClass="apx-studio-select mt-1 block w-full" />
                : <>
                    <StudioRecordingMicrophone runtime={snapshot.runtime} disabled={saving || captureBusy || !snapshot.runtime.engineAvailable} onCapture={onCapture} />
                    {snapshot.runtime.microphoneWarning && <p role="status" className="text-amber-300">{snapshot.runtime.microphoneWarning}</p>}
                    <p className="text-muted">System audio {snapshot.runtime.audioTrackCount > 0 ? 'on' : 'off'}</p>
                    {scene.input === 'display' && !captureBusy && <>
                      <button type="button" className="apx-studio-tool-button" disabled={saving || !snapshot.runtime.engineAvailable} onClick={() => void chooseSource()}>
                        Configure system audio
                      </button>
                      <p className="text-muted">Choose a display or window and set “Include system audio” in the source picker.</p>
                    </>}
                  </>}
            </section>
            {captureActive || snapshot.runtime.nativeStarting ? <div className="grid grid-cols-2 gap-2">
              <button type="button" className="apx-studio-stop-button" disabled={saving} onClick={() => void onCapture(() => desktopBridge.studio.stopRecording(backend), 'Capture could not stop.')}><Square size={13} />Stop</button>
              <button type="button" className="apx-studio-tool-button" disabled={saving || Boolean(snapshot.runtime.nativeStarting)} onClick={() => void onCapture(
                () => status === 'paused' ? desktopBridge.studio.resumeRecording(backend) : desktopBridge.studio.pauseRecording(backend), 'Could not change the capture state.')}>
                {status === 'paused' ? <Play size={13} /> : <Pause size={13} />}{status === 'paused' ? 'Resume' : 'Pause'}
              </button>
            </div> : <button type="button" className="apx-studio-primary-button w-full" disabled={saving || captureBusy || !snapshot.runtime.engineAvailable || !snapshot.runtime.sourceSelected}
              title={!snapshot.runtime.sourceSelected ? 'Select a source before starting capture.' : disconnectedCameras.length ? 'Unavailable sources will be omitted until reconnected.' : undefined} onClick={() => void startRecordingFromWorkspace()}>
              <Video size={14} />{status === 'stopping' ? 'Finalizing' : !native && snapshot.settings.capturePreference === 'moments' ? 'Start replay buffer' : 'Start recording'}
            </button>}
            {native ? <div className="space-y-2">
              <label className="flex items-center gap-2 text-muted">
                <input type="checkbox" checked={snapshot.settings.nativeRemux} disabled={saving || captureBusy}
                  onChange={(event) => onSave({ nativeRemux: event.target.checked })} /> Remux to standard MP4 after recording
              </label>
              <p className="text-muted">{snapshot.runtime.reason.replace(/_/g, ' ')}</p>
              <label className="flex items-center gap-2 text-muted">
                <input type="checkbox" checked={snapshot.settings.capturePreference === 'both'} disabled={saving || captureBusy}
                  onChange={(event) => onSave({ capturePreference: event.target.checked ? 'both' : 'full-session' })} /> Enable replay while recording
              </label>
              {snapshot.settings.capturePreference === 'both' && <div className="grid grid-cols-2 gap-2">
                <select aria-label="Native replay duration" className="apx-studio-select" value={snapshot.settings.replayDurationSeconds} disabled={saving || captureBusy}
                  onChange={(event) => onSave({ replayDurationSeconds: Number(event.target.value) })}>
                  {STUDIO_REPLAY_DURATIONS.map((seconds) => <option key={seconds} value={seconds}>{seconds < 60 ? `${seconds}s` : `${seconds / 60}m`}</option>)}
                </select>
                <button type="button" className="apx-studio-tool-button" disabled={saving || !snapshot.runtime.canSaveReplay}
                  onClick={() => void onCapture(() => desktopBridge.studio.saveReplay(backend), 'The replay could not be saved.')}><Radio size={13} />Save replay</button>
                {snapshot.runtime.nativeReplayShortcut !== null && snapshot.runtime.nativeReplayShortcut !== undefined && <p className="col-span-2 text-muted">
                  {snapshot.runtime.nativeReplayShortcut && replayShortcut?.registered ? `Replay shortcut: ${replayShortcut.accelerator}` : 'Replay shortcut is inactive.'}
                </p>}
              </div>}
              {snapshot.runtime.nativeTelemetry && <p className="text-muted">
                {snapshot.runtime.nativeTelemetry.encodedSamples} encoded · {snapshot.runtime.nativeTelemetry.repeatedFrames} repeated · {snapshot.runtime.nativeTelemetry.poolDrops} pool drops · {snapshot.runtime.nativeTelemetry.queueBytes.toLocaleString()} B queued · Hardware encoder {snapshot.runtime.nativeTelemetry.hardware}
              </p>}
              {!captureBusy && <button type="button" className="apx-studio-tool-button" disabled={saving} onClick={() => onSave({ recordingBackend: 'chromium' })}>Use Compatibility</button>}
            </div> : <><label className="flex items-center gap-2">
              <input type="checkbox" checked={snapshot.settings.capturePreference === 'both' || snapshot.settings.capturePreference === 'moments'} disabled={saving || captureBusy}
                onChange={(event) => onSave({ capturePreference: event.target.checked ? 'both' : 'full-session' })} /> Enable replay buffer
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="apx-studio-tool-button" disabled={saving || !snapshot.runtime.canSaveReplay} title={snapshot.runtime.canSaveReplay ? undefined
                : captureActive && snapshot.runtime.activeCaptureMode !== 'full-session' && activeSeconds >= snapshot.settings.replayDurationSeconds
                  ? 'This recorder cannot save a replay after the first segment expires.'
                  : 'Start a replay-enabled capture and wait for a playable segment.'}
                onClick={() => void onCapture(() => desktopBridge.studio.saveReplay(), 'The replay could not be saved.')}><Radio size={13} />Save replay</button>
            </div>
            </>}
            <div className="space-y-1">
              <button type="button" className="apx-studio-tool-button" disabled={saving || status !== 'recording' || snapshot.runtime.activeCaptureMode === 'moments'}
                title={`Save a timestamp on this recording${highlightShortcut?.registered ? ` · ${highlightShortcut.accelerator}` : ''}`}
                onClick={() => void markHighlight()}><Sparkles size={13} />Mark Highlight</button>
              {markedAt !== null && <p role="status" className="flex items-center gap-2 text-ink"><Sparkles size={14} aria-hidden="true" />Highlight marked. {mediaTimestamp(markedAt)} · Find it later in Studio.</p>}
            </div>
            <div className="space-y-1 border-t border-line pt-2">
              <p className="font-semibold">Studio Guard</p>
              <p className="text-muted">{snapshot.runtime.captureError || (!snapshot.runtime.engineAvailable ? 'Desktop capture is unavailable.'
                : !snapshot.runtime.sourceSelected ? 'Select a display, window, or camera.'
                  : snapshot.storage.availableBytes === 0 ? 'Recording storage is full.'
                    : captureActive ? (snapshot.runtime.bytesWritten ? 'Receiving and saving recording data.' : 'Waiting for recording data…')
                      : 'Source connected. Studio checks the encoder at startup.')}</p>
              <details onToggle={(event) => {
                if (event.currentTarget.open) void desktopBridge.overlay.getHistory().then((items) => setGuardHistory(items.filter((item) =>
                  item.category === 'safety' || item.category === 'performance').slice(0, 8))).catch(() => setGuardHistory([]))
              }}>
                <summary>Recent warnings</summary>
                {guardHistory.map((warning) => <p key={`${warning.key}:${warning.at}`} className="mt-1 text-muted"><strong className="text-ink">{warning.title}</strong> {warning.detail}</p>)}
                {!guardHistory.length && <p className="text-muted">No recent warnings.</p>}
              </details>
            </div>
          </div>
        </Dock></>}
      </div>
      {visibleBottomDocks.length > 0 ? <>
        <ResizeGrip axis="vertical" label="Resize bottom docks" onResize={(delta) => resize('controls', -delta)} />
        <div className="apx-capture-bottom" style={{
          height: visibleBottomDocks.every((name) => closedDocks.includes(name)) ? 36 : undefined,
          gridTemplateColumns: visibleBottomDocks.map((name) => `${dockWidths[name]} 6px`).join(' '),
        }}>
          {visibleBottomDocks.includes('scenes') && <><Dock title="Scenes" collapsed={closedDocks.includes('scenes')} onToggle={() => toggleDock('scenes')}>
            <StudioScenesDock scenes={arrangement.scenes} scene={scene} disabled={saving || captureBusy} select={(id) => void selectScene(id)}
              change={(name) => updateScene({ name })} add={() => addScene(false)} duplicate={() => addScene(true)} remove={() => void removeScene()}
              reorder={(step) => setArrangement((current) => ({ ...current, scenes: moveSceneEntry(current.scenes, current.scenes.findIndex((item) => item.id === scene.id), step) }))} />
          </Dock>
          <ResizeGrip axis="horizontal" label="Resize scenes dock" onResize={(delta) => resize('scenes', delta)} /></>}
          {visibleBottomDocks.includes('sources') && <><Dock title="Sources" collapsed={closedDocks.includes('sources')} onToggle={() => toggleDock('sources')}>
            <StudioLayersDock scene={scene} selectedLayer={selectedLayer} sourceLabel={snapshot.runtime.sourceSelected ? snapshot.runtime.sourceLabel || 'Connected video' : null}
              disabled={saving || captureBusy} select={setSelectedLayer} update={(layers) => updateScene({ layers })}
              choose={() => void chooseSource()} addCapture={(type) => void addCapture(type)} onMenu={openSourceMenu} addCamera={addCamera} addImage={(file) => void addImage(file)}
              addMedia={(file) => void addMedia(file)} addSlideshow={(files) => void addSlideshow(files)} addAudioInput={(id) => void addAudioInput(id)} />
          </Dock>
          <ResizeGrip axis="horizontal" label="Resize sources dock" onResize={(delta) => resize('sources', delta)} /></>}
          {visibleBottomDocks.includes('mixer') && <><Dock title="Audio Mixer" collapsed={closedDocks.includes('mixer')} onToggle={() => toggleDock('mixer')}>
            <StudioMixerDock runtime={snapshot.runtime} disabled={saving} onCapture={onCapture} />
          </Dock>
          <ResizeGrip axis="horizontal" label="Resize audio mixer dock" onResize={(delta) => resize('mixer', delta)} /></>}
          {visibleBottomDocks.includes('stats') && <><Dock title="Performance Statistics" collapsed={closedDocks.includes('stats')} onToggle={() => toggleDock('stats')}>
            <dl className="apx-capture-dock-scroll grid grid-cols-2 content-start gap-2 p-3">
              <dt>Resolution</dt><dd>{native ? '1080p · up to 60 fps' : `${selectedOutput.height}p · ${selectedOutput.frameRate} fps`}</dd>
              <dt>Recording format</dt><dd>{native ? 'H.264 · fragmented MP4' : `${selectedOutput.codec === 'auto' ? 'Automatic' : selectedOutput.codec.toUpperCase()} · ${selectedOutput.bitrateMbps} Mbps`}</dd>
              <dt>Capture engine</dt><dd>{native ? 'Native Experimental' : 'Compatibility · mixed audio'}</dd>
              <dt>Capture time</dt><dd>{formatDuration(captureBusy ? activeSeconds : 0)}</dd>
              <dt>Recorded data</dt><dd>{formatBytes(snapshot.runtime.bytesWritten)}</dd>
              <dt>Available storage</dt><dd>{formatBytes(snapshot.storage.availableBytes)}</dd>
              <dt>Output encode FPS</dt><dd>Unavailable · Chromium MediaRecorder does not expose it</dd>
              <dt>Hardware encoder</dt><dd>{native ? snapshot.runtime.nativeTelemetry?.hardware === 'confirmed' ? 'Confirmed' : 'Unknown' : 'Unavailable · Chromium does not report it'}</dd>
              <dt>Application CPU</dt><dd>{snapshot.system.appCpuPercent == null ? 'Unavailable' : `${snapshot.system.appCpuPercent.toFixed(1)}%`}</dd>
              <dt>System CPU</dt><dd>{snapshot.system.systemCpuPercent == null ? 'Unavailable' : `${snapshot.system.systemCpuPercent.toFixed(1)}%`}</dd>
              <dt>System memory used</dt><dd>{snapshot.system.memoryTotalBytes == null || snapshot.system.memoryAvailableBytes == null
                ? 'Unavailable' : formatBytes(snapshot.system.memoryTotalBytes - snapshot.system.memoryAvailableBytes)}</dd>
              <dt>Application memory</dt><dd>{snapshot.system.appMemoryBytes == null ? 'Unavailable' : formatBytes(snapshot.system.appMemoryBytes)}</dd>
              <dt>GPU utilization</dt><dd>Unavailable · not exposed by the current telemetry provider</dd>
              <dt>GPU memory</dt><dd>Unavailable · not exposed by the current telemetry provider</dd>
              <dt>Audio / video sync</dt><dd>Not measured</dd>
              <dt>Finalization time</dt><dd>Unavailable</dd>
              {!native && <>
                <dt>Observed source FPS</dt><dd>{snapshot.runtime.compatibilityTelemetry?.captureFps == null ? 'Unavailable' : `${snapshot.runtime.compatibilityTelemetry.captureFps.toFixed(1)} fps`}</dd>
                <dt>Composition FPS</dt><dd>{snapshot.runtime.compatibilityTelemetry?.compositionFps == null ? 'Unavailable · no active compositor' : `${snapshot.runtime.compatibilityTelemetry.compositionFps.toFixed(1)} fps`}</dd>
                <dt>Source frames missed</dt><dd>{snapshot.runtime.compatibilityTelemetry?.captureFrameDrops.toLocaleString() ?? 'Unavailable · no active compositor'}</dd>
                <dt>Composition draw cost</dt><dd>{snapshot.runtime.compatibilityTelemetry?.compositionRenderCostMs == null ? 'Unavailable · no active compositor' : `${snapshot.runtime.compatibilityTelemetry.compositionRenderCostMs.toFixed(2)} ms average`}</dd>
              </>}
              {snapshot.runtime.nativeTelemetry && <>
                <dt>Measured capture FPS</dt><dd>{snapshot.runtime.nativeTelemetry.captureFps == null ? 'Unavailable' : `${snapshot.runtime.nativeTelemetry.captureFps.toFixed(1)} fps`}</dd>
                <dt>Measured encoded FPS</dt><dd>{snapshot.runtime.nativeTelemetry.encodedFps == null ? 'Unavailable' : `${snapshot.runtime.nativeTelemetry.encodedFps.toFixed(1)} fps`}</dd>
                <dt>Encoded samples</dt><dd>{snapshot.runtime.nativeTelemetry.encodedSamples.toLocaleString()}</dd>
                <dt>Capture pool drops</dt><dd>{snapshot.runtime.nativeTelemetry.poolDrops.toLocaleString()}</dd>
                <dt>Repeated frames</dt><dd>{snapshot.runtime.nativeTelemetry.repeatedFrames.toLocaleString()}</dd>
                <dt>Encoder queue</dt><dd>{formatBytes(snapshot.runtime.nativeTelemetry.queueBytes)}</dd>
              </>}
            </dl>
            {!native && <div className="border-t border-line p-2"><button type="button" className="apx-studio-tool-button w-full justify-center" onClick={() => setOutputOpen(true)}>Configure recording output</button></div>}
          </Dock><ResizeGrip axis="horizontal" label="Resize performance statistics dock" onResize={(delta) => resize('stats', delta)} /></>}
          {visibleBottomDocks.includes('controls') && <Dock title="Controls" collapsed={closedDocks.includes('controls')} onToggle={() => toggleDock('controls')}>
            <div className="apx-capture-dock-scroll space-y-2 p-3">
              <p className="text-muted">{status === 'recording' ? 'Recording' : status === 'paused' ? 'Paused' : status === 'buffering' ? 'Replay buffer active' : status === 'stopping' ? 'Finalizing' : 'Ready to capture'}</p>
              {captureActive || snapshot.runtime.nativeStarting
                ? <div className="grid grid-cols-2 gap-2">
                    <button type="button" className="apx-studio-stop-button w-full" disabled={saving} onClick={() => void onCapture(() => desktopBridge.studio.stopRecording(backend), 'Capture could not stop.')}><Square size={13} />Stop</button>
                    <button type="button" className="apx-studio-tool-button" disabled={saving || Boolean(snapshot.runtime.nativeStarting)} onClick={() => void onCapture(
                      () => status === 'paused' ? desktopBridge.studio.resumeRecording(backend) : desktopBridge.studio.pauseRecording(backend), 'Could not change the capture state.')}>
                      {status === 'paused' ? <Play size={13} /> : <Pause size={13} />}{status === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                  </div>
                : <button type="button" className="apx-studio-primary-button w-full" disabled={saving || captureBusy || !snapshot.runtime.engineAvailable || !snapshot.runtime.sourceSelected} onClick={() => void startRecordingFromWorkspace()}><Video size={14} />Start Recording</button>}
              <button type="button" className="apx-studio-tool-button w-full justify-center" onClick={() => setSettingsOpen(true)}><Settings2 size={14} />Studio Settings</button>
              {captureActive && <div className="grid grid-cols-2 gap-2">
                <button type="button" className="apx-studio-tool-button" disabled={saving || !snapshot.runtime.canSaveReplay} onClick={() => void onCapture(() => desktopBridge.studio.saveReplay(backend), 'The replay could not be saved.')}><Radio size={13} />Save Replay</button>
                <button type="button" className="apx-studio-tool-button" disabled={saving || status !== 'recording' || snapshot.runtime.activeCaptureMode === 'moments'} onClick={() => void markHighlight()}><Sparkles size={13} />Highlight</button>
              </div>}
            </div>
          </Dock>}
        </div>
      </> : null}
    </div> : null}

    {view === 'library' ? <section aria-label="Studio library" className="apx-studio-view-enter apx-studio-library min-h-0 flex-1 overflow-hidden p-3 sm:p-4">
      <section className="flex h-full min-h-0 flex-col border border-line bg-surface/75">
        <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2"><div className="mr-auto flex items-center gap-2"><Library size={15} className="text-accent" /><h1 className="text-xs font-semibold">Studio Library</h1><AttachEvidence module="Studio" read={()=>runtimeCard(snapshot.runtime)}/><span className="text-[0.625rem] text-muted">{snapshot.recordings.length}</span></div><label className="relative"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search recordings" aria-label="Search recordings" className="apx-studio-input w-44 pl-8" /></label><select value={libraryFilter} onChange={(event) => setLibraryFilter(event.target.value as typeof libraryFilter)} aria-label="Filter recordings" className="apx-studio-select"><option value="all">All media</option><option value="favorites">Favorites</option><option value="ready">Ready</option><option value="incomplete">Incomplete</option></select><select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="Sort recordings" className="apx-studio-select"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="largest">Largest</option></select>{snapshot.storage.scope === 'folder' ? <button type="button" className="apx-studio-tool-button" onClick={() => void onCapture(() => desktopBridge.studio.openRecordingsDirectory(), 'The recordings folder could not be opened.')}><HardDrive size={12} />Open folder</button> : null}<label className="apx-studio-tool-button cursor-pointer"><Plus size={13} />Import video<input type="file" accept="video/*" className="sr-only" onChange={(event) => { void importMedia(event.target.files?.[0]); event.currentTarget.value = '' }} /></label></header>
        <div className="min-h-0 flex-1 overflow-auto">
          {recordings.length ? <div className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-2 xl:grid-cols-3">{recordings.map((recording) => <article key={recording.id} className="flex min-h-[98px] min-w-0 items-center gap-3 rounded-lg border border-line bg-card/65 p-3"><div className="grid h-14 w-20 shrink-0 place-items-center border border-line bg-background/80 text-muted"><FileVideo2 size={22} /></div><div className="min-w-0 flex-1"><h2 className="truncate text-xs font-medium text-ink">{recording.name}</h2><AttachEvidence module="Studio" read={()=>recordingCard(recording)}/><p className="mt-1 truncate text-[0.625rem] text-muted">{recording.extension} · {formatBytes(recording.sizeBytes)}{recording.durationSeconds === null ? '' : ` · ${formatDuration(recording.durationSeconds)}`}</p><p className="mt-1 text-[0.5625rem] text-muted">{recording.status === 'ready' ? 'Ready' : recording.status === 'failed' ? 'Failed' : recording.status === 'interrupted' ? 'Interrupted' : recording.status}</p>{recording.highlights.length ? <p className="mt-1 text-[0.5625rem] text-accent">{recording.highlights.length} marked moment{recording.highlights.length === 1 ? '' : 's'}</p> : null}</div><div className="flex shrink-0 flex-col gap-1"><button type="button" className={compactButton} aria-label={`${favorites.has(recording.id) ? 'Remove' : 'Add'} ${recording.name} ${favorites.has(recording.id) ? 'from' : 'to'} favorites`} title={favorites.has(recording.id) ? 'Remove favorite' : 'Add favorite'} onClick={() => setFavorites((previous) => { const next = new Set(previous); if (next.has(recording.id)) next.delete(recording.id); else next.add(recording.id); return next })}>{favorites.has(recording.id) ? <span className="text-accent">★</span> : <span>☆</span>}</button><button type="button" className={compactButton} aria-label={`Download ${recording.name}`} title="Download" onClick={() => void previewRecording(recording)}><Download size={13} /></button>{snapshot.storage.scope === 'browser-origin' ? <button type="button" className={compactButton} aria-label={`Open ${recording.name} in editor`} title="Open in editor" onClick={() => setProjectRecording(recording)}><Clapperboard size={13} /></button> : null}{snapshot.storage.scope === 'browser-origin' && recording.backend !== 'native' ? <button type="button" className={compactButton} aria-label={`Delete ${recording.name}`} title="Delete" onClick={() => { if (window.confirm(`Delete “${recording.name}” from your APX Studio library?`)) void onCapture(() => desktopBridge.studio.deleteRecording(recording.id), 'This recording could not be deleted.') }}><Trash2 size={13} /></button> : null}</div></article>)}</div> : <div className="grid h-full place-items-center p-5 text-center"><div><Clapperboard size={22} className="mx-auto text-muted" /><p className="mt-3 text-xs font-medium text-ink">{query || libraryFilter !== 'all' ? 'No media matches this view.' : 'Your library is empty.'}</p><p className="mt-1 text-[0.625rem] text-muted">Start a capture or import a video file to build your library.</p></div></div>}
        </div>
        <footer className="flex shrink-0 items-center gap-2 border-t border-line px-3 py-2"><HardDrive size={12} className="text-muted" /><span className="text-[0.625rem] text-muted">{snapshot.storage.scope === 'browser-origin' ? 'Studio storage estimate' : snapshot.storage.label ?? 'Local recordings folder'} · {formatBytes(snapshot.storage.availableBytes)} available</span><span className="ml-auto text-[0.625rem] text-muted">{snapshot.storage.scope === 'browser-origin' ? 'Stored in APX Desktop' : 'Local files'}</span></footer>
      </section>
    </section> : null}

    {sourceMenu && <StudioSourceMenu {...sourceMenu} layers={scene.layers}
      source={scene.layers.find((layer) => layer.id === sourceMenu.id)?.kind === 'video' ? sourceSize : undefined} disabled={saving || captureBusy}
      update={(layers) => updateScene({ layers })} select={setSelectedLayer} close={closeSourceMenu} inspect={(mode) => {
        setSourceInspector({ id: sourceMenu.id, mode })
        if (foundation === 'simple') onSave({ foundation: 'custom' })
      }} />}
    {sourceInspector && selectedInspectorLayer && <div ref={sourceInspectorRef} role="dialog" aria-modal="true" aria-labelledby="studio-transform-title"
      className="fixed inset-0 z-[155] grid place-items-center bg-black/60 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setSourceInspector(null) }}>
      <section className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl border border-line bg-card p-4 shadow-2xl">
        <header className="mb-3 flex items-center justify-between gap-2"><div><p className="text-[10px] uppercase tracking-[.15em] text-accent">Source properties</p><h2 id="studio-transform-title" className="mt-1 text-sm font-semibold">{sourceInspector.mode === 'transform' ? 'Edit transform' : sourceInspector.mode === 'filters' ? 'Filters' : 'Properties'}</h2></div>
          <button type="button" className={compactButton} aria-label="Close source properties" onClick={() => setSourceInspector(null)}><X size={14} /></button></header>
        <StudioSourceInspector layer={selectedInspectorLayer} mode={sourceInspector.mode}
          source={selectedInspectorLayer.kind === 'video' ? sourceSize : undefined}
          primaryCamera={selectedInspectorLayer.kind === 'video' && scene.input === 'camera'} disabled={saving || captureBusy}
          patch={(change) => updateScene({ layers: patchSceneLayer(scene.layers, selectedInspectorLayer.id, change) })}
          onError={onError} snapSensitivity={snapSensitivity} onSnapSensitivityChange={setSnapSensitivity}
          rotationSnapping={rotationSnapping} onRotationSnappingChange={setRotationSnapping} />
      </section>
    </div>}
    {active ? <StudioSourcePicker onError={onError} /> : null}
    {active && view === 'library' && projectRecording ? <NewProjectDialog initialName={projectRecording.name}
      onCreate={(name, thumbnail) => createRecordingProject(projectRecording, name, thumbnail)}
      onClose={() => setProjectRecording(null)} /> : null}
    {editorOpened ? <section hidden={view !== 'editor'} aria-label="Studio editor" className="apx-studio-view-enter min-h-0 flex-1 overflow-hidden">
      <Suspense fallback="Loading editor…"><StudioVideoEditor key={editorProject?.id ?? 'projects'} active={active && view === 'editor'} initialProject={editorProject} recordings={snapshot.recordings}
        onBack={() => setView('library')} getRecordingBlob={getRecordingBlob} highlightDefaults={highlightDefaults} /></Suspense>
    </section> : null}

    <footer className="apx-studio-statusbar flex min-h-8 shrink-0 flex-wrap items-center gap-x-4 gap-y-0.5 border-t border-line bg-surface/70 px-3 py-1 text-[0.6875rem] text-muted">
      <span className="flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${captureActive ? 'bg-accent' : 'bg-muted'}`} />{status === 'idle' ? snapshot.runtime.sourceSelected ? 'Source connected' : 'No source' : status === 'stopping' ? 'Finalizing' : status === 'buffering' ? 'Replay active' : status === 'paused' ? 'Paused' : 'Recording'}</span>
      <span>{native ? 'Native — Experimental' : 'Compatibility — Chromium'}</span>
      {captureBusy ? <><span className="font-mono tabular-nums">{formatDuration(activeSeconds)}</span><span>{formatBytes(snapshot.runtime.bytesWritten)} written</span></> : null}
      <span>Library free · {formatBytes(snapshot.storage.availableBytes)} est.</span>
      {isAdvanced ? <>
        {snapshot.runtime.mimeType ? <span title="Chromium does not identify the hardware backend">Format · {snapshot.runtime.mimeType}</span> : null}
        {snapshot.system.appCpuPercent !== undefined ? <span>APX CPU · {snapshot.system.appCpuPercent.toFixed(1)}%</span> : null}
      </> : null}
      <button type="button" className="ml-auto inline-flex items-center gap-1 text-muted hover:text-ink" onClick={() => setSettingsOpen(true)}><Gauge size={12} />Workspace</button>
    </footer>

    {outputOpen ? <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setOutputOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="studio-output-title" className="w-full max-w-md rounded-xl border border-line bg-card">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 id="studio-output-title" className="text-sm font-semibold">Recording output</h2>
          <button type="button" className={compactButton} aria-label="Close recording output" onClick={() => setOutputOpen(false)}><X size={14} /></button>
        </header>
        <StudioOutputControls snapshot={snapshot} disabled={saving || captureBusy} onChange={(output) => onSave({ output })} />
        <div className="space-y-2 border-t border-line p-3 text-xs text-muted">
          <p>Chromium selects the encoder and rate control. Its active hardware backend, GPU usage, and dropped-frame counts are unavailable here.</p>
          <p>Audio uses a single mixed track from enabled sources.</p>
          <p className="break-all">{snapshot.settings.recordingsDirectory ? `Folder copy · ${snapshot.settings.recordingsDirectory}` : 'Destination · Local Studio Library'}</p>
          <button type="button" className="apx-studio-tool-button" disabled={saving || captureBusy} onClick={() => void onCapture(() => desktopBridge.studio.chooseRecordingsDirectory(), 'The recording folder picker could not be opened.')}>Choose copy folder</button>
        </div>
      </section>
    </div> : null}

    {settingsOpen ? <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false) }}><section role="dialog" aria-modal="true" aria-labelledby="studio-settings-title" className="flex max-h-[86vh] w-full max-w-2xl flex-col rounded-xl border border-line bg-card"><header className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3"><div><p className="text-[0.5625rem] uppercase tracking-[.18em] text-accent">APX Studio</p><h2 id="studio-settings-title" className="mt-1 text-sm font-semibold">Workspace settings</h2></div><button type="button" className={compactButton} onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X size={14} /></button></header><div className="space-y-5 overflow-y-auto p-4"><fieldset><legend className="text-[0.625rem] font-semibold uppercase tracking-[.13em] text-muted">Foundation</legend><div className="mt-2 grid grid-cols-3 gap-1">{foundations.map((option) => <button key={option.id} type="button" aria-pressed={foundation === option.id} className={`border px-2 py-2 text-[0.625rem] ${foundation === option.id ? 'border-accent/35 bg-accent-muted text-white' : 'border-line text-muted'}`} onClick={() => onSave({ foundation: option.id })}>{option.label}</button>)}</div><p className="mt-2 text-[0.625rem] text-muted">{foundations.find((option) => option.id === foundation)?.tagline}</p></fieldset>
      <label className="block text-xs text-muted">
        Recording engine
        <select className="apx-studio-select mt-2 w-full" value={snapshot.settings.recordingBackend} disabled={saving || captureBusy}
          onChange={(event) => onSave({ recordingBackend: event.target.value as StudioSettings['recordingBackend'] })}>
          <option value="auto">Automatic</option>
          <option value="native" disabled={!snapshot.runtime.nativeAvailable}>Native — Experimental{snapshot.runtime.nativeAvailable ? '' : ' (unavailable)'}</option>
          <option value="chromium">Compatibility — Chromium</option>
        </select>
        <span className="mt-2 block">Automatic uses Compatibility. Native records a display or window with optional WASAPI audio. Compatibility supports webcam scenes and replay without a full recording.</span>
      </label>
      {!native && <><label className="block text-[0.625rem] font-semibold uppercase tracking-[.13em] text-muted">
        Automatic recording preference
        <select className="apx-studio-select mt-2 w-full" value={snapshot.settings.performancePreference ?? 'balanced'} disabled={saving || captureActive}
          onChange={(event) => onSave({ performancePreference: event.target.value as StudioSettings['performancePreference'] })}>
          <option value="gameplay-first">Gameplay first</option>
          <option value="balanced">Balanced</option>
          <option value="quality-first">Quality first</option>
        </select>
      </label>
      <label className="block text-[0.625rem] font-semibold uppercase tracking-[.13em] text-muted">Capture mode<select className="apx-studio-select mt-2 w-full" value={snapshot.settings.capturePreference ?? 'full-session'} onChange={(event) => onSave({ capturePreference: event.target.value as StudioSettings['capturePreference'] })}><option value="full-session">Full recording</option><option value="moments">Replay buffer</option><option value="both">Recording + replay</option></select></label><label className="block text-[0.625rem] font-semibold uppercase tracking-[.13em] text-muted">Replay window<select className="apx-studio-select mt-2 w-full" value={snapshot.settings.replayDurationSeconds} onChange={(event) => onSave({ replayDurationSeconds: Number(event.target.value) as StudioSettings['replayDurationSeconds'] })}>{[15, 30, 45, 60, 90, 120, 180, 300, 600].map((time) => <option key={time} value={time}>{time < 60 ? `${time} seconds` : `${time / 60} minutes`}</option>)}</select></label><section className="border-t border-line pt-4" aria-labelledby="studio-game-events-title"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 id="studio-game-events-title" className="text-[0.625rem] font-semibold uppercase tracking-[.13em] text-muted">Game Events</h3><p className="mt-1 text-[0.625rem] text-muted">Manual markers are local and available for every game. Automatic capture stays off until a verified provider exists.</p></div><span className="rounded border border-line px-2 py-1 text-[0.5625rem] text-muted">Current selection · {activeGame.name}{detectedGame&&' · Detected '+detectedGame}</span></div><div className="mt-3 grid gap-2 sm:grid-cols-2">{games.map((game) => { const providers = GAME_EVENT_ADAPTERS.filter((adapter) => adapter.id !== 'apx-manual' && adapter.gameIds.includes(game.id)); const provider = providers[0]; const status = provider?.availability ?? 'unavailable'; const statusLabel = status === 'candidate' ? 'Candidate' : status === 'available' ? 'Available' : status === 'not-integrated' ? 'Not connected' : 'Unavailable'; return <article key={game.id} className="min-w-0 border border-line bg-surface/70 p-3"><div className="flex items-center justify-between gap-2"><h4 className="truncate text-[0.625rem] font-medium text-ink">{game.name}</h4><span className={`shrink-0 rounded border px-1.5 py-0.5 text-[0.5rem] ${status === 'candidate' ? 'border-amber-500/25 text-amber-200' : status === 'available' ? 'border-emerald-500/25 text-emerald-200' : 'border-line text-muted'}`}>{statusLabel}</span></div><p className="mt-1 text-[0.5625rem] leading-4 text-muted">{provider?.availabilityDetails ?? 'No APX-verified live event adapter.'}</p>{provider?.supportedEvents.length ? <div className="mt-2 flex flex-wrap gap-1">{provider.supportedEvents.map((eventType) => <span key={eventType} className="rounded border border-line px-1.5 py-0.5 text-[0.5rem] text-muted">{eventType.replaceAll('_', ' ')}</span>)}</div> : <p className="mt-2 text-[0.5625rem] text-muted">No automatic event options are enabled or shown.</p>}</article> })}</div><p className="mt-3 rounded border border-line bg-surface/70 p-2.5 text-[0.5625rem] leading-4 text-muted">Manual Mark creates a recording-relative local event marker. It does not detect gameplay, create replay footage, upload data, or share team metadata.</p></section></>}<fieldset className="grid gap-2 border-t border-line pt-3">
        <legend className="pr-2 text-xs font-semibold text-ink">Capture panels</legend>
        <p className="text-xs text-muted">Shown panels depend on the workspace mode and recording engine.</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(dockLabels).map(([name, label]) => <label key={name} className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={!hiddenDocks.includes(name)}
              onChange={(event) => {
                const visible = event.target.checked
                setHiddenDocks((current) => visible ? current.filter((entry) => entry !== name) : [...current, name])
              }} />
            {label}
          </label>)}
        </div>
      </fieldset><fieldset className="grid gap-2 border-t border-line pt-3">
        <legend className="pr-2 text-xs font-semibold text-ink">Tab order</legend>
        {tabOrder.map((id, index) => <div key={id} className="flex items-center gap-2 text-xs text-muted">
          <span className="mr-auto">{destinations[id].label}</span>
          <button type="button" className={compactButton} aria-label={`Move ${destinations[id].label} left`} disabled={index === 0} onClick={() => moveTab(id, index - 1)}><ChevronLeft size={14} /></button>
          <button type="button" className={compactButton} aria-label={`Move ${destinations[id].label} right`} disabled={index === tabOrder.length - 1} onClick={() => moveTab(id, index + 1)}><ChevronRight size={14} /></button>
        </div>)}
        <button type="button" className="apx-studio-tool-button justify-self-start" onClick={() => setTabOrder(defaultTabOrder)}>Reset tab order</button>
      </fieldset><div className="flex items-center justify-between border-t border-line pt-3"><button type="button" className="apx-studio-tool-button" onClick={() => { setLayout({ ...defaultLayout }); setClosedDocks([]) }}><RotateCcw size={12} />Reset layout</button><span className="text-[0.5625rem] text-muted">Panel sizes save on this device</span></div></div></section></div> : null}
    {fullscreenError ? <div role="status" className="fixed bottom-9 left-1/2 z-50 -translate-x-1/2 border border-accent/35 bg-accent-muted px-3 py-2 text-[0.6875rem] text-ink">{fullscreenError}</div> : null}
  </div>
}
