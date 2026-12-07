import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Copy, Eye, EyeOff, Lock, Mic, Plus, Trash2, Unlock, Volume2, VolumeX } from 'lucide-react'
import { desktopBridge } from '../platform/desktop.ts'
import { moveSceneEntry, type CaptureLayer, type CaptureScene } from './studioScenes.ts'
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

export function StudioLayersDock({ scene, selectedLayer, sourceLabel, disabled, select, update, choose, release }: {
  scene: CaptureScene
  selectedLayer: string
  sourceLabel: string | null
  disabled: boolean
  select: (id: string) => void
  update: (layers: CaptureLayer[]) => void
  choose: () => void
  release: () => void
}) {
  const index = scene.layers.findIndex((item) => item.id === selectedLayer)
  const layer = scene.layers[index]
  function patch(changes: Partial<CaptureLayer>) {
    update(scene.layers.map((item) => item.id === selectedLayer ? { ...item, ...changes } as CaptureLayer : item))
  }
  return <div className="apx-capture-dock-scroll space-y-2 p-2.5">
    {scene.layers.map((item) => <div key={item.id} className="flex gap-1">
      <button type="button" className="apx-capture-source-row min-w-0 flex-1 truncate" aria-current={item.id === selectedLayer ? 'true' : undefined} onClick={() => select(item.id)}>
        {item.kind === 'video' ? sourceLabel || (scene.input === 'camera' ? 'Camera source' : 'Display or window') : item.text || 'Text layer'}
      </button>
      <button type="button" className={iconButton} disabled={disabled || item.locked} aria-label={item.visible ? 'Hide layer' : 'Show layer'}
        title={item.visible ? 'Hide layer' : 'Show layer'} onClick={() => update(scene.layers.map((l) => l.id === item.id ? { ...l, visible: !l.visible } : l))}>{item.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
      <button type="button" className={iconButton} disabled={disabled} aria-label={item.locked ? 'Unlock layer' : 'Lock layer'}
        title={item.locked ? 'Unlock layer' : 'Lock layer'} onClick={() => update(scene.layers.map((l) => l.id === item.id ? { ...l, locked: !l.locked } : l))}>{item.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
    </div>)}
    <div className="flex flex-wrap gap-1">
      <button type="button" className="apx-studio-tool-button" disabled={disabled} onClick={choose}>{sourceLabel ? 'Change video' : 'Select video'}</button>
      {sourceLabel ? <button type="button" className="apx-studio-tool-button" disabled={disabled} onClick={release}>Release video</button> : null}
      <button type="button" className="apx-studio-tool-button" disabled={disabled || scene.layers.length >= 8} onClick={() => {
        const id = crypto.randomUUID()
        update([...scene.layers, { id, kind: 'text', text: 'New title', visible: true, locked: false, x: 50, y: 82, scale: 100 }])
        select(id)
      }}>Add text</button>
    </div>
    {layer ? <fieldset disabled={disabled || layer.locked} className="space-y-2 border-t border-line pt-2">
      <div className="flex gap-1">
        <button type="button" className={iconButton} aria-label="Move layer back" disabled={index <= 0} onClick={() => update(moveSceneEntry(scene.layers, index, -1))}><ChevronUp size={14} /></button>
        <button type="button" className={iconButton} aria-label="Move layer forward" disabled={index >= scene.layers.length - 1} onClick={() => update(moveSceneEntry(scene.layers, index, 1))}><ChevronDown size={14} /></button>
        {layer.kind === 'text' ? <button type="button" className={iconButton} aria-label="Remove text layer" onClick={() => { update(scene.layers.filter((item) => item.id !== layer.id)); select('video') }}><Trash2 size={14} /></button> : null}
      </div>
      {layer.kind === 'text' ? <input aria-label="Overlay text" className="apx-studio-input w-full" maxLength={160} value={layer.text} onChange={(event) => patch({ text: event.target.value })} /> : null}
      <label className="block">Scale · {layer.scale}%<input aria-label="Layer scale" type="range" min="25" max="200" className="apx-studio-range mt-1" value={layer.scale} onChange={(event) => patch({ scale: Number(event.target.value) })} /></label>
      {layer.kind === 'video' ? <>
        <label className="block">Edge crop · {layer.crop}%<input aria-label="Video edge crop" type="range" min="0" max="35" className="apx-studio-range mt-1" value={layer.crop} onChange={(event) => patch({ crop: Number(event.target.value) })} /></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={layer.grayscale} onChange={(event) => patch({ grayscale: event.target.checked })} />Grayscale</label>
      </> : null}
      <div className="flex items-center gap-2">
        <span className="text-muted">Drag on preview to move</span>
        <button type="button" className="apx-studio-tool-button ml-auto" onClick={() => patch({ x: 50, y: 50, scale: 100, ...(layer.kind === 'video' ? { crop: 0, grayscale: false } : {}) })}>Reset</button>
      </div>
    </fieldset> : null}
  </div>
}

function MixerStrip({ channel, enabled, gain, onGain }: { channel: 'system' | 'microphone'; enabled: boolean; gain: number; onGain: (value: number) => void }) {
  const [level, setLevel] = useState(0)
  const label = channel === 'system' ? 'Shared audio' : 'Microphone'
  useEffect(() => {
    if (!enabled) return
    const timer = window.setInterval(() => setLevel(desktopBridge.studio.getAudioLevel(channel) ?? 0), 65)
    return () => window.clearInterval(timer)
  }, [enabled, channel])
  const measured = enabled ? level : 0
  return <div className="min-w-0 flex-1 rounded-md border border-line p-2">
    <div className="flex items-center justify-between gap-1"><span className="truncate font-medium">{label}</span><button type="button" className={iconButton}
      disabled={!enabled} aria-label={gain ? `Mute ${label}` : `Unmute ${label}`} onClick={() => onGain(gain ? 0 : 1)}>{gain ? <Volume2 size={13} /> : <VolumeX size={13} />}</button></div>
    {enabled ? <meter min={0} max={1} value={measured} aria-label={`${label} measured level`} className="apx-capture-audio-meter mt-2 w-full" />
      : <p className="mt-2 text-muted">{channel === 'system' ? 'No audio shared' : 'Off'}</p>}
    <input type="range" aria-label={`${label} gain`} min="0" max="2" step=".05" disabled={!enabled} className="apx-studio-range mt-2" value={gain} onChange={(event) => onGain(Number(event.target.value))} />
    <p className="mt-1 text-right font-mono text-muted">{Math.round(gain * 100)}%</p>
  </div>
}

export function StudioMixerDock({ runtime, disabled, captureActive, onCapture }: {
  runtime: StudioRuntime
  disabled: boolean
  captureActive: boolean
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
  return <div className="apx-capture-dock-scroll space-y-2 p-2.5">
    <div className="flex gap-1.5">
      <MixerStrip channel="system" enabled={runtime.audioTrackCount > 0} gain={runtime.audioGain} onGain={desktopBridge.studio.setAudioGain} />
      <MixerStrip channel="microphone" enabled={runtime.microphoneActive} gain={runtime.microphoneGain} onGain={desktopBridge.studio.setMicrophoneGain} />
    </div>
    <div className="flex flex-wrap gap-1">
      <select aria-label="Microphone device" className="apx-studio-select min-w-0 flex-1" value={selected}
        onChange={(event) => setSelected(event.target.value)} disabled={disabled || captureActive}>
        <option value="">Default microphone</option>
        {devices.filter((device) => device.id && device.id !== 'default').map((device, index) => <option key={device.id} value={device.id}>{device.label || `Microphone ${index + 1}`}</option>)}
        {selected && !devices.some((d) => d.id === selected) ? <option value={selected}>Saved microphone</option> : null}
      </select>
      <button type="button" className="apx-studio-tool-button" disabled={disabled || captureActive} onClick={() => void onCapture(
        () => runtime.microphoneActive && runtime.microphoneDevice === selected ? desktopBridge.studio.disableMicrophone() : desktopBridge.studio.enableMicrophone(selected),
        'The selected microphone could not be opened.')}>
        <Mic size={14} />{runtime.microphoneActive && runtime.microphoneDevice === selected ? 'Disable mic' : runtime.microphoneActive ? 'Switch mic' : 'Enable mic'}
      </button>
    </div>
    <label className="flex items-center gap-1.5 text-muted" title={runtime.audioTrackCount ? 'Monitoring is disabled when shared audio is present.' : undefined}>
      <input type="checkbox" checked={runtime.microphoneMonitoring} disabled={disabled || !runtime.microphoneActive || runtime.audioTrackCount > 0}
        onChange={(event) => { const enabled = event.target.checked; void onCapture(() => desktopBridge.studio.monitorMicrophone(enabled), 'Microphone monitoring could not change.') }} />
      Monitor mic on default output
    </label>
    <p className="text-muted">Recording mix · one audio track. APX voice and isolated game audio are unavailable.</p>
  </div>
}
