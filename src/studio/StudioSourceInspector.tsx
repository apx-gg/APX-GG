import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { desktopBridge } from '../platform/desktop.ts'
import { compositionHeight, compositionWidth, layerCrop, layerSize, moveSceneEntry, type CaptureLayer } from './studioScenes.ts'
import type { Point } from './studioSourceTransform.ts'

export type SourceInspectorMode = 'properties' | 'filters' | 'transform'
type Patch = (patch: Partial<CaptureLayer>) => void

export function StudioSourceMenu({ id, x, y, layers, source, disabled, update, select, inspect, close }: {
  id: string; x: number; y: number; layers: CaptureLayer[]; source?: Point; disabled: boolean
  update: (layers: CaptureLayer[]) => void; select: (id: string | null) => void
  inspect: (mode: SourceInspectorMode) => void; close: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    menu.current?.querySelector('button')?.focus()
    const dismiss = (event: PointerEvent) => { if (event.target instanceof Node && !menu.current?.contains(event.target)) close() }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') close() }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('pointerdown', dismiss); window.removeEventListener('keydown', escape) }
  }, [close])
  const index = layers.findIndex((layer) => layer.id === id)
  const layer = layers[index]
  if (!layer) return null
  const patch: Patch = (change) => update(layers.map((item) => item.id === id ? { ...item, ...change } as CaptureLayer : item))
  const editable = !disabled && !layer.locked
  const reset: Partial<CaptureLayer> = { x: 50, y: 50, width: undefined, height: undefined, scale: 100, rotation: 0, opacity: 100, edges: undefined, flipX: false, flipY: false, aspectLocked: false, ...(layer.kind === 'video' ? { crop: 0 } : {}) }
  const bounds = layerSize({ ...layer, ...reset } as CaptureLayer, source?.x, source?.y)
  const fit = Math.min(compositionWidth / bounds.width, compositionHeight / bounds.height)
  function reorder(step: number) { update(moveSceneEntry(layers, index, step)) }
  const actions: [string, boolean, () => void][] = [
    ['Edit transform', true, () => inspect('transform')],
    ['Rename', !disabled, () => {
      const currentName = layer.name?.trim() || (layer.kind === 'camera' ? layer.cameraRole === 'webcam' ? 'Webcam' : 'Handcam' : layer.kind === 'capture' ? layer.captureType === 'window' ? 'Window Capture' : 'Display Capture' : layer.kind === 'text' ? layer.text : layer.kind === 'video' ? 'Primary video' : layer.kind === 'media' ? 'Media' : layer.kind === 'slideshow' ? 'Image Slide Show' : layer.kind === 'color' ? 'Color source' : 'Image')
      const name = window.prompt('Rename source', currentName)?.trim()
      if (name) patch({ name })
    }],
    ['Reset transform', editable, () => patch(reset)],
    ['Fit to canvas', editable, () => patch({ ...reset, width: bounds.width * fit, height: bounds.height * fit })],
    ['Stretch to canvas', editable, () => patch({ ...reset, width: compositionWidth, height: compositionHeight })],
    ['Center to canvas', editable, () => patch({ x: 50, y: 50 })],
    ['Center horizontally', editable, () => patch({ x: 50 })], ['Center vertically', editable, () => patch({ y: 50 })],
    ['Rotate clockwise 90 degrees', editable, () => patch({ rotation: ((layer.rotation ?? 0) + 90) % 360 })],
    ['Rotate counterclockwise 90 degrees', editable, () => patch({ rotation: ((layer.rotation ?? 0) + 270) % 360 })],
    ['Reset rotation', editable && Boolean(layer.rotation), () => patch({ rotation: 0 })],
    ['Reset crop', editable && (Boolean(layer.edges) || layer.kind === 'video' && Boolean(layer.crop)), () => patch({ edges: undefined, ...(layer.kind === 'video' ? { crop: 0 } : {}) })],
    ['Flip horizontally', editable, () => patch({ flipX: !layer.flipX })], ['Flip vertically', editable, () => patch({ flipY: !layer.flipY })],
    ['Move forward', !disabled && index < layers.length - 1, () => reorder(1)], ['Move backward', !disabled && index > 0, () => reorder(-1)],
    ['Move to top', !disabled && index < layers.length - 1, () => reorder(layers.length - 1 - index)], ['Move to bottom', !disabled && index > 0, () => reorder(-index)],
    ['Duplicate', !disabled && layers.length < 12, () => {
      const duplicate = { ...layer, id: crypto.randomUUID(), locked: false, x: layer.x + 2, y: layer.y + 2 }
      update([...layers, duplicate])
      select(duplicate.id)
    }],
    [layer.locked ? 'Unlock' : 'Lock', !disabled, () => patch({ locked: !layer.locked })],
    [layer.visible ? 'Hide' : 'Show', !disabled, () => { patch({ visible: !layer.visible }); if (layer.visible) select(null) }],
    ['Remove', !disabled, () => { update(layers.filter((item) => item.id !== id)); select(null) }],
  ]
  return createPortal(<div ref={menu} role="group" aria-label="Source actions" className="fixed z-[150] max-h-[75vh] w-48 overflow-y-auto rounded-md border border-line bg-card p-1 shadow-xl"
    style={{ left: Math.max(8, Math.min(x, window.innerWidth - 200)), top: Math.max(8, Math.min(y, window.innerHeight * .25 - 8)) }}>
    {actions.map(([label, enabled, action]) => <button type="button" key={label} disabled={!enabled}
      className="block w-full rounded px-2 py-1 text-left text-xs hover:bg-surface focus-visible:bg-surface disabled:opacity-40"
      onClick={() => { action(); close() }}>{label}</button>)}
  </div>, document.body)
}

