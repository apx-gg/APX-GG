import type { EditorClip, EditorFadeCurve, EditorFadeEdge } from './editorTypes.ts'

export const fadeCurves: { id: EditorFadeCurve; label: string }[] = [
  { id: 'linear', label: 'Linear' },
  { id: 'fast', label: 'Fast' },
  { id: 'slow', label: 'Slow' },
  { id: 'smooth', label: 'Smooth' },
]

export function fadeProgress(progress: number, curve: EditorFadeCurve) {
  const value = Math.max(0, Math.min(1, progress))
  if (curve === 'fast') return 1 - (1 - value) ** 2
  if (curve === 'slow') return value ** 2
  if (curve === 'smooth') return value * value * (3 - 2 * value)
  return value
}

export function clipEdgeFade(clip: EditorClip, edge: EditorFadeEdge) {
  const edited = clip[edge]
  if (edited) return edited
  if (clip.kind === 'audio' || clip.kind === 'text') {
    const key = clip.kind === 'audio' ? 'audio' : 'text'
    return { durationSeconds: clip[`${key}${edge === 'fadeIn' ? 'FadeInSeconds' : 'FadeOutSeconds'}`] ?? 0, curve: 'linear' as const }
  }
  const transition = clip.transitionOut
  const durationSeconds = transition?.type === (edge === 'fadeIn' ? 'fade-from-black' : 'fade-to-black') ? transition.durationSeconds : 0
  return { durationSeconds, curve: 'linear' as const }
}

export function clipFadeEnvelope(clip: EditorClip, duration: number, elapsed: number) {
  const start = clipEdgeFade(clip, 'fadeIn')
  const end = clipEdgeFade(clip, 'fadeOut')
  const ramp = (distance: number, fade: typeof start) => fade.durationSeconds > 0 && duration > 0
    ? fadeProgress(distance / Math.min(duration, fade.durationSeconds), fade.curve) : 1
  return Math.min(ramp(elapsed, start), ramp(duration - elapsed, end))
}
