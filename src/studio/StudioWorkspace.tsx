import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { AudioLines, ChevronDown, ChevronRight, Clapperboard, Download, Eye, EyeOff, FileVideo2, Gauge, HardDrive, Library, Maximize2, Minus, MoreHorizontal, Pause, Play, Plus, Radio, RotateCcw, Search, Settings2, Sparkles, Square, Trash2, Video, Volume2, VolumeX, X } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import type { StudioFoundation, StudioRecordingFile, StudioSettings, StudioSnapshot } from './types.ts'
import { StudioVideoEditor } from './StudioVideoEditor.tsx'
import { assetFromRecording, createEditorProject } from './editorModel.ts'
import { saveEditorProject } from './editorStore.ts'
import type { EditorProject } from './editorTypes.ts'
import { gameById, games } from '../data/library.ts'
import { GAME_EVENT_ADAPTERS } from './gameEvents.ts'
import type { GameId } from '../types/index.ts'

type View = 'capture' | 'library' | 'editor'
type Props = {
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
  { id: 'simple', label: 'Simple', tagline: 'We do the work for you.' },
  { id: 'custom', label: 'Custom', tagline: 'We configure your system. You configure your space.' },
  { id: 'advanced', label: 'Advanced', tagline: 'Your control. Your Studio.' },
]

const layoutKey = 'apx-studio-layout-v1'
const favoritesKey = 'apx-studio-favorites-v1'
const defaultLayout = { scenes: 174, inspector: 246, controls: 180 }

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
    }
  } catch { return { ...defaultLayout } }
}

function readFavorites() {
  try {
    const value = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]')
    return new Set<string>(Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
  } catch { return new Set<string>() }
}

function Dock({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  return <section className={`apx-studio-dock flex min-h-0 min-w-0 flex-col overflow-hidden border border-[#29292e] bg-[#131316] ${className}`} aria-label={title}>
    <header className="flex h-9 shrink-0 items-center justify-between border-b border-[#26262b] px-3"><h2 className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#b8b8c2]">{title}</h2></header>
    {children}
  </section>
}

function AudioMeter({ enabled }: { enabled: boolean }) {
  const [level, setLevel] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let id: number | undefined
    const sample = () => setLevel(desktopBridge.studio.getAudioLevel() ?? 0)
    const syncVisibility = () => {
      if (document.visibilityState !== 'visible') {
        if (id !== undefined) window.clearInterval(id)
        id = undefined
        return
      }
      if (id === undefined) {
        sample()
        id = window.setInterval(sample, 100)
      }
    }
    document.addEventListener('visibilitychange', syncVisibility)
    syncVisibility()
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      if (id !== undefined) window.clearInterval(id)
    }
  }, [enabled])
  const visibleLevel = enabled && document.visibilityState === 'visible' ? level : 0
  return <div className="flex h-2 items-center gap-[2px]" role="meter" aria-label="Measured shared audio level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(visibleLevel * 100)}>
    {Array.from({ length: 22 }, (_, index) => {
      const threshold = (index + 1) / 22
      const color = threshold > .87 ? 'bg-red-400' : threshold > .72 ? 'bg-amber-300' : 'bg-emerald-400'
      return <span key={index} className={`h-full flex-1 rounded-[1px] ${visibleLevel >= threshold ? color : 'bg-white/[.08]'}`} />
    })}
  </div>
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

