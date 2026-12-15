import { normalizeSceneArrangement } from './studioScenePersistence.ts'

export type CaptureLayer = {
  id: string
  visible: boolean
  locked: boolean
  x: number
  y: number
  scale: number
  name?: string
  rotation?: number
  opacity?: number
  width?: number
  height?: number
  flipX?: boolean
  flipY?: boolean
  aspectLocked?: boolean
  edges?: CropEdges
  naturalWidth?: number
  naturalHeight?: number
  filters?: { brightness?: number; contrast?: number; saturation?: number }
} & ({ kind: 'video'; crop: number; grayscale: boolean }
  | { kind: 'camera'; deviceId: string; cameraRole: 'webcam' | 'handcam'; grayscale?: boolean }
  | { kind: 'capture'; captureId: string; captureType: 'display' | 'window'; grayscale?: boolean }
  | { kind: 'image'; assetId: string; grayscale?: boolean }
  | { kind: 'media'; assetId: string; grayscale?: boolean }
  | { kind: 'slideshow'; assetIds: string[]; intervalSeconds: number; grayscale?: boolean }
  | { kind: 'color'; color: string }
  | { kind: 'text'; text: string })

export type CropEdges = { left: number; top: number; right: number; bottom: number }
export const compositionWidth = 1920
export const compositionHeight = 1080

export function layerCrop(layer: CaptureLayer): CropEdges {
  const crop = layer.kind === 'video' ? Math.max(0, Math.min(49, Number.isFinite(layer.crop) ? layer.crop : 0)) : 0
  const edges = layer.edges ?? { left: crop, top: crop, right: crop, bottom: crop }
  const left = Math.max(0, Math.min(98, Number.isFinite(edges.left) ? edges.left : 0))
  const top = Math.max(0, Math.min(98, Number.isFinite(edges.top) ? edges.top : 0))
  const right = Math.max(0, Math.min(98 - left, Number.isFinite(edges.right) ? edges.right : 0))
  const bottom = Math.max(0, Math.min(98 - top, Number.isFinite(edges.bottom) ? edges.bottom : 0))
  return { left, top, right, bottom }
}

export function layerSize(layer: CaptureLayer, sourceWidth?: number, sourceHeight?: number) {
  const width = sourceWidth || layer.naturalWidth || compositionWidth
  const height = sourceHeight || layer.naturalHeight || compositionHeight
  const fit = Math.min(compositionWidth / width, compositionHeight / height)
  const legacyCropScale = layer.kind === 'video' && !layer.edges ? 1 / Math.max(.02, 1 - Math.max(0, Math.min(49, layer.crop)) * .02) : 1
  return {
    width: (layer.width ?? (layer.kind === 'text' ? compositionWidth * .6 : width * fit * legacyCropScale)) * layer.scale / 100,
    height: (layer.height ?? (layer.kind === 'text' ? compositionHeight * .07 : height * fit * legacyCropScale)) * layer.scale / 100,
  }
}

export type CaptureScene = { id: string; name: string; input: 'display' | 'camera'; layers: CaptureLayer[] }
export type SceneArrangement = { active: string; scenes: CaptureScene[]; canvas?: { width: number; height: number } }

export const sceneStorageKey = 'apx-studio-capture-scenes-v1'
export const baseVideoLayer: CaptureLayer = {
  id: 'video', kind: 'video', visible: true, locked: false, x: 50, y: 50, scale: 100, crop: 0, grayscale: false,
}

export function createCaptureScene(name: string, input: CaptureScene['input'] = 'display'): CaptureScene {
  return { id: crypto.randomUUID(), name, input, layers: [{ ...baseVideoLayer, id: crypto.randomUUID() }] }
}

export function readSceneArrangement(): SceneArrangement {
  try {
    const saved = normalizeSceneArrangement(JSON.parse(localStorage.getItem(sceneStorageKey) ?? 'null'))
    if (saved) return saved
  } catch { /* Restore local presets if the stored arrangement is invalid. */ }
  const scenes = [createCaptureScene('Gameplay'), createCaptureScene('Desktop'), createCaptureScene('Facecam', 'camera')]
  return { active: scenes[0].id, scenes }
}

export function needsComposition(layers: readonly CaptureLayer[]) {
  if (layers.length !== 1) return true
  const layer = layers[0]
  return layer.kind !== 'video' || !layer.visible || layer.x !== 50 || layer.y !== 50 || layer.scale !== 100
    || !!layer.crop || layer.grayscale || !!layer.rotation || (layer.opacity ?? 100) !== 100
    || !!layer.width || !!layer.height || !!layer.flipX || !!layer.flipY || !!layer.edges
    || Object.values(layer.filters ?? {}).some((value) => value !== 100)
}

export function moveSceneEntry<T>(list: readonly T[], index: number, step: number) {
  const target = index + step
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list]
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export function patchSceneLayer(layers: readonly CaptureLayer[], id: string, patch: Partial<CaptureLayer>) {
  return layers.map((layer) => layer.id === id ? { ...layer, ...patch } as CaptureLayer : layer)
}
