import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Copy, Mic, Plus, Trash2, Volume2, VolumeX } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import type { CaptureLayer, CaptureScene } from './studioScenes.ts'
import type { StudioRuntime } from './types.ts'

const iconButton = 'apx-studio-icon-button'

export function StudioScenesDock({ scenes, scene, disabled, select, change, add, duplicate, remove, reorder }: {
  scenes: CaptureScene[]
  scene: CaptureScene
  disabled: boolean
  select: (id: string) => void
  change: (name: string) => void
  add: () => void
  duplicate: () => void
  remove: () => void
  reorder: (step: number) => void
}) {
  const index = scenes.findIndex(({ id }) => id === scene.id)
  return <div className="apx-capture-dock-scroll space-y-2 p-2.5">
    {scenes.map((item) => <button type="button" key={item.id} onClick={() => select(item.id)} disabled={disabled}
      aria-current={item.id === scene.id ? 'true' : undefined} className="apx-capture-source-row">
      {item.name || 'Untitled scene'}
    </button>)}
    <input className="apx-studio-input w-full" value={scene.name} maxLength={40} disabled={disabled} onChange={(event) => change(event.target.value)} aria-label="Scene name" />
    <div className="flex flex-wrap gap-1">
      <button type="button" className={iconButton} aria-label="Create scene" title="Create scene" disabled={disabled} onClick={add}><Plus size={15} /></button>
      <button type="button" className={iconButton} aria-label="Duplicate scene" title="Duplicate scene" disabled={disabled} onClick={duplicate}><Copy size={14} /></button>
      <button type="button" className={iconButton} aria-label="Move scene up" title="Move scene up" disabled={disabled || index === 0} onClick={() => reorder(-1)}><ChevronUp size={15} /></button>
      <button type="button" className={iconButton} aria-label="Move scene down" title="Move scene down" disabled={disabled || index === scenes.length - 1} onClick={() => reorder(1)}><ChevronDown size={15} /></button>
      <button type="button" className={iconButton} aria-label="Delete scene" title="Delete scene" disabled={disabled || scenes.length <= 1} onClick={remove}><Trash2 size={14} /></button>
    </div>
  </div>
}

