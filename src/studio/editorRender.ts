import { clipDuration, fitMediaInFrame } from './editorModel.ts'
import type { EditorClip, EditorProject, EditorTrack } from './editorTypes.ts'
import { clipFadeEnvelope } from './editorFade.ts'

export function activeClipAt(project: EditorProject, track: EditorTrack | undefined, seconds: number, audible = false) {
  if (!track?.visible || (audible && track.muted)) return null
  for (let index = track.clips.length - 1; index >= 0; index--) {
    const clip = track.clips[index]
    if (clip.positionSeconds <= seconds && seconds < clip.positionSeconds + clipDuration(project, clip) && !(audible && clip.muted)) return clip
  }
  return null
}

export function sourceTimeAt(clip: EditorClip, seconds: number) {
  return clip.sourceStartSeconds + Math.max(0, seconds - clip.positionSeconds)
}

export function canReuseVideoAudio(visual: EditorClip | null, audio: EditorClip | null) {
  return !!visual?.audioDetached && !!audio && visual.assetId === audio.assetId &&
    Math.abs(visual.sourceStartSeconds - visual.positionSeconds - audio.sourceStartSeconds + audio.positionSeconds) < .000001
}

export function timelineCrossfade(project: EditorProject, track: EditorTrack | undefined, incoming: EditorClip | null, seconds: number) {
  if (!track || incoming?.kind !== 'video') return null
  const start = incoming.positionSeconds
  const end = start + clipDuration(project, incoming)
  const outgoing = track.clips.findLast((clip) => {
    const clipEnd = clip.positionSeconds + clipDuration(project, clip)
    return clip.kind === 'video' && clip.positionSeconds < start && clipEnd > seconds && clipEnd < end
  })
  if (!outgoing) return null
  const overlapEnd = outgoing.positionSeconds + clipDuration(project, outgoing)
  return { outgoing, start, end: overlapEnd }
}

export function crossfadeProgress(fade: NonNullable<ReturnType<typeof timelineCrossfade>>, seconds: number) {
  return Math.max(0, Math.min(1, (seconds - fade.start) / (fade.end - fade.start)))
}

export function outgoingVideoAudio(track: EditorTrack | undefined, outgoing: EditorClip, seconds: number) {
  return track?.visible && !track.muted ? track.clips.findLast((clip) =>
    !clip.muted && canReuseVideoAudio(outgoing, clip) && clip.positionSeconds <= seconds
      && (clip.sourceEndSeconds === null || seconds < clip.positionSeconds + clip.sourceEndSeconds - clip.sourceStartSeconds)) ?? null : null
}

export function clipGainAt(clip: EditorClip, project: EditorProject, seconds: number, multiplier = 1) {
  if (clip.muted) return 0
  const elapsed = Math.max(0, seconds - clip.positionSeconds)
  const remaining = Math.max(0, clipDuration(project, clip) - elapsed)
  if (clip.kind === 'audio') return Math.min(1, Math.max(0, clip.volume * multiplier * clipFadeEnvelope(clip, elapsed + remaining, elapsed)))
  const fadeIn = clip.audioFadeInSeconds ?? 0
  const fadeOut = clip.audioFadeOutSeconds ?? 0
  return Math.min(1, Math.max(0, clip.volume * multiplier * Math.min(1, fadeIn ? elapsed / fadeIn : 1, fadeOut ? remaining / fadeOut : 1)))
}

export function drawTimelineFrame(context: CanvasRenderingContext2D, project: EditorProject, seconds: number, clip: EditorClip | null, media: HTMLVideoElement | HTMLImageElement | null, frame: Pick<EditorProject['output'], 'width' | 'height'> = project.output,
  blend?: { clip: EditorClip; media: HTMLVideoElement; progress: number }) {
  const { width, height } = frame
  context.setTransform(context.canvas.width / width, 0, 0, context.canvas.height / height, 0, 0)
  context.fillStyle = '#050506'
  context.fillRect(0, 0, width, height)
  const drawClip = (layer: EditorClip, source: HTMLVideoElement | HTMLImageElement, opacity: number) => {
    const isVideo = 'videoWidth' in source
    const layout = fitMediaInFrame(width, height, isVideo ? source.videoWidth : source.naturalWidth, isVideo ? source.videoHeight : source.naturalHeight, layer)
    if (layout) {
      context.save()
      context.translate(layout.centerX, layout.centerY)
      context.rotate(layout.rotationRadians)
      context.globalAlpha = opacity * layout.opacity * clipFadeEnvelope(layer, clipDuration(project, layer), seconds - layer.positionSeconds)
      context.drawImage(source, -layout.width / 2, -layout.height / 2, layout.width, layout.height)
      context.restore()
    }
  }
  if (blend) drawClip(blend.clip, blend.media, 1)
  if (media && clip) drawClip(clip, media, blend?.progress ?? 1)
  const textTrack = project.tracks.find((track) => track.kind === 'text')
  for (const title of textTrack?.visible && !textTrack.muted ? textTrack.clips : []) {
    const elapsed = seconds - title.positionSeconds
    const remaining = clipDuration(project, title) - elapsed
    if (title.muted || elapsed < 0 || remaining <= 0) continue
    drawEditorTitle(context, title, frame, height / project.output.height, clipFadeEnvelope(title, elapsed + remaining, elapsed))
  }
}

export function drawEditorTitle(context: CanvasRenderingContext2D, title: EditorClip,
  frame: Pick<EditorProject['output'], 'width' | 'height'>, scale = 1, opacity = 1) {
  const style = title.textStyle
  if (!style) return
  const { width, height } = frame
  context.save()
  context.globalAlpha = style.opacity * opacity
  context.fillStyle = style.color
  const fontSize = style.fontSize * scale
  context.font = `600 ${fontSize}px ${style.fontFamily}`
  context.textAlign = style.align
  context.textBaseline = 'middle'
  context.shadowColor = 'rgba(0,0,0,.75)'
  context.shadowBlur = Math.max(0, fontSize / 12)
  context.fillText(style.text, width * style.x / 100, height * style.y / 100, width * .9)
  context.restore()
}