const cameraControls = [['width', 'Resolution width'], ['height', 'Resolution height'], ['frameRate', 'Frame rate'], ['brightness', 'Brightness'], ['contrast', 'Contrast'], ['saturation', 'Saturation'], ['sharpness', 'Sharpness'], ['exposureCompensation', 'Exposure compensation'], ['exposureTime', 'Exposure time'], ['colorTemperature', 'White balance temperature'], ['focusDistance', 'Focus distance'], ['zoom', 'Zoom']] as const
const manualModes: Record<string, string> = { exposureTime: 'exposureMode', colorTemperature: 'whiteBalanceMode', focusDistance: 'focusMode' }
type Capability = { min: number; max: number; step?: number }

function DisplayCaptureProperties({ layer, disabled, onError }: { layer: Extract<CaptureLayer, { kind: 'capture' }>; disabled: boolean; onError: (message: string) => void }) {
  const connected = desktopBridge.studio.getSceneCaptureTrack(layer.captureId)?.readyState === 'live'
  const [busy, setBusy] = useState(false)
  return <div className="grid gap-2"><p className="text-xs">{layer.captureType === 'window' ? 'Window capture' : 'Display capture'} · {connected ? 'Connected' : 'Unavailable'}</p>
    {!connected && <><p className="text-[10px] text-muted">Select the display or window again to restore this source. Its saved transform will be kept.</p>
      <button type="button" className="apx-studio-tool-button" disabled={disabled || busy} onClick={() => {
        setBusy(true)
        void desktopBridge.studio.addSceneCapture(layer.captureId).catch((cause) => onError(cause instanceof Error ? cause.message : 'The capture source could not reconnect.')).finally(() => setBusy(false))
      }}>{busy ? 'Waiting for source…' : 'Reconnect capture source'}</button></>}
  </div>
}