export function StudioLayersDock({ scene, selectedLayer, sourceLabel, disabled, select, update, choose, addCapture, onMenu, addCamera, addImage, addMedia, addSlideshow, addAudioInput }: {
  scene: CaptureScene
  selectedLayer: string | null
  sourceLabel: string | null
  disabled: boolean
  select: (id: string | null) => void
  update: (layers: CaptureLayer[]) => void
  choose: () => void
  addCapture: (type: 'display' | 'window') => void
  onMenu: (id: string, x: number, y: number) => void
  addCamera: (role: 'webcam' | 'handcam', deviceId: string) => Promise<void>
  addImage: (file: File) => void
  addMedia: (file: File | undefined) => void
  addSlideshow: (files: File[]) => void
  addAudioInput: (id: string) => void
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [audioDeviceId, setAudioDeviceId] = useState('')
  async function refreshCameras() {
    const next = await navigator.mediaDevices.enumerateDevices().catch(() => [])
    setDevices(next.filter((device) => device.kind === 'videoinput' && device.deviceId))
    setAudioDevices(next.filter((device) => device.kind === 'audioinput' && device.deviceId))
  }
  const [addMenu, setAddMenu] = useState(false)
  return <div className="apx-capture-dock-scroll space-y-2 p-2.5">
    <div className="flex items-center justify-between">
      <span className="text-[0.625rem] text-muted">Scene sources</span>
      <button type="button" className="apx-studio-tool-button" disabled={disabled || scene.layers.length >= 12}
        aria-haspopup="dialog" aria-expanded={addMenu} onClick={() => { setAddMenu(true); void refreshCameras() }}><Plus size={12} />Add Source</button>
    </div>
    {scene.layers.map((item) => <div key={item.id} className="flex gap-1"
      onContextMenu={(event) => { event.preventDefault(); onMenu(item.id, event.clientX, event.clientY) }}>
      <button type="button" className="apx-capture-source-row min-w-0 flex-1 truncate" aria-current={item.id === selectedLayer ? 'true' : undefined}
        onKeyDown={(event) => {
          if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            onMenu(item.id, rect.left, rect.bottom)
          }
        }} onClick={() => select(item.id)}>
        {item.name?.trim() || (item.kind === 'video' ? sourceLabel || 'Primary video' : item.kind === 'camera' ? item.cameraRole === 'webcam' ? 'Webcam' : 'Handcam' : item.kind === 'capture' ? item.captureType === 'display' ? 'Display Capture' : 'Window Capture' : item.kind === 'text' ? item.text || 'Text layer' : item.kind === 'media' ? 'Media' : item.kind === 'slideshow' ? 'Image Slide Show' : item.kind === 'color' ? 'Color' : 'Image')}
      </button>
      {(item.kind === 'camera' || item.kind === 'capture') && (item.kind === 'camera'
        ? desktopBridge.studio.getSceneCameraTrack(item.deviceId)?.readyState !== 'live'
        : desktopBridge.studio.getSceneCaptureTrack(item.captureId)?.readyState !== 'live')
        ? <span className="self-center pr-1 text-[9px] text-amber-300">Disconnected</span> : null}
    </div>)}
    {addMenu && <div className="fixed inset-0 z-[120] grid place-items-center bg-black/65 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setAddMenu(false) }}>
      <section role="dialog" aria-modal="true" aria-labelledby="studio-add-source-title" className="w-full max-w-lg overflow-hidden rounded-xl border border-line bg-card shadow-2xl">
        <header className="flex items-start justify-between border-b border-line px-4 py-3"><div><p className="text-[10px] uppercase tracking-[.16em] text-accent">Scene composition</p><h2 id="studio-add-source-title" className="mt-1 text-sm font-semibold">Add a source</h2><p className="mt-1 text-xs text-muted">Add another layer to “{scene.name || 'Untitled scene'}”.</p></div><button type="button" className={iconButton} onClick={() => setAddMenu(false)} aria-label="Close Add Source">×</button></header>
        <div className="grid max-h-[65vh] gap-2 overflow-y-auto p-4 sm:grid-cols-2">
          <div className="rounded-lg border border-line bg-surface/60 p-3"><label className="block text-xs font-semibold" htmlFor="studio-add-source-audio">Audio Input Capture</label><select id="studio-add-source-audio" className="apx-studio-select mt-2 w-full" value={audioDeviceId} onFocus={() => void refreshCameras()} onChange={(event) => setAudioDeviceId(event.target.value)}><option value="">Default microphone</option>{audioDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Audio input ${index + 1}`}</option>)}</select><button type="button" className="apx-studio-tool-button mt-2 w-full justify-center" disabled={disabled} onClick={() => { setAddMenu(false); addAudioInput(audioDeviceId) }}>Add audio input</button></div>
          <button type="button" className="rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50" disabled={disabled} onClick={() => { setAddMenu(false); choose() }}><span className="block text-xs font-semibold">Audio Output Capture</span><span className="mt-1 block text-[10px] text-muted">Select the display and enable Share audio in the picker. APX captures system loopback.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50" disabled={disabled || scene.layers.length >= 12} onClick={() => { setAddMenu(false); addCapture('display') }}><span className="block text-xs font-semibold">Display Capture</span><span className="mt-1 block text-[10px] text-muted">Add a monitor from the system capture picker.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50" disabled={disabled || scene.layers.length >= 12} onClick={() => { setAddMenu(false); addCapture('window') }}><span className="block text-xs font-semibold">Window Capture</span><span className="mt-1 block text-[10px] text-muted">Add an application window from the system capture picker.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50" disabled title="App-specific audio capture is not implemented; desktop audio loopback is available through Audio Output Capture."><span className="block text-xs font-semibold text-muted">Application Audio Capture (BETA)</span><span className="mt-1 block text-[10px] text-muted">Unavailable · per-application audio routing is not implemented.</span></button>
          <div className="rounded-lg border border-line bg-surface/60 p-3"><label className="block text-xs font-semibold" htmlFor="studio-add-source-camera">Video Capture Device</label><select id="studio-add-source-camera" className="apx-studio-select mt-2 w-full" value={deviceId} onFocus={() => void refreshCameras()} onChange={(event) => setDeviceId(event.target.value)}><option value="">Default camera</option>{devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}</select><div className="mt-2 flex gap-2"><button type="button" className="apx-studio-tool-button flex-1 justify-center" disabled={disabled || !sourceLabel || scene.layers.length >= 12} onClick={() => { setAddMenu(false); void addCamera('webcam', deviceId).then(refreshCameras) }}>Add webcam</button><button type="button" className="apx-studio-tool-button flex-1 justify-center" disabled={disabled || !sourceLabel || scene.layers.length >= 12} onClick={() => { setAddMenu(false); void addCamera('handcam', deviceId).then(refreshCameras) }}>Add handcam</button></div></div>
          <label className="cursor-pointer rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50"><span className="block text-xs font-semibold">Image</span><span className="mt-1 block text-[10px] text-muted">Add an image overlay.</span><input type="file" accept="image/*" className="sr-only" disabled={disabled || scene.layers.length >= 12} onChange={(event) => { const file = event.target.files?.[0]; if (file) addImage(file); event.currentTarget.value = ''; setAddMenu(false) }} /></label>
          <label className="cursor-pointer rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50"><span className="block text-xs font-semibold">Image Slide Show</span><span className="mt-1 block text-[10px] text-muted">Select multiple images; cycle every 5 seconds.</span><input type="file" accept="image/*" multiple className="sr-only" disabled={disabled || scene.layers.length >= 12} onChange={(event) => { const files = Array.from(event.target.files ?? []); if (files.length) addSlideshow(files); event.currentTarget.value = ''; setAddMenu(false) }} /></label>
          <label className="cursor-pointer rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50"><span className="block text-xs font-semibold">Media</span><span className="mt-1 block text-[10px] text-muted">Add a looping video overlay (audio not mixed).</span><input type="file" accept="video/*" className="sr-only" disabled={disabled || scene.layers.length >= 12} onChange={(event) => { addMedia(event.target.files?.[0]); event.currentTarget.value = ''; setAddMenu(false) }} /></label>
          <button type="button" className="rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50" disabled={disabled || scene.layers.length >= 12} onClick={() => { const id = crypto.randomUUID(); update([...scene.layers, { id, kind: 'color', color: '#e92352', name: 'Color source', visible: true, locked: false, x: 50, y: 50, scale: 100, width: 480, height: 270 }]); select(id); setAddMenu(false) }}><span className="block text-xs font-semibold">Color</span><span className="mt-1 block text-[10px] text-muted">Add a solid color layer; adjust the color in Properties.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/60 p-3 text-left hover:border-accent/50" disabled={disabled || scene.layers.length >= 12} onClick={() => { const id = crypto.randomUUID(); update([...scene.layers, { id, kind: 'text', text: 'New title', visible: true, locked: false, x: 50, y: 82, scale: 100 }]); select(id); setAddMenu(false) }}><span className="block text-xs font-semibold">Text (GDI+)</span><span className="mt-1 block text-[10px] text-muted">Add text to the scene.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/40 p-3 text-left" disabled title="Nested scene sources are not implemented yet."><span className="block text-xs font-semibold text-muted">Scene</span><span className="mt-1 block text-[10px] text-muted">Unavailable · nested scene rendering is not implemented.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/40 p-3 text-left" disabled title="Grouped source transforms are not implemented yet."><span className="block text-xs font-semibold text-muted">Group</span><span className="mt-1 block text-[10px] text-muted">Unavailable · grouped source transforms are not implemented.</span></button>
          <button type="button" className="rounded-lg border border-line bg-surface/40 p-3 text-left" disabled title="Browser content cannot currently be rendered into the recorded canvas."><span className="block text-xs font-semibold text-muted">Browser</span><span className="mt-1 block text-[10px] text-muted">Unavailable · secure browser-to-canvas capture is not implemented.</span></button>
          <div className="rounded-lg border border-line bg-surface/40 p-3 sm:col-span-2"><span className="block text-xs font-semibold text-muted">Deprecated</span><span className="mt-1 block text-[10px] text-muted">No deprecated capture backends are exposed by APX.</span></div>
        </div>
      </section>
    </div>}
  </div>
}
function audioMeterPercent(value: number) {
  if (value <= 0) return 0
  const decibels = 20 * Math.log10(value)
  return Math.max(0, Math.min(100, (decibels + 60) / 60 * 100))
}

function AudioLevelMeter({ level, label }: { level: number; label: string }) {
  const [peak, setPeak] = useState(0)
  useEffect(() => {
    if (level >= peak) setPeak(level)
    else {
      const timer = window.setTimeout(() => setPeak(level), 850)
      return () => window.clearTimeout(timer)
    }
  }, [level, peak])
  const percent = audioMeterPercent(level)
  const peakPercent = audioMeterPercent(peak)
  const decibels = level > 0 ? Math.max(-60, 20 * Math.log10(level)) : -60
  return <div className="flex min-w-0 flex-col items-center" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
    <p className="mb-1 h-3 font-mono text-[9px] tabular-nums text-ink">{decibels <= -60 ? '−∞' : `${decibels.toFixed(1)}`}</p>
    <div className="flex h-[126px] items-stretch gap-1">
      <div className="relative flex h-full w-3 flex-col justify-between font-mono text-[8px] leading-none text-muted">
        {['0', '-6', '-12', '-18', '-24', '-30', '-36', '-42', '-48', '-54', '-60'].map((mark) => <span key={mark}>{mark}</span>)}
      </div>
      <div className="relative h-full w-4 overflow-hidden rounded-sm border border-white/10 bg-black/70">
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-emerald-500 via-lime-400 via-70% to-rose-500 transition-[height] duration-75" style={{ height: `${percent}%` }} />
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'repeating-linear-gradient(0deg, transparent 0, transparent calc(10% - 1px), rgba(0,0,0,.62) calc(10% - 1px), rgba(0,0,0,.62) 10%)' }} />
        {peak > 0 && <span className="absolute inset-x-0 h-px bg-white shadow-[0_0_3px_white]" style={{ bottom: `calc(${peakPercent}% - 1px)` }} />}
      </div>
    </div>
    <span className="mt-1 font-mono text-[9px] text-muted">dB</span>
  </div>
}

function MixerStrip({ channel, enabled, gain, onGain }: { channel: 'system' | 'microphone'; enabled: boolean; gain: number; onGain: (value: number) => void }) {
  const [level, setLevel] = useState(0)
  const label = channel === 'system' ? 'Shared audio' : 'Microphone'
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => !document.hidden && setLevel(desktopBridge.studio.getAudioLevel(channel) ?? 0), 65)
    return () => window.clearInterval(timer)
  }, [enabled, channel])
  const measured = enabled ? level : 0
  return <div className="flex min-w-[84px] flex-col items-center border-r border-line px-2 pb-1">
    <div className="flex h-5 w-full items-center justify-center gap-1"><span className="rounded bg-surface px-1 text-[8px] font-medium text-muted">Global</span><button type="button" className={`${iconButton} h-4 w-4 p-0`} disabled={!enabled} aria-label={gain ? `Mute ${label}` : `Unmute ${label}`} aria-pressed={gain === 0}
      onClick={() => onGain(gain ? 0 : 1)}>{gain ? <Volume2 size={11} /> : <VolumeX size={11} />}</button></div>
    <p className="mt-1 w-full truncate text-center text-[10px] font-medium" title={label}>{label}</p>
    <div className="mt-1 flex items-start gap-1.5"><AudioLevelMeter level={enabled ? measured : 0} label={`${label} live level`} />
      <input type="range" aria-label={`${label} gain`} min="0" max="2" step=".05" disabled={!enabled} className="apx-studio-range mt-5 h-[122px] w-3 cursor-pointer" style={{ writingMode: 'vertical-lr', direction: 'rtl' }} value={gain} onChange={(event) => onGain(Number(event.target.value))} />
    </div>
    <span className="mt-1 font-mono text-[9px] tabular-nums text-muted">{Math.round(gain * 100)}%</span>
  </div>
}

function RecordingInputStrip({ input }: { input: StudioRuntime['microphoneInputs'][number] }) {
  const { id, volume, muted } = input
  const name = input.label || 'Audio input'
  const [levels, setLevels] = useState({ peak: 0, rms: 0 })
  useEffect(() => {
    const timer = window.setInterval(() => {
      if(document.hidden)return
      const measured = desktopBridge.studio.getMicrophoneLevels(id)
      if (measured) setLevels(measured)
    }, 100)
    return () => window.clearInterval(timer)
  }, [id])

  return <div className="flex min-w-[84px] flex-col items-center border-r border-line px-2 pb-1">
    <div className="flex h-5 items-center gap-1"><span className="rounded bg-surface px-1 text-[8px] font-medium text-muted">Active</span><button type="button" className={`${iconButton} h-4 w-4 p-0`} aria-label={`${muted ? 'Unmute' : 'Mute'} ${name}`} aria-pressed={muted}
        onClick={() => desktopBridge.studio.setMicrophoneMix(id, volume, !muted)}>{muted ? <VolumeX size={13} /> : <Volume2 size={13} />}</button>
    </div>
    <p className="mt-1 w-[84px] truncate text-center text-[10px] font-medium" title={name}>{name}</p>
    <div className="mt-1 flex items-start gap-1.5"><AudioLevelMeter level={Math.min(1, levels.peak)} label={`${name} peak level`} />
      <input type="range" className="apx-studio-range mt-5 h-[122px] w-3 cursor-pointer" style={{ writingMode: 'vertical-lr', direction: 'rtl' }} aria-label={`${name} gain`} min={0} max={2} step=".05" value={volume}
        onChange={(event) => desktopBridge.studio.setMicrophoneMix(id, Number(event.target.value), muted)} />
    </div>
    <span className="mt-1 font-mono text-[9px] tabular-nums text-muted">{Math.round(volume * 100)}%</span>
    {levels.peak >= 1 && <span className="text-[9px] text-amber-300">Clipping</span>}
  </div>
}

export function StudioMixerDock({ runtime, disabled, onCapture }: {
  runtime: StudioRuntime
  disabled: boolean
  onCapture: (action: () => Promise<unknown>, fallback: string) => Promise<boolean>
}) {
  return <div className="apx-capture-dock-scroll space-y-2 p-2.5">
    <div className="flex min-h-[178px] overflow-x-auto border-b border-line pb-2">
      <MixerStrip channel="system" enabled={runtime.audioTrackCount > 0} gain={runtime.audioGain} onGain={desktopBridge.studio.setAudioGain} />
      {runtime.microphoneInputs.map((input) => <RecordingInputStrip key={input.id} input={input} />)}
    </div>
    <label className="flex items-center gap-1.5 text-muted" title={runtime.audioTrackCount ? 'Monitoring is disabled when shared audio is present.' : undefined}>
      <input type="checkbox" checked={runtime.microphoneMonitoring} disabled={disabled || !runtime.microphoneActive || runtime.audioTrackCount > 0}
        onChange={(event) => { const enabled = event.target.checked; void onCapture(() => desktopBridge.studio.monitorMicrophone(enabled), 'Microphone monitoring could not change.') }} />
      Monitor mic on default output
    </label>
    <p className="text-muted">Recording mix · one audio track. APX voice and isolated game audio are unavailable.</p>
  </div>
}

export function StudioRecordingMicrophone({ runtime, disabled, onCapture }: {
  runtime: StudioRuntime
  disabled: boolean
  onCapture: (action: () => Promise<unknown>, fallback: string) => Promise<boolean>
}) {
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([])
  const [selected, setSelected] = useState(runtime.microphoneDevice)
  useEffect(() => {
    let live = true
    const refresh = () => void desktopBridge.studio.getMicrophones().then((list) => {
      if (live) setDevices(list)
    }).catch(() => undefined)
    refresh()
    navigator.mediaDevices?.addEventListener('devicechange', refresh)
    return () => { live = false; navigator.mediaDevices?.removeEventListener('devicechange', refresh) }
  }, [runtime.microphoneActive])
  const selectedIsAdded = runtime.microphoneInputs.some((input) => input.id === selected)
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-1">
      <select aria-label="Recording audio input" className="apx-studio-select min-w-0 flex-1" value={selected}
        onChange={(event) => setSelected(event.target.value)} disabled={disabled}>
        <option value="">Default microphone</option>
        {devices.filter((device) => device.id && device.id !== 'default').map((device, index) => <option key={device.id} value={device.id}>{device.label || `Microphone ${index + 1}`}</option>)}
        {selected && !devices.some((d) => d.id === selected) ? <option value={selected}>Saved microphone</option> : null}
      </select>
      <button type="button" className="apx-studio-tool-button" disabled={disabled || selectedIsAdded} onClick={() => void onCapture(
        () => desktopBridge.studio.enableMicrophone(selected), 'The selected audio input could not be opened.')}>
        <Mic size={14} />Add input
      </button>
    </div>
    {runtime.microphoneInputs.length > 0 && <ul className="space-y-1" aria-label="Active recording audio inputs">
      {runtime.microphoneInputs.map(({ id, label }) => {
        const name = label || devices.find((device) => device.id === id)?.label || (id ? 'Audio input' : 'Default microphone')
        return <li key={id} className="flex items-center justify-between gap-2">
          <span className="min-w-0 break-words">{name}</span>
          <button type="button" className="apx-studio-tool-button" aria-label={`Remove ${name}`} disabled={disabled}
            onClick={() => void onCapture(() => desktopBridge.studio.disableMicrophone(id), 'The audio input could not be removed.')}>Remove</button>
        </li>
      })}
    </ul>}
  </div>
}
