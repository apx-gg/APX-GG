import { useEffect, useState } from 'react'
import { presets, resolveTarget, targetObjectives, validTarget, type Target } from './targets.ts'

const labels: Record<string, string> = { refresh: 'Match selected display refresh', uncapped: 'Maximum uncapped performance', consistency: 'Maximum frame-time consistency', efficiency: 'Power efficiency', balanced: 'Balanced performance and visual quality' }
export function TargetControl({ target = 'uncapped', hz, save, allowInherit = false, inherited = false, inheritLabel = 'Use global default' }: {
  target?: Target; hz?: number; save: (value: Target | undefined) => void; allowInherit?: boolean; inherited?: boolean; inheritLabel?: string
}) {
  const [custom, setCustom] = useState(!inherited && typeof target === 'number' && !presets.includes(target))
  const [draft, setDraft] = useState(typeof target === 'number' ? String(target) : '90')
  useEffect(() => { setCustom(!inherited && typeof target === 'number' && !presets.includes(target)); setDraft(typeof target === 'number' ? String(target) : '90') }, [target,inherited])
  const fps = resolveTarget(target, hz)
  const value = inherited && allowInherit ? 'inherit' : custom ? 'custom' : String(target)
  return <div className="grid gap-1 text-sm">
    <label>Performance objective<select className="block w-full rounded border border-line bg-surface p-2" value={value} onChange={e => {
      const v = e.target.value
      setCustom(v === 'custom')
      if (v === 'inherit') { save(undefined); return }
      if (v !== 'custom') save(v === 'refresh' || v === 'uncapped' || v === 'consistency' || v === 'efficiency' || v === 'balanced' ? v : Number(v))
    }}>
      {allowInherit && <option value="inherit">{inheritLabel}</option>}
      {presets.map(n => <option key={n} value={n}>Stable {n} FPS</option>)}
      {targetObjectives.filter(v => typeof v === 'string').map(v => <option key={v} value={v}>{labels[v] ?? v}</option>)}
      <option value="custom">Custom FPS</option>
    </select></label>
    {custom && <label>Custom FPS <input type="number" min={1} max={1000} className="w-20 bg-surface" value={draft} onChange={e => setDraft(e.target.value)} />
      <button type="button" className="underline" disabled={!validTarget(+draft)} onClick={() => save(+draft)}>Save FPS</button></label>}
    <small>{fps ? `${fps} FPS · ${(1000 / fps).toFixed(2)} ms per frame` : target === 'refresh' ? hz ? `Selected display · ${hz} Hz` : 'Choose a display; refresh is unavailable until resolved' : target === 'uncapped' ? 'No fixed budget · APX does not set a frame cap' : target === 'efficiency' ? 'FPS per measured GPU watt; a comparable baseline is required' : target === 'consistency' ? '1% low, P99 frame time and stutters are evaluated' : target === 'balanced' ? 'FPS is measured; visual quality requires unchanged benchmark settings' : 'No fixed budget'} · No limiter applied</small>
  </div>
}