export function StudioWorkspace({ snapshot, gameId, playerId, saving, activeSeconds, onSave, onCapture, onError }: Props) {
  const [view, setView] = useState<View>('capture')
  const [editorProject, setEditorProject] = useState<EditorProject | null>(null)
  const [layout, setLayout] = useState(readLayout)
  const [favorites, setFavorites] = useState(readFavorites)
  const [previewEnabled, setPreviewEnabled] = useState(true)
  const [previewScale, setPreviewScale] = useState(1)
  const [query, setQuery] = useState('')
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'favorites' | 'ready' | 'incomplete'>('all')
  const [sort, setSort] = useState<'newest' | 'oldest' | 'largest'>('newest')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [scenesCollapsed, setScenesCollapsed] = useState(false)
  const [audioGain, setAudioGain] = useState(snapshot.runtime.audioGain)
  const [fullscreenError, setFullscreenError] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const previewRef = useRef<HTMLDivElement>(null)
  const isElectron = desktopBridge.isAvailable
  const getRecordingBlob = useCallback((id: string) => desktopBridge.studio.getRecordingBlob(id), [])
  const foundation = snapshot.settings.foundation ?? 'simple'
  const isAdvanced = foundation === 'advanced'
  const showDocks = foundation !== 'simple'
  const captureActive = snapshot.runtime.recordingState === 'recording' || snapshot.runtime.recordingState === 'buffering' || snapshot.runtime.recordingState === 'paused'
  const displayStream = desktopBridge.studio.getPreviewStream()
  const activeGame = gameById(gameId)

  useEffect(() => {
    localStorage.setItem(layoutKey, JSON.stringify(layout))
  }, [layout])
  useEffect(() => {
    localStorage.setItem(favoritesKey, JSON.stringify([...favorites]))
  }, [favorites])
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    if (video.srcObject !== displayStream) video.srcObject = displayStream
    if (displayStream && previewEnabled) void video.play().catch(() => undefined)
    else video.pause()
  }, [displayStream, previewEnabled, view])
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
    setLayout((previous) => ({ ...previous, [key]: Math.min(key === 'controls' ? 280 : key === 'scenes' ? 320 : 360, Math.max(key === 'controls' ? 132 : key === 'scenes' ? 132 : 204, previous[key] + delta)) }))
  }

  async function chooseSource() {
    await onCapture(() => desktopBridge.studio.selectSource(), 'The browser source picker could not be opened.')
  }

  async function releaseSource() {
    await onCapture(() => desktopBridge.studio.releaseSource(), 'The source could not be released.')
  }

  async function startRecordingFromWorkspace() {
    if (!snapshot.runtime.sourceSelected) {
      const selected = await onCapture(() => desktopBridge.studio.selectSource(), 'The browser source picker could not be opened.')
      if (!selected) return
    }
    await onCapture(() => desktopBridge.studio.startRecording({ gameId, playerId }), 'Studio could not start recording.')
  }

  async function previewRecording(recording: StudioRecordingFile) {
    try {
      const blob = await desktopBridge.studio.getRecordingBlob(recording.id)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${recording.name}.${recording.extension.toLowerCase()}`
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'This recording could not be downloaded.') }
  }

  async function openEditor(recording: StudioRecordingFile) {
    if (isElectron) { onError('The native desktop library does not yet expose media to the browser editor.'); return }
    try {
      const next = createEditorProject(recording.name, assetFromRecording(recording))
      await saveEditorProject(next)
      setEditorProject(next)
      setView('editor')
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'An editor project could not be created for this recording.') }
  }

  async function importMedia(file: File | undefined) {
    if (!file) return
    if (isElectron) { onError('Media import is available in APX Web.'); return }
    await onCapture(() => desktopBridge.studio.importVideo(file), 'This video could not be imported into the Studio library.')
  }

  function setGain(value: number) {
    try { desktopBridge.studio.setAudioGain(value); setAudioGain(value) }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'The browser could not update the captured audio level.') }
  }

  async function toggleFullscreen() {
    try {
      if (!document.fullscreenElement) await previewRef.current?.requestFullscreen()
      else await document.exitFullscreen()
    } catch { setFullscreenError('Fullscreen preview could not start in this window.') }
  }

  const compactButton = 'apx-studio-icon-button'
  const status = snapshot.runtime.recordingState
  const titleFor = { capture: 'Capture', library: 'Library', editor: 'Editor' }

  return <div className="apx-studio-workspace h-full min-h-0 w-full overflow-hidden bg-[#0b0b0d] text-[#ededf0]" style={{ '--studio-scenes-width': `${layout.scenes}px`, '--studio-inspector-width': `${layout.inspector}px`, '--studio-controls-height': `${layout.controls}px` } as CSSProperties}>
    <header className="apx-studio-topnav flex h-11 shrink-0 items-center gap-3 border-b border-[#29292e] bg-[#111114] px-2.5 sm:px-3">
      <div className="flex min-w-0 items-center gap-2 border-r border-[#2a2a30] pr-3"><span className="hidden text-xs font-semibold tracking-wide text-[#e8e8ec] sm:inline">STUDIO</span></div>
      <nav className="flex min-w-0 items-center gap-0.5" aria-label="Studio destinations">{(['capture', 'library', 'editor'] as View[]).map((item) => <button key={item} type="button" aria-current={view === item ? 'page' : undefined} onClick={() => setView(item)} className={`apx-studio-navitem ${view === item ? 'is-active' : ''}`}>{item === 'capture' ? <Video size={13} /> : item === 'library' ? <Library size={13} /> : <Clapperboard size={13} />}<span>{titleFor[item]}</span></button>)}</nav>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {view === 'capture' ? <button type="button" className="apx-studio-tool-button hidden sm:inline-flex" onClick={() => void chooseSource()} disabled={saving || captureActive}>{snapshot.runtime.sourceSelected ? 'Change source' : 'Select source'}</button> : null}
        <label className="hidden items-center gap-1.5 text-[10px] text-[#a5a5af] sm:flex"><span>Foundation</span><select value={foundation} disabled={saving} onChange={(event) => onSave({ foundation: event.target.value as StudioFoundation })} className="apx-studio-select">{foundations.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}</select></label>
        <button type="button" className={compactButton} aria-label="Studio settings" title="Studio settings" onClick={() => setSettingsOpen(true)}><Settings2 size={15} /></button>
      </div>
    </header>

    {view === 'capture' ? <div role="region" aria-label="Studio capture workspace" className={`apx-studio-grid min-h-0 flex-1 ${showDocks ? 'has-docks' : 'simple-layout'} ${scenesCollapsed ? 'scenes-collapsed' : ''}`} style={{ gridTemplateColumns: showDocks ? `${scenesCollapsed ? '46px' : 'var(--studio-scenes-width)'} 5px minmax(0,1fr) 5px var(--studio-inspector-width)` : 'minmax(0,1fr)', gridTemplateRows: `minmax(0,1fr) 5px var(--studio-controls-height)` }}>
      {showDocks ? <><Dock title="Scenes" className="studio-scenes-dock"><div className="flex items-center justify-between border-b border-[#26262b] px-3 py-2"><span className="text-[10px] text-[#92929c]">1 scene</span><button type="button" className={compactButton} onClick={() => setScenesCollapsed((value) => !value)} aria-label={scenesCollapsed ? 'Expand scenes dock' : 'Collapse scenes dock'}>{scenesCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</button></div>{!scenesCollapsed ? <button type="button" className="mx-2 mt-2 flex items-center gap-2 rounded border border-[#602130] bg-[#37131e] px-2.5 py-2 text-left text-xs text-[#f2e9ed]" aria-current="true"><span className="h-1.5 w-1.5 rounded-full bg-[#ed1744]" />Browser capture</button> : null}<p className="mt-auto border-t border-[#26262b] px-3 py-2 text-[10px] leading-4 text-[#777780]">One browser source per capture.</p></Dock>
        <ResizeGrip axis="horizontal" label="Resize scenes dock" onResize={(delta) => resize('scenes', delta)} />
      </> : null}

      <section className="apx-studio-preview-pane flex min-h-0 min-w-0 flex-col" aria-label="Capture preview">
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border border-[#29292e] bg-[#131316] px-3"><div className="flex min-w-0 items-center gap-2"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${captureActive ? 'bg-[#ed1744]' : snapshot.runtime.sourceSelected ? 'bg-emerald-400' : 'bg-[#6e6e78]'}`} /><span className="truncate text-[11px] text-[#b9b9c2]">{snapshot.runtime.sourceSelected ? snapshot.runtime.sourceLabel || 'Browser capture source' : 'Preview'}</span>{snapshot.runtime.sourceWidth && snapshot.runtime.sourceHeight ? <span className="shrink-0 text-[10px] text-[#777780]">{snapshot.runtime.sourceWidth} × {snapshot.runtime.sourceHeight}</span> : null}</div><div className="flex shrink-0 items-center gap-1"><button type="button" className="apx-studio-tool-button" aria-label="Zoom preview out" title="Zoom out" onClick={() => setPreviewScale((value) => Math.max(.5, value - .1))}><Minus size={12} /></button><button type="button" className="apx-studio-tool-button" onClick={() => setPreviewScale(1)} title="Fit to window">Fit</button><button type="button" className="apx-studio-tool-button" aria-label="Zoom preview in" title="Zoom in" onClick={() => setPreviewScale((value) => Math.min(1.5, value + .1))}><Plus size={12} /></button><button type="button" className={compactButton} title={previewEnabled ? 'Disable preview' : 'Enable preview'} aria-label={previewEnabled ? 'Disable preview' : 'Enable preview'} onClick={() => setPreviewEnabled((value) => !value)}>{previewEnabled ? <Eye size={14} /> : <EyeOff size={14} />}</button><button type="button" className={compactButton} title="Fullscreen preview" aria-label="Fullscreen preview" onClick={() => void toggleFullscreen()}><Maximize2 size={14} /></button></div></div>
        <div ref={previewRef} className="apx-studio-preview-canvas flex min-h-0 flex-1 items-center justify-center overflow-hidden border-x border-b border-[#29292e] bg-[#050506]">
          {snapshot.runtime.sourceSelected && previewEnabled ? <video ref={videoRef} autoPlay muted playsInline className="max-h-full max-w-full object-contain" style={{ transform: `scale(${previewScale})` }} aria-label="Live capture preview" /> : snapshot.runtime.sourceSelected ? <div className="text-center"><EyeOff size={18} className="mx-auto text-[#666670]" /><p className="mt-2 text-[11px] text-[#777780]">Preview paused. Capture continues.</p><button type="button" className="apx-studio-tool-button mt-2" onClick={() => setPreviewEnabled(true)}>Enable preview</button></div> : <div className="text-center"><p className="text-xs text-[#c3c3ca]">No capture source selected.</p><p className="mt-1.5 text-[10px] text-[#73737d]">Add a source to begin.</p><button type="button" className="apx-studio-primary-button mt-3" disabled={saving || captureActive || !snapshot.runtime.engineAvailable} onClick={() => void chooseSource()}>Select source</button></div>}
        </div>
      </section>

      {showDocks ? <><ResizeGrip axis="horizontal" label="Resize inspector dock" onResize={(delta) => resize('inspector', -delta)} /><div className="studio-inspector flex min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
        <Dock title="Sources" className="min-h-[120px] flex-1"><div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3"><div className="flex min-w-0 items-center gap-2"><MonitorIcon /><div className="min-w-0"><p className="truncate text-xs text-[#e2e2e7]">{snapshot.runtime.sourceSelected ? snapshot.runtime.sourceLabel || 'Display / window capture' : 'No source selected'}</p><p className="mt-1 text-[10px] text-[#797983]">{snapshot.runtime.sourceSelected ? 'Browser picker source' : 'Display, window, or tab'}</p></div></div><div className="flex shrink-0 gap-1"><button type="button" className={compactButton} title={previewEnabled ? 'Hide preview' : 'Show preview'} aria-label={previewEnabled ? 'Hide preview' : 'Show preview'} onClick={() => setPreviewEnabled((value) => !value)}>{previewEnabled ? <Eye size={13} /> : <EyeOff size={13} />}</button><button type="button" className={compactButton} title="Release source" aria-label="Release source" onClick={() => void (snapshot.runtime.sourceSelected ? releaseSource() : chooseSource())} disabled={captureActive}><MoreHorizontal size={14} /></button></div></div><div className="mt-auto border-t border-[#26262b] px-3 py-2"><button type="button" className="apx-studio-tool-button w-full justify-center" onClick={() => void chooseSource()} disabled={saving || captureActive}><Plus size={12} />{snapshot.runtime.sourceSelected ? 'Replace source' : 'Add source'}</button></div></Dock>
        <Dock title="Audio mixer" className="min-h-[148px] flex-1"><div className="p-3">{snapshot.runtime.audioTrackCount > 0 ? <><div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5 truncate text-xs text-[#e1e1e6]"><AudioLines size={13} className="shrink-0 text-[#aaaab4]" />Shared system audio</span><button type="button" className={compactButton} aria-label={audioGain === 0 ? 'Unmute captured audio' : 'Mute captured audio'} onClick={() => setGain(audioGain === 0 ? .8 : 0)}>{audioGain === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}</button></div><div className="mt-3"><AudioMeter enabled={snapshot.runtime.audioTrackCount > 0} /></div><label className="mt-3 block text-[10px] text-[#94949e]">Level <span className="float-right tabular-nums">{Math.round(audioGain * 100)}%</span><input type="range" min="0" max="2" step=".05" value={audioGain} onChange={(event) => setGain(Number(event.target.value))} className="apx-studio-range mt-2" aria-label="Captured system audio level" /></label></> : <div className="py-3 text-center"><AudioLines size={16} className="mx-auto text-[#64646e]" /><p className="mt-2 text-[10px] leading-4 text-[#868690]">No system audio track was shared.</p><p className="mt-1 text-[9px] text-[#666670]">Select a source that offers audio.</p></div>}</div>{isAdvanced && snapshot.runtime.audioTrackCount > 0 ? <p className="mt-auto border-t border-[#26262b] px-3 py-2 text-[9px] text-[#777780]">Meter reflects the selected system audio track.</p> : null}</Dock>
      </div></> : null}

      <ResizeGrip axis="vertical" label="Resize recording controls dock" onResize={(delta) => resize('controls', delta)} />
      <Dock title="Recording controls" className="studio-controls-dock" >
        <div className="flex min-h-0 flex-1 flex-wrap items-center gap-3 px-3 py-2">
          <div className="min-w-[120px] flex-1"><div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${captureActive ? 'bg-[#ed1744] shadow-[0_0_8px_#ed174480]' : 'bg-[#4c4c55]'}`} /><span className="text-xs font-medium text-[#e3e3e8]">{status === 'recording' ? 'Recording' : status === 'buffering' ? 'Replay buffer' : status === 'paused' ? 'Paused' : 'Ready'}</span><span className="font-mono text-xs tabular-nums text-[#a0a0aa]">{captureActive ? formatDuration(activeSeconds) : '00:00'}</span></div><p className="mt-1 truncate text-[10px] text-[#777780]">{snapshot.runtime.reason}</p></div>
          <div className="flex flex-wrap items-center gap-1.5">
            {!captureActive ? <button type="button" className="apx-studio-primary-button" disabled={saving || !snapshot.runtime.engineAvailable || isElectron} onClick={() => void startRecordingFromWorkspace()}><Video size={14} />{snapshot.settings.capturePreference === 'moments' ? 'Start replay buffer' : 'Start recording'}</button> : <>
              {snapshot.runtime.canSaveReplay ? <button type="button" className="apx-studio-tool-button" disabled={saving} onClick={() => onCapture(() => desktopBridge.studio.saveReplay(), 'The replay could not be saved.')}><Radio size={13} />Save replay</button> : null}
              {snapshot.settings.capturePreference !== 'moments' ? <button type="button" className="apx-studio-tool-button" disabled={saving || status === 'paused'} onClick={() => onCapture(() => desktopBridge.studio.markHighlight(), 'The highlight could not be marked.')}><Sparkles size={13} />Mark</button> : null}
              {status === 'paused' ? <button type="button" className="apx-studio-tool-button" disabled={saving} onClick={() => onCapture(() => desktopBridge.studio.resumeRecording(), 'Capture could not resume.')}><Play size={13} />Resume</button> : <button type="button" className="apx-studio-tool-button" disabled={saving} onClick={() => onCapture(() => desktopBridge.studio.pauseRecording(), 'Capture could not pause.')}><Pause size={13} />Pause</button>}
              <button type="button" className="apx-studio-stop-button" disabled={saving} onClick={() => onCapture(() => desktopBridge.studio.stopRecording(), 'Capture could not stop.')}><Square size={12} />Stop</button>
            </>}
          </div>
        </div>
        {isAdvanced ? <div className="border-t border-[#26262b] px-3 py-1.5 text-[9px] text-[#7e7e87]">{snapshot.runtime.mimeType ? `Encoder · ${snapshot.runtime.mimeType}` : 'Browser-controlled encoder'}{snapshot.runtime.sourceWidth ? `  ·  ${snapshot.runtime.sourceWidth} × ${snapshot.runtime.sourceHeight}` : ''}</div> : null}
      </Dock>
    </div> : null}

    {view === 'library' ? <section aria-label="Studio library" className="apx-studio-library min-h-0 flex-1 overflow-hidden p-3 sm:p-4">
      <section className="flex h-full min-h-0 flex-col border border-[#29292e] bg-[#121215]">
        <header className="flex flex-wrap items-center gap-2 border-b border-[#29292e] px-3 py-2"><div className="mr-auto flex items-center gap-2"><Library size={15} className="text-[#ed1744]" /><h1 className="text-xs font-semibold">Studio Library</h1><span className="text-[10px] text-[#85858f]">{snapshot.recordings.length}</span></div><label className="relative"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#777780]" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search recordings" aria-label="Search recordings" className="apx-studio-input w-44 pl-8" /></label><select value={libraryFilter} onChange={(event) => setLibraryFilter(event.target.value as typeof libraryFilter)} aria-label="Filter recordings" className="apx-studio-select"><option value="all">All media</option><option value="favorites">Favorites</option><option value="ready">Ready</option><option value="incomplete">Incomplete</option></select><select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="Sort recordings" className="apx-studio-select"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="largest">Largest</option></select>{snapshot.storage.scope === 'folder' ? <button type="button" className="apx-studio-tool-button" onClick={() => void onCapture(() => desktopBridge.studio.openRecordingsDirectory(), 'The recordings folder could not be opened.')}><HardDrive size={12} />Open folder</button> : null}{!isElectron ? <label className="apx-studio-tool-button cursor-pointer"><Plus size={13} />Import video<input type="file" accept="video/*" className="sr-only" onChange={(event) => { void importMedia(event.target.files?.[0]); event.currentTarget.value = '' }} /></label> : null}</header>
        <div className="min-h-0 flex-1 overflow-auto">
          {recordings.length ? <div className="grid grid-cols-1 gap-2 p-2 sm:grid-cols-2 xl:grid-cols-3">{recordings.map((recording) => <article key={recording.id} className="flex min-h-[98px] min-w-0 items-center gap-3 border border-[#28282d] bg-[#17171b] p-3"><div className="grid h-14 w-20 shrink-0 place-items-center border border-[#33333a] bg-[#09090b] text-[#7b7b85]"><FileVideo2 size={22} /></div><div className="min-w-0 flex-1"><h2 className="truncate text-xs font-medium text-[#e3e3e8]">{recording.name}</h2><p className="mt-1 truncate text-[10px] text-[#888892]">{recording.extension} · {formatBytes(recording.sizeBytes)}{recording.durationSeconds === null ? '' : ` · ${formatDuration(recording.durationSeconds)}`}</p><p className="mt-1 text-[9px] text-[#777780]">{recording.status === 'ready' ? 'Ready' : recording.status === 'failed' ? 'Failed' : recording.status === 'interrupted' ? 'Interrupted' : recording.status}</p>{recording.highlights.length ? <p className="mt-1 text-[9px] text-[#c43b59]">{recording.highlights.length} marked moment{recording.highlights.length === 1 ? '' : 's'}</p> : null}</div><div className="flex shrink-0 flex-col gap-1"><button type="button" className={compactButton} aria-label={`${favorites.has(recording.id) ? 'Remove' : 'Add'} ${recording.name} ${favorites.has(recording.id) ? 'from' : 'to'} favorites`} title={favorites.has(recording.id) ? 'Remove favorite' : 'Add favorite'} onClick={() => setFavorites((previous) => { const next = new Set(previous); if (next.has(recording.id)) next.delete(recording.id); else next.add(recording.id); return next })}>{favorites.has(recording.id) ? <span className="text-[#ed1744]">★</span> : <span>☆</span>}</button><button type="button" className={compactButton} aria-label={`Download ${recording.name}`} title="Download" onClick={() => void previewRecording(recording)}><Download size={13} /></button>{snapshot.storage.scope === 'browser-origin' ? <button type="button" className={compactButton} aria-label={`Open ${recording.name} in editor`} title="Open in editor" onClick={() => void openEditor(recording)}><Clapperboard size={13} /></button> : null}{snapshot.storage.scope === 'browser-origin' ? <button type="button" className={compactButton} aria-label={`Delete ${recording.name}`} title="Delete" onClick={() => { if (window.confirm(`Delete “${recording.name}” from your APX Studio library?`)) void onCapture(() => desktopBridge.studio.deleteRecording(recording.id), 'This recording could not be deleted.') }}><Trash2 size={13} /></button> : null}</div></article>)}</div> : <div className="grid h-full place-items-center p-5 text-center"><div><Clapperboard size={22} className="mx-auto text-[#696973]" /><p className="mt-3 text-xs font-medium text-[#e0e0e6]">{query || libraryFilter !== 'all' ? 'No media matches this view.' : 'Your library is empty.'}</p><p className="mt-1 text-[10px] text-[#81818b]">Start a capture or import a video file to build your library.</p></div></div>}
        </div>
        <footer className="flex shrink-0 items-center gap-2 border-t border-[#29292e] px-3 py-2"><HardDrive size={12} className="text-[#85858e]" /><span className="text-[10px] text-[#85858e]">{snapshot.storage.scope === 'browser-origin' ? 'Browser storage estimate' : snapshot.storage.label ?? 'Local recordings folder'} · {formatBytes(snapshot.storage.availableBytes)} available</span><span className="ml-auto text-[10px] text-[#676770]">{snapshot.storage.scope === 'browser-origin' ? 'Stored in this browser profile' : 'Local files'}</span></footer>
      </section>
    </section> : null}

    {view === 'editor' ? <section aria-label="Studio editor" className="min-h-0 flex-1 overflow-hidden"><StudioVideoEditor initialProject={editorProject} recordings={snapshot.recordings} isElectron={isElectron} onBack={() => setView('library')} getRecordingBlob={getRecordingBlob} /></section> : null}

    <footer className="apx-studio-statusbar flex h-7 shrink-0 items-center gap-3 border-t border-[#29292e] bg-[#101013] px-2.5 text-[9px] text-[#8b8b95] sm:px-3"><span className="flex items-center gap-1.5"><span className={`h-1.5 w-1.5 rounded-full ${captureActive ? 'bg-[#ed1744]' : 'bg-[#686872]'}`} />{status === 'recording' ? 'Recording' : status === 'buffering' ? 'Replay active' : status === 'paused' ? 'Paused' : snapshot.runtime.sourceSelected ? 'Source ready' : 'Idle'}</span>{captureActive ? <span className="font-mono tabular-nums">{formatDuration(activeSeconds)}</span> : null}{snapshot.runtime.canSaveReplay ? <span>Replay · {snapshot.settings.replayDurationSeconds}s</span> : null}<span className="hidden sm:inline">Storage · {formatBytes(snapshot.storage.availableBytes)} est.</span>{isAdvanced ? <><span className="hidden md:inline">Encoder · {snapshot.runtime.mimeType ?? 'Browser controlled'}</span>{snapshot.runtime.sourceWidth ? <span className="hidden lg:inline">{snapshot.runtime.sourceWidth} × {snapshot.runtime.sourceHeight}</span> : null}</> : null}<span className="ml-auto hidden text-[#6e6e78] sm:inline">{snapshot.runtime.captureMethod === 'browser' ? 'APX Web capture' : isElectron ? 'Native capture unavailable' : 'Capture unavailable'}</span><button type="button" className="ml-auto inline-flex items-center gap-1 text-[#84848e] hover:text-[#e4e4ea] sm:ml-0" onClick={() => setSettingsOpen(true)}><Gauge size={11} />Workspace</button></footer>

    {settingsOpen ? <div className="fixed inset-0 z-[110] grid place-items-center bg-black/70 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false) }}><section role="dialog" aria-modal="true" aria-labelledby="studio-settings-title" className="flex max-h-[86vh] w-full max-w-2xl flex-col border border-[#34343b] bg-[#141417] shadow-2xl"><header className="flex shrink-0 items-center justify-between border-b border-[#2b2b31] px-4 py-3"><div><p className="text-[9px] uppercase tracking-[.18em] text-[#c23a57]">APX Studio</p><h2 id="studio-settings-title" className="mt-1 text-sm font-semibold">Workspace settings</h2></div><button type="button" className={compactButton} onClick={() => setSettingsOpen(false)} aria-label="Close settings"><X size={14} /></button></header><div className="space-y-5 overflow-y-auto p-4"><fieldset><legend className="text-[10px] font-semibold uppercase tracking-[.13em] text-[#9a9aa4]">Foundation</legend><div className="mt-2 grid grid-cols-3 gap-1">{foundations.map((option) => <button key={option.id} type="button" aria-pressed={foundation === option.id} className={`border px-2 py-2 text-[10px] ${foundation === option.id ? 'border-[#93243d] bg-[#31131b] text-white' : 'border-[#2a2a30] text-[#9a9aa4]'}`} onClick={() => onSave({ foundation: option.id })}>{option.label}</button>)}</div><p className="mt-2 text-[10px] text-[#777780]">{foundations.find((option) => option.id === foundation)?.tagline}</p></fieldset><label className="block text-[10px] font-semibold uppercase tracking-[.13em] text-[#9a9aa4]">Capture mode<select className="apx-studio-select mt-2 w-full" value={snapshot.settings.capturePreference ?? 'full-session'} onChange={(event) => onSave({ capturePreference: event.target.value as StudioSettings['capturePreference'] })}><option value="full-session">Full recording</option><option value="moments">Replay buffer</option><option value="both">Recording + replay</option></select></label><label className="block text-[10px] font-semibold uppercase tracking-[.13em] text-[#9a9aa4]">Replay window<select className="apx-studio-select mt-2 w-full" value={snapshot.settings.replayDurationSeconds} onChange={(event) => onSave({ replayDurationSeconds: Number(event.target.value) as StudioSettings['replayDurationSeconds'] })}>{[15, 30, 45, 60, 90, 120, 180, 300, 600].map((time) => <option key={time} value={time}>{time < 60 ? `${time} seconds` : `${time / 60} minutes`}</option>)}</select></label><section className="border-t border-[#29292e] pt-4" aria-labelledby="studio-game-events-title"><div className="flex flex-wrap items-start justify-between gap-2"><div><h3 id="studio-game-events-title" className="text-[10px] font-semibold uppercase tracking-[.13em] text-[#9a9aa4]">Game Events</h3><p className="mt-1 text-[10px] text-[#777780]">Manual markers are local and available for every game. Automatic capture stays off until a verified provider exists.</p></div><span className="rounded border border-[#303037] px-2 py-1 text-[9px] text-[#888892]">Current selection · {activeGame.name}</span></div><div className="mt-3 grid gap-2 sm:grid-cols-2">{games.map((game) => { const providers = GAME_EVENT_ADAPTERS.filter((adapter) => adapter.id !== 'apx-manual' && adapter.gameIds.includes(game.id)); const provider = providers[0]; const status = provider?.availability ?? 'unavailable'; const statusLabel = status === 'candidate' ? 'Candidate' : status === 'available' ? 'Available' : status === 'not-integrated' ? 'Not connected' : 'Unavailable'; return <article key={game.id} className="min-w-0 border border-[#29292e] bg-[#101013] p-3"><div className="flex items-center justify-between gap-2"><h4 className="truncate text-[10px] font-medium text-[#e2e2e7]">{game.name}</h4><span className={`shrink-0 rounded border px-1.5 py-0.5 text-[8px] ${status === 'candidate' ? 'border-amber-500/25 text-amber-200' : status === 'available' ? 'border-emerald-500/25 text-emerald-200' : 'border-[#303037] text-[#85858f]'}`}>{statusLabel}</span></div><p className="mt-1 text-[9px] leading-4 text-[#85858f]">{provider?.availabilityDetails ?? 'No APX-verified live event adapter.'}</p>{provider?.supportedEvents.length ? <div className="mt-2 flex flex-wrap gap-1">{provider.supportedEvents.map((eventType) => <span key={eventType} className="rounded border border-[#34343b] px-1.5 py-0.5 text-[8px] text-[#b5b5bd]">{eventType.replaceAll('_', ' ')}</span>)}</div> : <p className="mt-2 text-[9px] text-[#6e6e77]">No automatic event options are enabled or shown.</p>}</article> })}</div><p className="mt-3 rounded border border-[#29292e] bg-[#101013] p-2.5 text-[9px] leading-4 text-[#888892]">Manual Mark creates a recording-relative local event marker. It does not detect gameplay, create replay footage, upload data, or share team metadata.</p></section><div className="flex items-center justify-between border-t border-[#29292e] pt-3"><button type="button" className="apx-studio-tool-button" onClick={() => { setLayout({ ...defaultLayout }); setScenesCollapsed(false) }}><RotateCcw size={12} />Reset layout</button><span className="text-[9px] text-[#73737d]">Panel sizes save on this device</span></div></div></section></div> : null}
    {fullscreenError ? <div role="status" className="fixed bottom-9 left-1/2 z-50 -translate-x-1/2 border border-[#51323a] bg-[#1a1316] px-3 py-2 text-[11px] text-[#e5cbd1]">{fullscreenError}</div> : null}
  </div>
}

function MonitorIcon() { return <span className="grid h-7 w-7 shrink-0 place-items-center border border-[#34343b] bg-[#09090b] text-[#9a9aa4"><Radio size={13} /></span> }
