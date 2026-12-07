export type CaptureLayer = {
  id: string
  visible: boolean
  locked: boolean
  x: number
  y: number
  scale: number
} & ({ kind: 'video'; crop: number; grayscale: boolean } | { kind: 'text'; text: string })

export type CaptureScene = { id: string; name: string; input: 'display' | 'camera'; layers: CaptureLayer[] }
export type SceneArrangement = { active: string; scenes: CaptureScene[] }

export const sceneStorageKey = 'apx-studio-capture-scenes-v1'
export const baseVideoLayer: CaptureLayer = {
  id: 'video', kind: 'video', visible: true, locked: false, x: 50, y: 50, scale: 100, crop: 0, grayscale: false,
}

export function createCaptureScene(name: string, input: CaptureScene['input'] = 'display'): CaptureScene {
  return { id: crypto.randomUUID(), name, input, layers: [{ ...baseVideoLayer }] }
}

export function readSceneArrangement(): SceneArrangement {
  try {
    const saved = JSON.parse(localStorage.getItem(sceneStorageKey) ?? 'null') as SceneArrangement | null
    if (saved?.scenes.length && saved.scenes.some((scene) => scene.id === saved.active)
      && saved.scenes.every((scene) => (scene.input === 'display' || scene.input === 'camera') && scene.layers.length
        && scene.layers.filter((layer) => layer.kind === 'video').length === 1)) return saved
  } catch { /* Restore local presets if the stored arrangement is invalid. */ }
  const scenes = [createCaptureScene('Gameplay'), createCaptureScene('Desktop'), createCaptureScene('Facecam', 'camera')]
  return { active: scenes[0].id, scenes }
}

export function needsComposition(layers: readonly CaptureLayer[]) {
  if (layers.length !== 1) return true
  const layer = layers[0]
  return layer.kind !== 'video' || !layer.visible || layer.x !== 50 || layer.y !== 50 || layer.scale !== 100 || !!layer.crop || layer.grayscale
}

export function moveSceneEntry<T>(list: readonly T[], index: number, step: number) {
  const target = index + step
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list]
  const next = [...list]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
