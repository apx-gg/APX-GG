import { compositionHeight, compositionWidth, layerCrop, layerSize, type CaptureLayer } from './studioScenes.ts'

export type Point = { x: number; y: number }
export type ScreenMatrix = Pick<DOMMatrixReadOnly, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>
export type Handle = 'move' | 'rotate' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
export type AlignmentGuides = { x?: number; y?: number }
export const resizeHandles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))

/** Convert browser CSS-pixel pointer coordinates into composition coordinates. */
export function clientToComposition(point: Point, matrix: ScreenMatrix): Point | null {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-12) return null
  const x = point.x - matrix.e
  const y = point.y - matrix.f
  return { x: (matrix.d * x - matrix.c * y) / determinant, y: (matrix.a * y - matrix.b * x) / determinant }
}

export function rotatePoint(point: Point, degrees: number): Point {
  const radians = degrees * Math.PI / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos }
}

export function layerCenter(layer: CaptureLayer): Point {
  return { x: layer.x * compositionWidth / 100, y: layer.y * compositionHeight / 100 }
}

export function layerBounds(layer: CaptureLayer, source?: Point) {
  const size = layerSize(layer, source?.x, source?.y)
  const crop = layerCrop(layer)
  return {
    x: (crop.left / 100 - .5) * size.width,
    y: (crop.top / 100 - .5) * size.height,
    width: (1 - (crop.left + crop.right) / 100) * size.width,
    height: (1 - (crop.top + crop.bottom) / 100) * size.height,
  }
}

function axisAlignedBounds(layer: CaptureLayer, source?: Point) {
  const localBounds = layerBounds(layer, source)
  const center = layerCenter(layer)
  const corners = [
    { x: localBounds.x, y: localBounds.y },
    { x: localBounds.x + localBounds.width, y: localBounds.y },
    { x: localBounds.x + localBounds.width, y: localBounds.y + localBounds.height },
    { x: localBounds.x, y: localBounds.y + localBounds.height },
  ].map((point) => {
    const flipped = { x: point.x * (layer.flipX ? -1 : 1), y: point.y * (layer.flipY ? -1 : 1) }
    const rotated = rotatePoint(flipped, layer.rotation ?? 0)
    return { x: center.x + rotated.x, y: center.y + rotated.y }
  })
  const xs = corners.map(({ x }) => x)
  const ys = corners.map(({ y }) => y)
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
  return { left, right, top, bottom, centerX: (left + right) / 2, centerY: (top + bottom) / 2 }
}

/** Snap a moved source's edges/center to canvas and other-source alignment anchors. */
export function snapSourceAlignment(layers: readonly CaptureLayer[], proposed: CaptureLayer, source?: Point, sensitivity = 12, bypass = false) {
  if (bypass || !Number.isFinite(sensitivity) || sensitivity <= 0) return { layer: proposed, guides: {} as AlignmentGuides }
  const own = axisAlignedBounds(proposed, proposed.kind === 'video' ? source : undefined)
  const xTargets = [0, compositionWidth / 2, compositionWidth]
  const yTargets = [0, compositionHeight / 2, compositionHeight]
  for (const target of layers) {
    if (target.id === proposed.id || !target.visible || (target.opacity ?? 100) <= 0) continue
    const bounds = axisAlignedBounds(target, target.kind === 'video' ? source : undefined)
    xTargets.push(bounds.left, bounds.centerX, bounds.right)
    yTargets.push(bounds.top, bounds.centerY, bounds.bottom)
  }
  function nearest(targets: number[], anchors: number[]) {
    let match: { delta: number; guide: number } | null = null
    for (const anchor of anchors) for (const guide of targets) {
      const delta = guide - anchor
      if (Math.abs(delta) <= sensitivity && (!match || Math.abs(delta) < Math.abs(match.delta))) match = { delta, guide }
    }
    return match
  }
  const x = nearest(xTargets, [own.left, own.centerX, own.right])
  const y = nearest(yTargets, [own.top, own.centerY, own.bottom])
  return {
    layer: { ...proposed, x: proposed.x + (x?.delta ?? 0) * 100 / compositionWidth,
      y: proposed.y + (y?.delta ?? 0) * 100 / compositionHeight },
    guides: { ...(x ? { x: x.guide } : {}), ...(y ? { y: y.guide } : {}) } as AlignmentGuides,
  }
}

export function snapRotation(degrees: number, increment = 15, tolerance = 3) {
  if (!Number.isFinite(degrees) || increment <= 0) return degrees
  const nearest = Math.round(degrees / increment) * increment
  return Math.abs(nearest - degrees) <= tolerance ? nearest : degrees
}

