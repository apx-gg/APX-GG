import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { compositionHeight, compositionWidth, layerSize, type CaptureLayer } from './studioScenes.ts'
import { clientToComposition, finishSourceTransform, layerBounds, layerCenter, nudgeSource, resizeHandles, snapSourceAlignment, sourceAtPoint, transformSource, type AlignmentGuides, type Handle, type Point } from './studioSourceTransform.ts'

type Props = {
  layers: readonly CaptureLayer[]
  selectedId: string | null
  source?: Point
  zoom: number
  snapSensitivity: number
  rotationSnapping: boolean
  disabled: boolean
  select: (id: string | null) => void
  preview: (layers: readonly CaptureLayer[]) => void
  commit: (layers: CaptureLayer[]) => void
  contextMenu: (id: string, x: number, y: number) => void
}

export function StudioCompositionOverlay({ layers, selectedId, source, zoom, snapSensitivity, rotationSnapping, disabled, select, preview, commit, contextMenu }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const pending = useRef(0)
  const drag = useRef<{ pointer: number; layer: CaptureLayer; handle: Handle; start: Point; next: CaptureLayer; layers: readonly CaptureLayer[]; guides: AlignmentGuides } | null>(null)
  const [draft, setDraft] = useState<CaptureLayer | null>(null)
  const [guides, setGuides] = useState<AlignmentGuides>({})
  useEffect(() => () => {
    cancelAnimationFrame(pending.current)
    if (drag.current) preview(drag.current.layers)
  }, [preview])

  useEffect(() => {
    if (selectedId) svg.current?.focus({ preventScroll: true })
  }, [selectedId])

  function point(event: PointerEvent) {
    const matrix = svg.current?.getScreenCTM()
    return matrix ? clientToComposition({ x: event.clientX, y: event.clientY }, matrix) : null
  }

  function start(event: PointerEvent, layer: CaptureLayer, handle: Handle) {
    if (event.button !== 0) return
    event.stopPropagation()
    const startPoint = point(event)
    if (!startPoint) return
    const hit = handle === 'move' ? sourceAtPoint(layers, startPoint, source) : layer
    if (!hit) return
    select(hit.id)
    if (disabled || hit.locked) return
    svg.current?.setPointerCapture(event.pointerId)
    svg.current?.focus({ preventScroll: true })
    drag.current = { pointer: event.pointerId, layer: hit, handle, start: startPoint, next: hit, layers, guides: {} }
  }

  function move(event: PointerEvent) {
    const current = drag.current
    const position = point(event)
    if (!current || current.pointer !== event.pointerId || !position) return
    current.next = transformSource(current.layer, current.handle, current.start, position,
      current.layer.kind === 'video' ? source : undefined, event.shiftKey, event.altKey, rotationSnapping)
    current.guides = {}
    if (current.handle === 'move') {
      const snapped = snapSourceAlignment(current.layers, current.next, source, snapSensitivity, event.ctrlKey || event.metaKey)
      current.next = snapped.layer
      current.guides = snapped.guides
    }
    if (pending.current) return
    pending.current = requestAnimationFrame(() => {
      pending.current = 0
      if (drag.current !== current) return
      setDraft(current.next)
      setGuides(current.guides)
      preview(current.layers.map((layer) => layer.id === current.layer.id ? current.next : layer))
    })
  }

  function finish(event: PointerEvent, keep: boolean) {
    const current = drag.current
    if (!current || current.pointer !== event.pointerId) return
    drag.current = null
    cancelAnimationFrame(pending.current)
    pending.current = 0
    setDraft(null)
    setGuides({})
    if (keep) {
      const result = finishSourceTransform(current.layer, current.next, !keep)
      const next = current.layers.map((layer) => layer.id === current.layer.id ? result : layer)
      preview(next)
      if (keep && JSON.stringify(result) !== JSON.stringify(current.layer)) commit(next)
    } else {
      const original = finishSourceTransform(current.layer, current.next, true)
      preview(current.layers.map((layer) => layer.id === current.layer.id ? original : layer))
    }
  }

  function cancel() {
    const current = drag.current
    if (!current) return
    drag.current = null
    cancelAnimationFrame(pending.current)
    pending.current = 0
    setDraft(null)
    setGuides({})
    const original = finishSourceTransform(current.layer, current.next, true)
    preview(current.layers.map((layer) => layer.id === current.layer.id ? original : layer))
    if (svg.current?.hasPointerCapture(current.pointer)) svg.current.releasePointerCapture(current.pointer)
  }

  function keyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === 'Escape' && drag.current) {
      event.preventDefault()
      cancel()
      return
    }
    const direction = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[event.key] as 'left' | 'right' | 'up' | 'down' | undefined
    if (!direction || disabled) return
    const layer = layers.find((item) => item.id === selectedId && item.visible)
    if (!layer || layer.locked) return
    event.preventDefault()
    const next = nudgeSource(layer, direction, event.shiftKey ? 10 : 1)
    const updated = layers.map((item) => item.id === layer.id ? next : item)
    preview(updated)
    commit(updated)
  }

  const selected = draft ?? layers.find((layer) => layer.id === selectedId && layer.visible)
  const transform = (layer: CaptureLayer) => {
    const center = layerCenter(layer)
    return `translate(${center.x} ${center.y}) rotate(${layer.rotation ?? 0}) scale(${layer.flipX ? -1 : 1} ${layer.flipY ? -1 : 1})`
  }
  return <svg ref={svg} aria-label="Scene source controls" role="group" tabIndex={0} className="absolute inset-0 h-full w-full touch-none outline-none"
    viewBox={`0 0 ${compositionWidth} ${compositionHeight}`} style={{ transform: `scale(${zoom})` }}
    onKeyDown={keyDown}
    onPointerDown={(event) => { if (event.button === 0 && event.target === event.currentTarget) {
      const position = point(event)
      const hit = position ? sourceAtPoint(layers, position, source) : null
      select(hit?.id ?? null)
    } }}
    onPointerMove={move} onPointerUp={(event) => finish(event, true)}
    onPointerCancel={(event) => finish(event, false)} onLostPointerCapture={(event) => finish(event, false)}>
    {layers.filter((layer) => layer.visible).map((layer) => {
      const current = draft?.id === layer.id ? draft : layer
      const rect = layerBounds(current, current.kind === 'video' ? source : undefined)
      return <g key={layer.id} transform={transform(current)}>
        <rect {...rect} fill="transparent" className={layer.locked ? 'cursor-pointer' : 'cursor-move'}
          onPointerDown={(event) => start(event, layer, 'move')}
          onContextMenu={(event) => { event.preventDefault(); select(layer.id); contextMenu(layer.id, event.clientX, event.clientY) }} />
      </g>
    })}
    {guides.x !== undefined && <line x1={guides.x} x2={guides.x} y1={0} y2={compositionHeight} stroke="#58c8ff" strokeWidth={1.5} strokeDasharray="7 5" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
    {guides.y !== undefined && <line x1={0} x2={compositionWidth} y1={guides.y} y2={guides.y} stroke="#58c8ff" strokeWidth={1.5} strokeDasharray="7 5" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
    {selected && (() => {
      const rect = layerBounds(selected, selected.kind === 'video' ? source : undefined)
      const hasCrop = Object.values(selected.kind === 'video' ? { left: selected.crop, right: selected.crop, top: selected.crop, bottom: selected.crop } : selected.edges ?? {}).some((value) => Number(value) > 0)
      const full = layerSize(selected, selected.kind === 'video' ? source?.x : undefined, selected.kind === 'video' ? source?.y : undefined)
      const fullWidth = full.width
      const fullHeight = full.height
      const center = rect.x + rect.width / 2
      const handles = !selected.locked && !disabled
      const rotationY = rect.y + (rect.y < -compositionHeight * .42 ? 46 : -35)
      return <g transform={transform(selected)} stroke="var(--apx-accent, #e92352)" fill="none">
        {hasCrop && <rect x={-fullWidth / 2} y={-fullHeight / 2} width={fullWidth} height={fullHeight} strokeWidth={1} strokeDasharray="5 4" opacity={.65} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        <rect {...rect} strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
        {handles && <>
          <line x1={center} y1={rect.y} x2={center} y2={rotationY} strokeWidth={2} vectorEffect="non-scaling-stroke" pointerEvents="none" />
          <circle cx={center} cy={rotationY} r={12} fill="var(--apx-accent, #e92352)" className="cursor-grab" onPointerDown={(event) => start(event, selected, 'rotate')} />
          {resizeHandles.map((handle) => {
            const x = handle.includes('w') ? rect.x : handle.includes('e') ? rect.x + rect.width : center
            const y = handle.includes('n') ? rect.y : handle.includes('s') ? rect.y + rect.height : rect.y + rect.height / 2
            return <rect key={handle} x={x - 12} y={y - 12} width={24} height={24}
              fill="var(--apx-accent, #e92352)" style={{ cursor: `${handle}-resize` }}
              onPointerDown={(event) => start(event, selected, handle)} />
          })}
        </>}
      </g>
    })()}
  </svg>
}
