import { clipEdgeFade } from './editorFade.ts'
import type { EditorAsset, EditorClip, EditorProject } from './editorTypes.ts'

export type OfflineExportPlan = {
  frameRate: 30 | 60
  width: number
  height: number
  bitrate: number
  segments: { assetId: string; startFrame: number; frames: number; overlapFrames?: number; sourceWidth?: number; sourceHeight?: number; cover?: boolean; fadeIn?: number; fadeOut?: number }[]
  audio?: { assetId: string; startFrame: number; frames: number; at: number; gain: number; fadeIn: number; fadeOut: number }[]
  titles?: { clipId: string; at: number; frames: number; fadeIn?: number; fadeOut?: number }[]
}

export function offlineFrameCount(plan: OfflineExportPlan) {
  return plan.segments.reduce((total, segment) => total + segment.frames - (segment.overlapFrames ?? 0), 0)
}

function frameIndex(seconds: number, fps: number) {
  const frame = seconds * fps
  return Math.abs(frame - Math.round(frame)) < 0.0001 ? Math.round(frame) : null
}

function offlineSource(asset: EditorAsset) {
  return asset.offlineLocalMedia ?? (asset.source === 'local-file' ? asset : undefined)
}

function isPlain(clip: EditorClip) {
  return !clip.muted && clip.volume === 1 && !clip.fadeIn && !clip.fadeOut
    && !clip.audioFadeInSeconds && !clip.audioFadeOutSeconds && !clip.transitionOut
    && (clip.scalePercent ?? 100) === 100 && !clip.offsetXPercent && !clip.offsetYPercent
    && !clip.rotationDegrees && (clip.opacityPercent ?? 100) === 100
}

function plainOfflineExportPlan(project: EditorProject, bitrate: number): OfflineExportPlan | null {
  const { format, frameRate, width, height } = project.output
  if (format !== 'mp4' || project.tracks.some((track) => !['video', 'clip-audio'].includes(track.kind) && track.clips.length)) return null
  const videos = project.tracks.filter((track) => track.kind === 'video')
  const audios = project.tracks.filter((track) => track.kind === 'clip-audio')
  if (videos.length !== 1 || audios.length > 1) return null
  const [video] = videos
  const [audio] = audios
  if (!video.visible || video.muted || (audio && (!audio.visible || audio.muted))
    || !video.clips.length || video.clips.length > 12) return null

  const segments: OfflineExportPlan['segments'] = []
  const usedAudio = new Set<string>()
  let nextFrame = 0
  for (const clip of video.clips) {
    const asset = project.assets.find((item) => item.id === clip.assetId)
    const source = asset && offlineSource(asset)
    if (clip.kind !== 'video' || !isPlain(clip) || !asset || !source
      || !['video/mp4', 'video/x-matroska'].includes(source.mimeType) || asset.width !== width || asset.height !== height
      || clip.sourceEndSeconds === null || (asset.durationSeconds !== null && clip.sourceEndSeconds > asset.durationSeconds)) return null
    if (clip.audioDetached) {
      const linked = audio?.clips.find((item) => item.linkId && item.linkId === clip.linkId)
      if (!linked || usedAudio.has(linked.id) || linked.kind !== 'audio' || !isPlain(linked) || linked.assetId !== clip.assetId
        || linked.positionSeconds !== clip.positionSeconds || linked.sourceStartSeconds !== clip.sourceStartSeconds
        || linked.sourceEndSeconds !== clip.sourceEndSeconds) return null
      usedAudio.add(linked.id)
    }

    const startFrame = frameIndex(clip.sourceStartSeconds, frameRate)
    const endFrame = frameIndex(clip.sourceEndSeconds, frameRate)
    if (frameIndex(clip.positionSeconds, frameRate) !== nextFrame || startFrame === null || endFrame === null
      || startFrame < 0 || endFrame <= startFrame) return null
    const frames = endFrame - startFrame
    segments.push({ assetId: source.id, startFrame, frames })
    nextFrame += frames
  }
  if (usedAudio.size !== (audio?.clips.length ?? 0)) return null
  return { frameRate, width, height, bitrate, segments }
}

