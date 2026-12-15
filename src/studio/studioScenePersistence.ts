import type { CaptureLayer, CaptureScene, SceneArrangement } from './studioScenes.ts'

export type VersionedSceneArrangement = { schemaVersion: 1; arrangement: SceneArrangement }

const text = (value: unknown, max = 2048): value is string => typeof value === 'string' && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
const number = (value: unknown, min = -100_000, max = 100_000): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

function normalizeLayer(value: unknown): CaptureLayer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const layer = value as Record<string, unknown>
  if (!text(layer.id, 128) || !layer.id || typeof layer.visible !== 'boolean' || typeof layer.locked !== 'boolean' ||
      !number(layer.x, -10_000, 10_000) || !number(layer.y, -10_000, 10_000) || !number(layer.scale, 1, 1000)) return null
  const kind = layer.kind
  if (!['video', 'camera', 'capture', 'image', 'media', 'slideshow', 'color', 'text'].includes(String(kind))) return null
  if (layer.name !== undefined && !text(layer.name, 256)) return null
  for (const key of ['rotation', 'opacity', 'width', 'height', 'naturalWidth', 'naturalHeight'] as const) {
    const min = key === 'rotation' ? -360_000 : 0
    const max = key === 'rotation' ? 360_000 : key === 'opacity' ? 100 : 100_000
    if (layer[key] !== undefined && !number(layer[key], min, max)) return null
  }
  if (layer.edges !== undefined) {
    const edges = layer.edges
    if (!edges || typeof edges !== 'object' || !(['left', 'right', 'top', 'bottom'] as const).every((key) => number((edges as Record<string, unknown>)[key], 0, 98))) return null
  }
  if (layer.filters !== undefined) {
    const filters = layer.filters
    if (!filters || typeof filters !== 'object' || !(['brightness', 'contrast', 'saturation'] as const).every((key) =>
      (filters as Record<string, unknown>)[key] === undefined || number((filters as Record<string, unknown>)[key], 0, 300))) return null
  }
  if (kind === 'video') {
    if (!number(layer.crop, 0, 49) || typeof layer.grayscale !== 'boolean') return null
  } else if (kind === 'camera') {
    if (!text(layer.deviceId, 512) || !layer.deviceId || (layer.cameraRole !== 'webcam' && layer.cameraRole !== 'handcam')) return null
  } else if (kind === 'capture') {
    if (!text(layer.captureId, 512) || !layer.captureId || (layer.captureType !== 'display' && layer.captureType !== 'window')) return null
  } else if (kind === 'image' || kind === 'media') {
    if (!text(layer.assetId, 512) || !layer.assetId) return null
  } else if (kind === 'slideshow') {
    if (!Array.isArray(layer.assetIds) || layer.assetIds.length > 500 || !layer.assetIds.every((id) => text(id, 512)) ||
        !number(layer.intervalSeconds, 1, 3600)) return null
  } else if (kind === 'color') {
    if (!text(layer.color, 128)) return null
  } else if (kind === 'text') {
    if (!text(layer.text, 10_000)) return null
  }
  return structuredClone(layer) as CaptureLayer
}

export function normalizeSceneArrangement(input: unknown): SceneArrangement | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const value = input as Record<string, unknown>
  if (!text(value.active, 128) || !Array.isArray(value.scenes) || !value.scenes.length || value.scenes.length > 100) return null
  const canvas = value.canvas === undefined ? { width: 1920, height: 1080 } : value.canvas
  if (!canvas || typeof canvas !== 'object' || (canvas as Record<string, unknown>).width !== 1920 ||
      (canvas as Record<string, unknown>).height !== 1080) return null
  const ids = new Set<string>()
  const sourceIds = new Set<string>()
  const scenes: CaptureScene[] = []
  for (let sceneIndex = 0; sceneIndex < value.scenes.length; sceneIndex++) {
    const candidate = value.scenes[sceneIndex]
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null
    const scene = candidate as Record<string, unknown>
    if (!text(scene.id, 128) || !scene.id || ids.has(scene.id) || !text(scene.name, 256) ||
        (scene.input !== 'display' && scene.input !== 'camera') || !Array.isArray(scene.layers) || scene.layers.length > 256) return null
    ids.add(scene.id)
    const layers = scene.layers.map(normalizeLayer)
    if (layers.some((layer) => layer === null)) return null
    const localIds = new Set<string>()
    const uniqueLayers = (layers as CaptureLayer[]).map((layer) => {
      if (localIds.has(layer.id)) return null
      localIds.add(layer.id)
      if (!sourceIds.has(layer.id)) {
        sourceIds.add(layer.id)
        return layer
      }
      // Older scene duplication reused layer IDs across scenes. Repair IDs during migration.
      let id = `${layer.id}-${scene.id}`.slice(0, 128)
      let suffix = 2
      while (sourceIds.has(id) || localIds.has(id)) id = `${layer.id}-${scene.id}-${suffix++}`.slice(0, 128)
      sourceIds.add(id)
      return { ...layer, id }
    })
    if (uniqueLayers.some((layer) => layer === null)) return null
    scenes.push({ id: scene.id, name: scene.name, input: scene.input, layers: uniqueLayers as CaptureLayer[] })
  }
  if (!scenes.some((scene) => scene.id === value.active)) return null
  return { active: value.active, scenes, canvas: { width: 1920, height: 1080 } }
}

export function decodeSceneArrangement(input: unknown): SceneArrangement | null {
  if (input && typeof input === 'object' && !Array.isArray(input) && 'schemaVersion' in input) {
    const versioned = input as Record<string, unknown>
    if (versioned.schemaVersion !== 1) return null
    return normalizeSceneArrangement(versioned.arrangement)
  }
  // Migrate the legacy localStorage arrangement, which had no schema marker.
  return normalizeSceneArrangement(input)
}

export function encodeSceneArrangement(arrangement: SceneArrangement): VersionedSceneArrangement {
  const normalized = normalizeSceneArrangement(arrangement)
  if (!normalized) throw new TypeError('Invalid Studio scene configuration.')
  return { schemaVersion: 1, arrangement: normalized }
}
