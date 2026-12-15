import type { CaptureLayer } from './studioScenes.ts'

/** Resource keys referenced by a scene arrangement, including hidden layers. */
export function sceneResourceIds(layers: readonly CaptureLayer[], kind: 'camera' | 'capture') {
  return new Set(layers.flatMap((layer) => kind === 'camera'
    ? layer.kind === 'camera' ? [layer.deviceId] : []
    : layer.kind === 'capture' ? [layer.captureId] : []))
}

/** Release only resources no longer referenced by any scene or duplicate layer. */
export function releaseUnusedResources<T>(resources: Map<string, T>, retainedIds: ReadonlySet<string>, release: (resource: T) => void) {
  for (const [id, resource] of resources) {
    if (retainedIds.has(id)) continue
    resources.delete(id)
    release(resource)
  }
}

/** Share concurrent initialization for a physical device; a rejected init can be retried. */
export async function sharePendingInitialization<T>(id: string, pending: Map<string, Promise<T>>, initialize: () => Promise<T>): Promise<T> {
  const current = pending.get(id)
  if (current) return current
  const task = initialize()
  pending.set(id, task)
  try { return await task }
  finally { if (pending.get(id) === task) pending.delete(id) }
}

/** Preserve layer order while excluding sources that should not be in the output. */
export function visibleSceneLayers<T extends { visible: boolean; opacity?: number }>(layers: readonly T[]) {
  return layers.filter((layer) => layer.visible && (layer.opacity ?? 100) > 0)
}