export function offlineExportPlan(project: EditorProject, bitrate: number): OfflineExportPlan | null {
  return plainOfflineExportPlan(project, bitrate) ?? editedOfflineExportPlan(project, bitrate)
}

function editedOfflineExportPlan(project: EditorProject, bitrate: number): OfflineExportPlan | null {
  const { format, frameRate, width, height } = project.output
  if (format !== 'mp4' || project.tracks.length > 5) return null
  const video = project.tracks.find((track) => track.kind === 'video')
  const embedded = project.tracks.find((track) => track.kind === 'clip-audio')
  const music = project.tracks.find((track) => track.kind === 'music')
  const text = project.tracks.find((track) => track.kind === 'text')
  if (!video?.visible || !video.clips.length || video.clips.length > 8
    || new Set(project.tracks.map((track) => track.kind)).size !== project.tracks.length) return null
  const segments: OfflineExportPlan['segments'] = []
  const audio: NonNullable<OfflineExportPlan['audio']> = []
  const titles: NonNullable<OfflineExportPlan['titles']> = []
  const overlaps = new Map<string, { incoming: number; outgoing: number }>()
  let previousEnd = 0

  function timing(clip: EditorClip) {
    const at = frameIndex(clip.positionSeconds, frameRate)
    const start = frameIndex(clip.sourceStartSeconds, frameRate)
    const end = clip.sourceEndSeconds === null ? null : frameIndex(clip.sourceEndSeconds, frameRate)
    return at === null || at < 0 || start === null || start < 0 || end === null || end <= start
      ? null : { at, startFrame: start, frames: end - start }
  }
  function linearFades(clip: EditorClip, frames: number) {
    const start = clipEdgeFade(clip, 'fadeIn')
    const end = clipEdgeFade(clip, 'fadeOut')
    if ((start.durationSeconds && start.curve !== 'linear') || (end.durationSeconds && end.curve !== 'linear')) return null
    const fadeIn = frameIndex(start.durationSeconds, frameRate)
    const fadeOut = frameIndex(end.durationSeconds, frameRate)
    return fadeIn === null || fadeOut === null || fadeIn < 0 || fadeOut < 0 || fadeIn + fadeOut > frames ? null : { fadeIn, fadeOut }
  }

  function matchesAudio(videoClip: EditorClip, audioClip: EditorClip) {
    return videoClip.audioDetached && !!audioClip.linkId && audioClip.linkId === videoClip.linkId
      && audioClip.assetId === videoClip.assetId && audioClip.positionSeconds === videoClip.positionSeconds
      && audioClip.sourceStartSeconds === videoClip.sourceStartSeconds && audioClip.sourceEndSeconds === videoClip.sourceEndSeconds
  }
  function addAudio(clip: EditorClip, incoming = 0, outgoing = 0) {
    if (clip.muted || clip.volume === 0) return true
    const range = timing(clip)
    const asset = project.assets.find((entry) => entry.id === clip.assetId)
    const source = asset && offlineSource(asset)
    const fadeIn = clip.kind === 'video' ? { durationSeconds: clip.audioFadeInSeconds ?? 0, curve: 'linear' } : clipEdgeFade(clip, 'fadeIn')
    const fadeOut = clip.kind === 'video' ? { durationSeconds: clip.audioFadeOutSeconds ?? 0, curve: 'linear' } : clipEdgeFade(clip, 'fadeOut')
    if (!range || !asset || !source || (asset.kind !== 'audio' && asset.kind !== 'video')
      || !Number.isFinite(clip.volume) || (fadeIn.durationSeconds && fadeIn.curve !== 'linear')
      || (fadeOut.durationSeconds && fadeOut.curve !== 'linear')
      || (incoming && fadeIn.durationSeconds) || (outgoing && fadeOut.durationSeconds)) return false
    const inLength = incoming || Math.min(range.frames, Math.round(fadeIn.durationSeconds * frameRate))
    const outLength = outgoing || Math.min(range.frames, Math.round(fadeOut.durationSeconds * frameRate))
    if (inLength + outLength > range.frames) return false
    audio.push({ ...range, assetId: source.id, gain: Math.max(0, Math.min(1, clip.volume)), fadeIn: inLength, fadeOut: outLength })
    return true
  }

  for (const [index, clip] of video.clips.entries()) {
    const range = timing(clip)
    const asset = project.assets.find((entry) => entry.id === clip.assetId)
    const source = asset && offlineSource(asset)
    if (!range || clip.kind !== 'video' || !asset || !source || !asset.width || !asset.height
      || !['video/mp4', 'video/x-matroska'].includes(source.mimeType)
      || (clip.scalePercent ?? 100) !== 100 || clip.offsetXPercent || clip.offsetYPercent || clip.rotationDegrees
      || (clip.opacityPercent ?? 100) !== 100
      || (clip.transitionOut && !['fade-to-black', 'fade-from-black'].includes(clip.transitionOut.type))) return null
    const fades = linearFades(clip, range.frames)
    if (!fades) return null
    const overlap = previousEnd - range.at
    const previous = segments.at(-1)
    const cover = clip.fitMode === 'cover'
    const currentAspect = asset.width / asset.height
    const outputAspect = width / height
    const fillsOutput = cover || currentAspect === outputAspect
    const previousAspect = previous ? previous.sourceWidth! / previous.sourceHeight! : currentAspect
    const previousFillsOutput = previous?.cover || previousAspect === outputAspect
    const matchingCoverage = (fillsOutput && previousFillsOutput) || (!fillsOutput && !previousFillsOutput && currentAspect === previousAspect)
    if (overlap < 0 || overlap >= range.frames || (previous && overlap >= previous.frames - (previous.overlapFrames ?? 0))
      || (overlap && (!previous || !matchingCoverage || previous.fadeOut || fades.fadeIn
        || (previous.fadeIn ?? 0) > previous.frames - overlap || fades.fadeOut > range.frames - overlap))) return null
    if (index && overlap) overlaps.get(video.clips[index - 1].id)!.outgoing = overlap
    overlaps.set(clip.id, { incoming: overlap, outgoing: 0 })
    segments.push({ assetId: source.id, startFrame: range.startFrame, frames: range.frames, overlapFrames: overlap,
      sourceWidth: asset.width, sourceHeight: asset.height, cover, ...fades })
    previousEnd = range.at + range.frames
  }

  for (const clip of video.clips) {
    const { incoming, outgoing } = overlaps.get(clip.id)!
    if (!clip.audioDetached && !video.muted && !addAudio(clip, incoming, outgoing)) return null
    if (clip.audioDetached && (incoming || outgoing) && embedded?.visible && !embedded.muted
      && !embedded.clips.some((item) => matchesAudio(clip, item))) return null
  }
  for (const track of [embedded, music]) {
    if (!track?.visible || track.muted) continue
    // Preview picks one active audio clip per track, except for audio linked to a video crossfade.
    for (const [index, clip] of track.clips.entries()) {
      if (clip.muted) continue
      const range = timing(clip)
      if (!range || range.at + range.frames > previousEnd) return null
      const linkedVideo = track.kind === 'clip-audio' ? video.clips.find((entry) => matchesAudio(entry, clip)) : undefined
      const fade = linkedVideo ? overlaps.get(linkedVideo.id) : undefined
      const previous = track.clips[index - 1]
      const previousTiming = previous && !previous.muted ? timing(previous) : null
      if (previousTiming && previousTiming.at + previousTiming.frames > range.at) {
        if (!linkedVideo || !fade?.incoming || !video.clips.some((entry) =>
          matchesAudio(entry, previous) && overlaps.get(entry.id)?.outgoing === fade.incoming)) return null
      }
      if (!addAudio(clip, fade?.incoming, fade?.outgoing)) return null
    }
  }
  if (text?.visible && !text.muted) {
    for (const clip of text.clips) {
      if (clip.muted) continue
      const range = timing(clip)
      if (!range || !clip.textStyle || range.at + range.frames > previousEnd) return null
      const fades = linearFades(clip, range.frames)
      if (!fades) return null
      titles.push({ clipId: clip.id, at: range.at, frames: range.frames, ...fades })
    }
  }
  if (audio.length > 12 || titles.length > 8) return null
  return { frameRate, width, height, bitrate, segments, audio, titles }
}