function CameraProperties({ layer, patch, disabled, onError }: { layer: CaptureLayer; patch: Patch; disabled: boolean; onError: (message: string) => void }) {
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const track = layer.kind === 'camera' ? desktopBridge.studio.getSceneCameraTrack(layer.deviceId) : desktopBridge.studio.getPrimaryCaptureTrack()
  const caps = track?.getCapabilities?.() as Record<string, Capability | string[]> | undefined
  const settings = track?.getSettings() as Record<string, number> | undefined
  async function refreshDevices() {
    setDevices((await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((device) => device.kind === 'videoinput' && device.deviceId))
  }
  async function replaceCamera(deviceId: string) {
    if (layer.kind !== 'camera' || !deviceId || deviceId === layer.deviceId) return
    setBusy(true)
    try {
      const result = await desktopBridge.studio.connectSceneCamera(deviceId)
      patch({ deviceId: result.deviceId || deviceId, naturalWidth: result.width, naturalHeight: result.height })
      await refreshDevices()
      refresh((value) => value + 1)
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'The replacement camera could not start.') }
    finally { setBusy(false) }
  }
  async function change(action: () => Promise<MediaTrackSettings>) {
    setBusy(true)
    try {
      const result = await action()
      patch({ naturalWidth: result.width, naturalHeight: result.height })
      refresh((value) => value + 1)
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'The camera settings could not be applied.') }
    finally { setBusy(false) }
  }
  return <div key={revision} className="grid gap-2">
    {!track && layer.kind === 'video' && <p>Select the primary camera first.</p>}
    {layer.kind === 'camera' && <label className="grid gap-1">Camera device
      <select className="apx-studio-select" value={layer.deviceId} disabled={disabled || busy} onFocus={() => void refreshDevices()}
        onChange={(event) => void replaceCamera(event.target.value)}>
        <option value={layer.deviceId}>{track?.label || 'Configured camera (unavailable)'}</option>
        {devices.filter((device) => device.deviceId !== layer.deviceId).map((device, index) =>
          <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}
      </select>
      <span className="text-[10px] text-muted">Replacing a device keeps this source’s transform, layer and lock settings.</span>
    </label>}
    {track && cameraControls.map(([key, label]) => {
      const range = caps?.[key]
      const mode = manualModes[key]
      if (!range || Array.isArray(range) || range.max <= range.min || !Number.isFinite(settings?.[key]) || (mode && !(caps?.[mode] as string[] | undefined)?.includes('manual'))) return null
      return <label key={key} className="flex items-center justify-between gap-2 text-xs">{label}
        <input type="number" className="apx-studio-input w-24" disabled={disabled || busy} min={range.min} max={range.max} step={range.step || 'any'}
          defaultValue={settings?.[key]} onBlur={(event) => {
            const value = event.currentTarget.valueAsNumber
            if (!Number.isFinite(value) || value < range.min || value > range.max || value === settings?.[key]) return
            void change(async () => {
              const constraints = track.getConstraints()
              if (key === 'width' || key === 'height' || key === 'frameRate') await track.applyConstraints({ ...constraints, [key]: { exact: value } })
              else await track.applyConstraints({ ...constraints, advanced: [{ ...Object.assign({}, ...(constraints.advanced ?? [])), ...(mode ? { [mode]: 'manual' } : {}), [key]: value }] })
              return track.getSettings()
            })
          }} />
      </label>
    })}
    <label className="flex gap-2"><input type="checkbox" disabled={disabled} checked={Boolean(layer.flipX)} onChange={(event) => patch({ flipX: event.target.checked })} />Mirror horizontally</label>
  </div>
}