/** Hit test in composition space, honoring paint order, visibility, rotation and flips. */
export function sourceAtPoint(layers: readonly CaptureLayer[], point: Point, source?: Point): CaptureLayer | null {
  for (let index = layers.length - 1; index >= 0; index--) {
    const layer = layers[index]
    if (!layer.visible || (layer.opacity ?? 100) <= 0) continue
    const center = layerCenter(layer)
    const local = rotatePoint({ x: point.x - center.x, y: point.y - center.y }, -(layer.rotation ?? 0))
    if (layer.flipX) local.x *= -1
    if (layer.flipY) local.y *= -1
    const bounds = layerBounds(layer, layer.kind === 'video' ? source : undefined)
    if (local.x >= bounds.x && local.x <= bounds.x + bounds.width && local.y >= bounds.y && local.y <= bounds.y + bounds.height) return layer
  }
  return null
}

export function finishSourceTransform(original: CaptureLayer, proposed: CaptureLayer, cancelled: boolean) {
  return cancelled ? original : proposed
}

export function nudgeSource(layer: CaptureLayer, direction: 'left' | 'right' | 'up' | 'down', pixels = 1) {
  if (layer.locked || !layer.visible) return layer
  const distance = Math.max(1, Math.min(10, Math.floor(pixels)))
  const delta = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[direction]
  return { ...layer, x: layer.x + delta[0] * distance * 100 / compositionWidth,
    y: layer.y + delta[1] * distance * 100 / compositionHeight }
}

export function transformSource(layer: CaptureLayer, handle: Handle, start: Point, point: Point, source?: Point, free = false, crop = false, rotationSnapping = true): CaptureLayer {
  if (layer.locked || !layer.visible) return layer
  const center = layerCenter(layer)
  const delta = { x: point.x - start.x, y: point.y - start.y }
  if (handle === 'move') return { ...layer, x: layer.x + delta.x * 100 / compositionWidth, y: layer.y + delta.y * 100 / compositionHeight }
  if (handle === 'rotate') {
    const angle = (p: Point) => Math.atan2(p.y - center.y, p.x - center.x)
    const degrees = (layer.rotation ?? 0) + (angle(point) - angle(start)) * 180 / Math.PI
    const normalized = ((degrees % 360 + 540) % 360) - 180
    return { ...layer, rotation: free || !rotationSnapping ? normalized : snapRotation(normalized) }
  }
  const { width, height } = layerSize(layer, source?.x, source?.y)
  const local = rotatePoint(delta, -(layer.rotation ?? 0))
  if (layer.flipX) local.x *= -1
  if (layer.flipY) local.y *= -1
  const xDir = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0
  const yDir = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0
  const edges = layerCrop(layer)
  if (crop && (!xDir || !yDir)) {
    if (xDir === 1) edges.right = clamp(edges.right - local.x / width * 100, 0, 98 - edges.left)
    if (xDir === -1) edges.left = clamp(edges.left + local.x / width * 100, 0, 98 - edges.right)
    if (yDir === 1) edges.bottom = clamp(edges.bottom - local.y / height * 100, 0, 98 - edges.top)
    if (yDir === -1) edges.top = clamp(edges.top + local.y / height * 100, 0, 98 - edges.bottom)
    return { ...layer, edges, width: width * 100 / layer.scale, height: height * 100 / layer.scale }
  }
  const visibleX = 1 - (edges.left + edges.right) / 100
  const visibleY = 1 - (edges.top + edges.bottom) / 100
  let nextWidth = Math.max(16, width + xDir * local.x / visibleX)
  let nextHeight = Math.max(16, height + yDir * local.y / visibleY)
  if ((xDir && yDir || layer.aspectLocked && (xDir || yDir)) && !free) {
    const ratioX = nextWidth / width
    const ratioY = nextHeight / height
    const requestedRatio = xDir && !yDir ? ratioX : yDir && !xDir ? ratioY
      : Math.abs(ratioX - 1) >= Math.abs(ratioY - 1) ? ratioX : ratioY
    const ratio = Math.max(requestedRatio, 16 / width, 16 / height)
    nextWidth = width * ratio
    nextHeight = height * ratio
  }
  const anchorX = xDir > 0 ? edges.left / 100 - .5 : .5 - edges.right / 100
  const anchorY = yDir > 0 ? edges.top / 100 - .5 : .5 - edges.bottom / 100
  const shift = rotatePoint({
    x: xDir ? (width - nextWidth) * anchorX * (layer.flipX ? -1 : 1) : 0,
    y: yDir ? (height - nextHeight) * anchorY * (layer.flipY ? -1 : 1) : 0,
  }, layer.rotation ?? 0)
  return { ...layer, width: nextWidth, height: nextHeight, scale: 100,
    x: layer.x + shift.x * 100 / compositionWidth, y: layer.y + shift.y * 100 / compositionHeight }
}