export function StudioSourceInspector({ layer, mode, source, primaryCamera, disabled, patch, onError, snapSensitivity, onSnapSensitivityChange, rotationSnapping, onRotationSnappingChange }: {
  layer: CaptureLayer; mode: SourceInspectorMode; source?: Point; primaryCamera: boolean; disabled: boolean; patch: Patch; onError: (message: string) => void
  snapSensitivity: number; onSnapSensitivityChange: (value: number) => void
  rotationSnapping: boolean; onRotationSnappingChange: (value: boolean) => void
}) {
  const locked = disabled || layer.locked
  if (mode === 'properties') return <div className="grid gap-2">
    {layer.kind === 'text' && <label>Text<input className="apx-studio-input mt-1 w-full" disabled={locked} maxLength={160} value={layer.text} onChange={(event) => patch({ text: event.target.value })} /></label>}
    {layer.kind === 'color' && <label className="flex items-center justify-between">Color<input type="color" disabled={locked} value={layer.color} onChange={(event) => patch({ color: event.target.value })} /></label>}
    {layer.kind === 'capture' && <DisplayCaptureProperties layer={layer} disabled={locked} onError={onError} />}
    {(layer.kind === 'camera' || (layer.kind === 'video' && primaryCamera)) && <CameraProperties layer={layer} patch={patch} disabled={locked} onError={onError} />}
  </div>
  if (mode === 'filters') return layer.kind === 'text' || layer.kind === 'color' ? <p>No image filters for this source.</p> : <fieldset disabled={locked} className="grid gap-2">
    <legend>Software filters</legend>
    <label className="flex gap-2"><input type="checkbox" checked={Boolean(layer.grayscale)} onChange={(event) => patch({ grayscale: event.target.checked })} />Grayscale</label>
    {(['brightness', 'contrast', 'saturation'] as const).map((filter) => <label key={filter} className="capitalize">
      {filter} · {layer.filters?.[filter] ?? 100}%
      <input type="range" className="apx-studio-range" min={0} max={200} value={layer.filters?.[filter] ?? 100}
        onChange={(event) => patch({ filters: { ...layer.filters, [filter]: Number(event.target.value) } })} />
    </label>)}
  </fieldset>
  const size = layerSize(layer, source?.x, source?.y)
  const edges = layerCrop(layer)
  const fields: [string, number, number, number, (value: number) => void][] = [
    ['X', layer.x * compositionWidth / 100, -7680, 7680, (x) => patch({ x: x * 100 / compositionWidth })],
    ['Y', layer.y * compositionHeight / 100, -4320, 4320, (y) => patch({ y: y * 100 / compositionHeight })],
    ['Width', size.width, 1, 7680, (width) => patch({ width: width * 100 / layer.scale })],
    ['Height', size.height, 1, 4320, (height) => patch({ height: height * 100 / layer.scale })],
    ['Scale %', layer.scale, 1, 400, (scale) => patch({ scale })],
    ['Rotation °', layer.rotation ?? 0, -360, 360, (rotation) => patch({ rotation })],
    ['Opacity %', layer.opacity ?? 100, 0, 100, (opacity) => patch({ opacity })],
    ...(['left', 'top', 'right', 'bottom'] as const).map((edge): typeof fields[number] => {
      const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const
      return [`Crop ${edge} %`, edges[edge], 0, Math.floor(98 - edges[opposite[edge]]), (value) => patch({
        edges: { ...edges, [edge]: value }, width: size.width * 100 / layer.scale, height: size.height * 100 / layer.scale,
      })]
    }),
  ]
  return <div className="grid gap-2">
    <fieldset disabled={locked} className="grid grid-cols-2 gap-1.5">
      {fields.map(([name, value, min, max, save]) => <label key={name}>{name}<input key={value.toFixed(2)}
        className="apx-studio-input block w-full" type="number" min={min} max={max} step="any" defaultValue={Number(value.toFixed(2))}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
        onBlur={(event) => {
          const next = event.currentTarget.valueAsNumber
          if (Number.isFinite(next) && next !== Number(value.toFixed(2))) save(Math.max(min, Math.min(max, next)))
        }} /></label>)}
    </fieldset>
    <div className="grid gap-1 border-t border-line pt-2 text-xs">
      <label className="flex items-center gap-2"><input type="checkbox" disabled={locked} checked={Boolean(layer.aspectLocked)} onChange={(event) => patch({ aspectLocked: event.target.checked })} />Lock aspect ratio</label>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={locked} checked={Boolean(layer.flipX)} onChange={(event) => patch({ flipX: event.target.checked })} />Mirror horizontally</label>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={locked} checked={Boolean(layer.flipY)} onChange={(event) => patch({ flipY: event.target.checked })} />Mirror vertically</label>
      <label className="flex items-center gap-2"><input type="checkbox" disabled={locked} checked={rotationSnapping} onChange={(event) => onRotationSnappingChange(event.target.checked)} />Snap rotation to 15° increments near alignment</label>
      <label className="mt-1 flex items-center justify-between gap-2">Alignment snap sensitivity
        <select className="apx-studio-select" value={snapSensitivity} onChange={(event) => onSnapSensitivityChange(Number(event.target.value))}>
          <option value={0}>Off</option><option value={4}>4 canvas px</option><option value={8}>8 canvas px</option><option value={12}>12 canvas px</option><option value={24}>24 canvas px</option>
        </select>
      </label>
      <p className="text-[10px] text-muted">Hold Ctrl while moving to bypass snapping. Hold Alt and drag an edge to crop.</p>
    </div>
  </div>
}
