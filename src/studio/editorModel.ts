import { DEFAULT_HIGHLIGHT_RANGE, type StudioRecordingFile } from './types.ts'
import type { EditorAsset, EditorClip, EditorFade, EditorFadeEdge, EditorProject, EditorTrack, EditorTrackKind } from './editorTypes.ts'
import { clipEdgeFade } from './editorFade.ts'

export const MIN_CLIP_DURATION_SECONDS = 0.1
export const MIN_OUTPUT_DIMENSION = 320
export const MAX_OUTPUT_DIMENSION = 7680

export function timelineFrame(seconds: number, frameRate: number): number {
  return Math.round(seconds * frameRate) / frameRate
}

export function normalizeOutputDimension(value: number) {
  if (!Number.isFinite(value)) return 1920
  return Math.max(MIN_OUTPUT_DIMENSION, Math.min(MAX_OUTPUT_DIMENSION, Math.round(value / 2) * 2))
}

export function exportResolutionWarning(width: number, height: number): string | null {
  const maxPixels = 3840 * 2160
  const maxEdge = 4096
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) return 'Choose valid output dimensions before exporting.'
  if (width > maxEdge || height > maxEdge || width * height > maxPixels) return 'Browser export supports frames up to a 4K landscape or portrait pixel area. Reduce the custom dimensions to continue.'
  return null
}

export function audioPeakEnvelope(channels: ArrayLike<ArrayLike<number>>, bucketCount = 72): number[] {
  const length = Math.max(0, ...Array.from(channels, (channel) => channel.length))
  const count = Math.max(0, Math.min(512, Math.floor(bucketCount)))
  if (!length || !count) return []
  const peaks: number[] = []
  for (let bucket = 0; bucket < count; bucket += 1) {
    const start = Math.floor(bucket * length / count)
    const end = Math.max(start + 1, Math.floor((bucket + 1) * length / count))
    let peak = 0
    for (let channelIndex = 0; channelIndex < channels.length; channelIndex += 1) {
      const channel = channels[channelIndex]
      if (!channel) continue
      for (let sample = start; sample < Math.min(end, channel.length); sample += 1) peak = Math.max(peak, Math.abs(channel[sample] ?? 0))
    }
    peaks.push(Math.round(Math.max(0, Math.min(1, peak)) * 10_000) / 10_000)
  }
  return peaks
}

function newId() {
  return crypto.randomUUID()
}

function makeTrack(kind: EditorTrackKind, name: string): EditorTrack {
  return { id: newId(), kind, name, visible: true, muted: false, locked: false, clips: [] }
}

export function createEditorProject(name = 'Untitled project', asset?: EditorAsset, linkVideoAudio = false): EditorProject {
  const now = new Date().toISOString()
  const project: EditorProject = {
    schemaVersion: 1,
    id: newId(),
    name: name.trim() || 'Untitled project',
    createdAt: now,
    modifiedAt: now,
    assets: asset ? [asset] : [],
    tracks: [
      makeTrack('text', 'Text & overlays'),
      makeTrack('video', 'Video'),
      makeTrack('music', 'Music'),
    ],
    output: { aspectRatio: '16:9', width: 1920, height: 1080, frameRate: 60, quality: 'balanced', codec: 'auto' },
  }
  if (asset) return addAssetClip(project, asset.id, 0, linkVideoAudio)
  return project
}

export function assetFromRecording(recording: StudioRecordingFile, metadata?: { durationSeconds?: number | null; width?: number | null; height?: number | null }): EditorAsset {
  return {
    id: recording.id,
    source: recording.localFile ? 'local-file' : 'studio-recording',
    recordingId: recording.localFile ? null : recording.id,
    name: recording.name,
    kind: 'video',
    mimeType: recording.localFile?.mimeType ?? `video/${recording.extension.toLowerCase()}`,
    sizeBytes: recording.sizeBytes,
    durationSeconds: metadata?.durationSeconds ?? recording.durationSeconds,
    width: metadata?.width ?? recording.localFile?.width ?? null,
    height: metadata?.height ?? recording.localFile?.height ?? null,
    hasAudio: recording.hasAudio ?? recording.localFile?.hasAudio,
    modifiedAt: recording.modifiedAt,
    highlights: [...recording.highlights],
    unavailableHighlights: recording.unavailableHighlights,
    eventMarkers: [...(recording.eventMarkers ?? [])],
  }
}

export function relinkEditorAsset(project: EditorProject, id: string, replacement:
  Pick<EditorAsset, 'mimeType' | 'sizeBytes' | 'durationSeconds' | 'width' | 'height'> & { localId: string }) {
  const asset = project.assets.find((item) => item.id === id)
  if (!asset) throw new Error('This source no longer belongs to the project.')
  if (!replacement.mimeType.startsWith(`${asset.kind}/`) || asset.sizeBytes > 0 && replacement.sizeBytes !== asset.sizeBytes ||
    asset.width !== null && replacement.width !== asset.width || asset.height !== null && replacement.height !== asset.height) {
    throw new Error('Choose the original file. Its media type, size, or dimensions differ.')
  }
  if (asset.kind !== 'image' && (replacement.durationSeconds === null ||
    asset.durationSeconds !== null && Math.abs(replacement.durationSeconds - asset.durationSeconds) > 0.15)) {
    throw new Error('Choose the original file. Its duration differs.')
  }
  return touch({
    ...project,
    assets: project.assets.map((item): EditorAsset => item.id !== id ? item : {
      ...item, source: 'local-file', offlineLocalMedia: { id: replacement.localId, mimeType: replacement.mimeType },
      mimeType: replacement.mimeType, sizeBytes: replacement.sizeBytes,
      durationSeconds: item.durationSeconds ?? replacement.durationSeconds,
      width: item.width ?? replacement.width, height: item.height ?? replacement.height,
    }),
  })
}

export function highlightClipRange(asset: EditorAsset, marker: number, defaults: { before: number; after: number } = DEFAULT_HIGHLIGHT_RANGE) {
  if (!Number.isFinite(marker) || marker < 0 || (asset.durationSeconds !== null && marker >= asset.durationSeconds)) return null
  const range = asset.highlightEdits?.[String(marker)]
  const start = Math.max(0, marker - (range?.before ?? defaults.before))
  const end = Math.min(asset.durationSeconds ?? Infinity, marker + (range?.after ?? defaults.after))
  return end > start ? { sourceStartSeconds: start, sourceEndSeconds: end } : null
}

export function appendHighlightRanges(project: EditorProject, selection: readonly { assetId: string; time: number }[],
  defaults: { before: number; after: number } = DEFAULT_HIGHLIGHT_RANGE) {
  const assets = new Map(project.assets.map((asset) => [asset.id, asset]))
  const ranges = selection.flatMap(({ assetId, time }) => {
    const asset = assets.get(assetId)
    const range = asset && highlightClipRange(asset, time, defaults)
    return range && asset ? [{ assetId, date: asset.modifiedAt, ...range }] : []
  }).sort((a, b) => a.date.localeCompare(b.date) || a.assetId.localeCompare(b.assetId) || a.sourceStartSeconds - b.sourceStartSeconds)
  const merged: typeof ranges = []
  for (const range of ranges) {
    const previous = merged.at(-1)
    if (previous?.assetId === range.assetId && range.sourceStartSeconds < previous.sourceEndSeconds) {
      previous.sourceEndSeconds = Math.max(previous.sourceEndSeconds, range.sourceEndSeconds)
    } else merged.push(range)
  }

  let next = project
  let position = projectDuration(project)
  const clipIds: string[] = []
  for (const { assetId, sourceStartSeconds, sourceEndSeconds } of merged) {
    const existing = new Set(next.tracks.flatMap((track) => track.clips.map(({ id }) => id)))
    next = addAssetClip(next, assetId, position, true)
    const clip = next.tracks.find((track) => track.kind === 'video')?.clips.find(({ id }) => !existing.has(id))
    if (!clip) continue
    for (const id of linkedClipIds(next, [clip.id])) next = updateClip(next, id, { sourceStartSeconds, sourceEndSeconds })
    clipIds.push(clip.id)
    position += sourceEndSeconds - sourceStartSeconds
  }
  return { project: next, clipIds }
}

export function projectDuration(project: EditorProject): number {
  return project.tracks.reduce((maximum, track) => track.clips.reduce((trackMaximum, clip) => {
    const duration = clipDuration(project, clip)
    return Math.max(trackMaximum, clip.positionSeconds + duration)
  }, maximum), 0)
}

export function clipsInTimelineWindow(project: EditorProject, trackId: string, startSeconds: number, endSeconds: number): EditorClip[] {
  const track = project.tracks.find((candidate) => candidate.id === trackId)
  if (!track) return []
  const start = Math.min(startSeconds, endSeconds)
  const end = Math.max(startSeconds, endSeconds)
  return track.clips.filter((clip) => clip.positionSeconds <= end && clip.positionSeconds + clipDuration(project, clip) >= start)
}

export function clipDuration(project: EditorProject, clip: EditorClip): number {
  if (clip.kind === 'text') return Math.max(0, (clip.sourceEndSeconds ?? 0) - clip.sourceStartSeconds)
  if (clip.kind === 'image') return Math.max(0, (clip.sourceEndSeconds ?? 5) - clip.sourceStartSeconds)
  const asset = project.assets.find((candidate) => candidate.id === clip.assetId)
  const sourceEnd = clip.sourceEndSeconds ?? asset?.durationSeconds ?? clip.sourceStartSeconds
  return Math.max(0, sourceEnd - clip.sourceStartSeconds)
}

export function fitMediaInFrame(frameWidth: number, frameHeight: number, sourceWidth: number, sourceHeight: number, clip: Pick<EditorClip, 'fitMode' | 'scalePercent' | 'offsetXPercent' | 'offsetYPercent' | 'rotationDegrees' | 'opacityPercent'>) {
  if (![frameWidth, frameHeight, sourceWidth, sourceHeight].every((value) => Number.isFinite(value) && value > 0)) return null
  const baseScale = clip.fitMode === 'cover'
    ? Math.max(frameWidth / sourceWidth, frameHeight / sourceHeight)
    : Math.min(frameWidth / sourceWidth, frameHeight / sourceHeight)
  const userScale = Math.max(10, Math.min(400, clip.scalePercent ?? 100)) / 100
  const width = sourceWidth * baseScale * userScale
  const height = sourceHeight * baseScale * userScale
  return {
    centerX: frameWidth / 2 + frameWidth * Math.max(-100, Math.min(100, clip.offsetXPercent ?? 0)) / 100,
    centerY: frameHeight / 2 + frameHeight * Math.max(-100, Math.min(100, clip.offsetYPercent ?? 0)) / 100,
    width,
    height,
    rotationRadians: (Math.max(-180, Math.min(180, clip.rotationDegrees ?? 0)) * Math.PI) / 180,
    opacity: Math.max(0, Math.min(100, clip.opacityPercent ?? 100)) / 100,
  }
}

export function addAssetClip(project: EditorProject, assetId: string, positionSeconds?: number, linkVideoAudio = false): EditorProject {
  const asset = project.assets.find((candidate) => candidate.id === assetId)
  if (!asset) return project
  const track = project.tracks.find((candidate) => candidate.kind === (asset.kind === 'audio' ? 'music' : 'video'))
  if (!track) return project
  const position = positionSeconds ?? projectDuration(project)
  const clip: EditorClip = {
    id: newId(),
    assetId,
    kind: asset.kind,
    positionSeconds: Math.max(0, position),
    sourceStartSeconds: 0,
    sourceEndSeconds: asset.kind === 'image' ? 5 : asset.durationSeconds,
    volume: 1,
    muted: false,
  }
  if (!linkVideoAudio || asset.kind !== 'video' || asset.hasAudio === false) {
    return touch({ ...project, tracks: project.tracks.map((item) => item.id === track.id ? { ...item, clips: [...item.clips, clip].sort(byPosition) } : item) })
  }
  const linkId = newId()
  const audio = { ...clip, id: newId(), kind: 'audio' as const, linkId }
  const visual = { ...clip, audioDetached: true, linkId }
  const audioTrack = project.tracks.find((item) => item.kind === 'clip-audio')
  const tracks = project.tracks.flatMap((item) => {
    if (item.id === audioTrack?.id) return [{ ...item, clips: [...item.clips, audio].sort(byPosition) }]
    if (item.id !== track.id) return [item]
    const edited = { ...item, clips: [...item.clips, visual].sort(byPosition) }
    return audioTrack ? [edited] : [edited, { ...makeTrack('clip-audio', 'Video audio'), clips: [audio] }]
  })
  return touch({ ...project, tracks })
}

export function addTextClip(project: EditorProject, positionSeconds: number, text = 'Your title') {
  const track = project.tracks.find((candidate) => candidate.kind === 'text')
  if (!track) return project
  const clip: EditorClip = {
    id: newId(), assetId: null, kind: 'text', positionSeconds: Math.max(0, positionSeconds),
    sourceStartSeconds: 0, sourceEndSeconds: 4, volume: 0, muted: false,
    textStyle: { text, fontFamily: 'Arial', fontSize: 56, color: '#ffffff', align: 'center', x: 50, y: 82, opacity: 1 },
  }
  return touch({ ...project, tracks: project.tracks.map((item) => item.id === track.id ? { ...item, clips: [...item.clips, clip].sort(byPosition) } : item) })
}

export function updateClip(project: EditorProject, clipId: string, patch: Partial<EditorClip>): EditorProject {
  return touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => clip.id === clipId ? { ...clip, ...patch } : clip).sort(byPosition) })) })
}

export function setClipFade(project: EditorProject, clipId: string, edge: EditorFadeEdge, fade: EditorFade): EditorProject {
  const track = project.tracks.find((item) => item.clips.some((clip) => clip.id === clipId))
  const clip = track?.clips.find((item) => item.id === clipId)
  if (!track || !clip || track.locked || !Number.isFinite(fade.durationSeconds)) return project
  const duration = clipDuration(project, clip)
  const opposite = clipEdgeFade(clip, edge === 'fadeIn' ? 'fadeOut' : 'fadeIn')
  const ceiling = Math.max(0, duration - opposite.durationSeconds)
  const seconds = Math.max(0, Math.min(ceiling, timelineFrame(fade.durationSeconds, project.output.frameRate)))
  const previous = clipEdgeFade(clip, edge)
  if (previous.durationSeconds === seconds && previous.curve === fade.curve) return project
  return updateClip(project, clipId, { [edge]: { durationSeconds: seconds, curve: fade.curve } })
}

export function updateTrack(project: EditorProject, trackId: string, patch: Partial<Pick<EditorTrack, 'visible' | 'muted' | 'locked' | 'name'>>): EditorProject {
  return touch({ ...project, tracks: project.tracks.map((track) => track.id === trackId ? { ...track, ...patch } : track) })
}

export function linkedClipIds(project: EditorProject, clipIds: string[]): Set<string> {
  const ids = new Set(clipIds)
  const clips = project.tracks.flatMap((track) => track.clips)
  const links = new Set(clips.filter((clip) => ids.has(clip.id) && clip.linkId).map((clip) => clip.linkId))
  for (const clip of clips) if (clip.linkId && links.has(clip.linkId)) ids.add(clip.id)
  return ids
}

export function toggleClipLink(project: EditorProject, clipIds: string[]): EditorProject {
  const ids = linkedClipIds(project, clipIds)
  if (project.tracks.some((track) => track.locked && track.clips.some((clip) => ids.has(clip.id)))) return project
  const clips = project.tracks.flatMap((track) => track.clips.filter((clip) => ids.has(clip.id)))
  if (!clips.some((clip) => clip.kind === 'video') || !clips.some((clip) => clip.kind === 'audio')) return project
  const linkId = clips[0].linkId && clips.every((clip) => clip.linkId === clips[0].linkId) ? undefined : newId()
  return touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => ids.has(clip.id) ? { ...clip, linkId } : clip) })) })
}

export function splitClips(project: EditorProject, clipIds: string[], playheadSeconds: number): EditorProject {
  const ids = linkedClipIds(project, clipIds)
  const cut = timelineFrame(playheadSeconds, project.output.frameRate)
  const minimum = 1 / project.output.frameRate - 1e-8
  const crossing = (clip: EditorClip) => ids.has(clip.id) && cut - clip.positionSeconds >= minimum
    && clip.positionSeconds + clipDuration(project, clip) - cut >= minimum
  if (project.tracks.some((track) => track.locked && track.clips.some(crossing))) return project
  const clips = project.tracks.flatMap((track) => track.clips.filter(crossing))
  if (!clips.length) return project
  const rightLinks = new Map(clips.flatMap((clip) => clip.linkId ? [[clip.linkId, newId()] as const] : []))
  return touch({ ...project, tracks: project.tracks.map((track) => ({
    ...track,
    clips: track.clips.flatMap((clip) => {
      if (!crossing(clip)) return [clip]
      const sourceSplit = clip.sourceStartSeconds + (cut - clip.positionSeconds)
      return [
        { ...clip, sourceEndSeconds: sourceSplit, fadeOut: undefined, audioFadeOutSeconds: undefined, textFadeOutSeconds: undefined, transitionOut: clip.transitionOut?.type === 'fade-from-black' ? clip.transitionOut : undefined },
        { ...clip, id: newId(), linkId: clip.linkId ? rightLinks.get(clip.linkId) : undefined, positionSeconds: cut, sourceStartSeconds: sourceSplit,
          fadeIn: undefined, audioFadeInSeconds: undefined, textFadeInSeconds: undefined, transitionOut: clip.transitionOut?.type === 'fade-from-black' ? undefined : clip.transitionOut },
      ]
    }).sort(byPosition),
  })) })
}

export function splitClip(project: EditorProject, clipId: string, playheadSeconds: number): EditorProject {
  return splitClips(project, [clipId], playheadSeconds)
}

export function trimClips(project: EditorProject, clipId: string, edge: 'start' | 'end', deltaSeconds: number, snapPoints: number[] = [], tolerance = 0): EditorProject {
  const ids = linkedClipIds(project, [clipId])
  const clips = project.tracks.flatMap((track) => track.clips.filter((clip) => ids.has(clip.id)))
  const anchor = clips.find((clip) => clip.id === clipId)
  if (!anchor || project.tracks.some((track) => track.locked && track.clips.some((clip) => ids.has(clip.id)))) return project
  const frameRate = project.output.frameRate
  const anchorTime = anchor.positionSeconds + (edge === 'start' ? 0 : clipDuration(project, anchor))
  const requested = anchorTime + deltaSeconds
  let nearest = requested
  let distance = tolerance
  for (const point of snapPoints) {
    const difference = Math.abs(point - requested)
    if (difference < distance) { nearest = point; distance = difference }
  }
  const frame = 1 / frameRate
  let delta = timelineFrame(nearest, frameRate) - anchorTime
  for (const clip of clips) {
    const duration = clipDuration(project, clip)
    if (duration < frame - 1e-8) return project
    if (edge === 'start') delta = Math.max(-Math.min(clip.positionSeconds, clip.sourceStartSeconds), Math.min(duration - frame, delta))
    else {
      const asset = project.assets.find((item) => item.id === clip.assetId)
      const sourceEnd = clip.sourceStartSeconds + duration
      delta = Math.max(frame - duration, Math.min((asset?.durationSeconds ?? sourceEnd) - sourceEnd, delta))
    }
  }
  if (Math.abs(delta) < 1e-8) return project
  return touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => {
    if (!ids.has(clip.id)) return clip
    return edge === 'start'
      ? { ...clip, positionSeconds: clip.positionSeconds + delta, sourceStartSeconds: clip.sourceStartSeconds + delta }
      : { ...clip, sourceEndSeconds: clip.sourceStartSeconds + clipDuration(project, clip) + delta }
  }).sort(byPosition) })) })
}

export function removeClip(project: EditorProject, clipId: string, ripple = false): EditorProject {
  return removeClips(project, [clipId], ripple)
}

export function removeClips(project: EditorProject, clipIds: string[], ripple = false): EditorProject {
  const ids = linkedClipIds(project, clipIds)
  if (!ids.size || project.tracks.some((track) => track.locked && track.clips.some((clip) => ids.has(clip.id)))) return project
  const selected = project.tracks.flatMap((track) => track.clips.filter((clip) => ids.has(clip.id)))
  if (!selected.length) return project
  const removed = touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.filter((clip) => !ids.has(clip.id)) })) })
  if (!ripple) return removed
  const ranges: { start: number; end: number }[] = []
  for (const clip of selected.sort(byPosition)) {
    const end = clip.positionSeconds + clipDuration(project, clip)
    if (end <= clip.positionSeconds) continue
    const previous = ranges.at(-1)
    if (previous && previous.end >= clip.positionSeconds) previous.end = Math.max(previous.end, end)
    else ranges.push({ start: clip.positionSeconds, end })
  }
  return ranges.reduceRight((result, { start, end }) => rippleRange(result, start, end), removed)
}

function rippleRange(project: EditorProject, start: number, end: number): EditorProject {
  const duration = end - start
  const rightLinks = new Map<string, string>()
  return touch({ ...project, tracks: project.tracks.map((item) => item.locked ? item : ({
    ...item,
    clips: item.clips.flatMap((candidate) => {
      const candidateDuration = clipDuration(project, candidate)
      const candidateEnd = candidate.positionSeconds + candidateDuration
      if (candidate.positionSeconds >= end) return [{ ...candidate, positionSeconds: Math.max(0, candidate.positionSeconds - duration) }]
      if (candidateEnd <= start || candidateDuration <= 0) return [candidate]
      if (candidate.positionSeconds < start && candidateEnd > end) {
        const originalSourceEnd = candidate.sourceEndSeconds ?? candidate.sourceStartSeconds + candidateDuration
        const beforeDuration = start - candidate.positionSeconds
        const afterSourceStart = candidate.sourceStartSeconds + (end - candidate.positionSeconds)
        const before = { ...candidate, sourceEndSeconds: candidate.sourceStartSeconds + beforeDuration, fadeOut: undefined, transitionOut: candidate.transitionOut?.type === 'fade-from-black' ? candidate.transitionOut : undefined }
        if (candidate.linkId && !rightLinks.has(candidate.linkId)) rightLinks.set(candidate.linkId, newId())
        const after = { ...candidate, id: newId(), linkId: candidate.linkId ? rightLinks.get(candidate.linkId) : undefined, positionSeconds: start,
          sourceStartSeconds: afterSourceStart, sourceEndSeconds: originalSourceEnd, fadeIn: undefined, transitionOut: candidate.transitionOut?.type === 'fade-from-black' ? undefined : candidate.transitionOut }
        return [before, after]
      }
      if (candidate.positionSeconds < start && candidateEnd > start) return [{ ...candidate, sourceEndSeconds: candidate.sourceStartSeconds + (start - candidate.positionSeconds) }]
      if (candidate.positionSeconds < end && candidateEnd > end) {
        const removedFromSource = end - candidate.positionSeconds
        return [{ ...candidate, positionSeconds: start, sourceStartSeconds: candidate.sourceStartSeconds + removedFromSource }]
      }
      if (candidate.positionSeconds >= start && candidate.positionSeconds < end) return []
      return [candidate]
    }).sort(byPosition),
  })) })
}

export function rearrangeClips(project: EditorProject, clipIds: string[], delta: number, snapPoints: number[], tolerance: number): EditorProject {
  const moved = moveClips(project, clipIds, delta, tolerance > 0, snapPoints, tolerance)
  const video = project.tracks.find((track) => track.kind === 'video')
  const selected = video?.clips.filter((clip) => clipIds.includes(clip.id))
  if (moved === project || !video || selected?.length !== 1 || clipIds.some((id) => id !== selected[0].id)) return moved
  const anchor = selected[0]
  const after = moved.tracks.find((track) => track.id === video.id)?.clips.find((clip) => clip.id === anchor.id)
  if (!after) return moved
  const oldIndex = video.clips.indexOf(anchor)
  const center = after.positionSeconds + clipDuration(moved, after) / 2
  const targetIndex = video.clips.findIndex((clip) => clip.id !== anchor.id && center >= clip.positionSeconds && center < clip.positionSeconds + clipDuration(project, clip))
  if (targetIndex < 0) return moved
  const first = Math.min(oldIndex, targetIndex)
  const last = Math.max(oldIndex, targetIndex)
  const original = video.clips.slice(first, last + 1)
  const clips = original.filter((clip) => clip.id !== anchor.id)
  clips.splice(targetIndex - first, 0, anchor)
  const deltas = new Map<string, number>()
  let cursor = original[0].positionSeconds
  for (const [index, clip] of clips.entries()) {
    const offset = cursor - clip.positionSeconds
    for (const id of linkedClipIds(project, [clip.id])) {
      if (deltas.has(id) && deltas.get(id) !== offset) return project
      deltas.set(id, offset)
    }
    const source = original[index]
    const next = original[index + 1]
    const gap = next ? Math.max(0, next.positionSeconds - source.positionSeconds - clipDuration(project, source)) : 0
    cursor += clipDuration(project, clip) + gap
  }
  if (project.tracks.some((track) => track.clips.some((clip) => {
    const offset = deltas.get(clip.id) ?? 0
    return offset !== 0 && (track.locked || clip.positionSeconds + offset < 0)
  }))) return project
  return touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => {
    const offset = deltas.get(clip.id)
    return offset ? { ...clip, positionSeconds: clip.positionSeconds + offset } : clip
  }).sort(byPosition) })) })
}

export function duplicateClip(project: EditorProject, clipId: string): EditorProject {
  for (const track of project.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId)
    if (!clip || track.locked) continue
    const paired = clip.linkId && (clip.audioDetached || track.kind === 'clip-audio')
      ? linkedClipIds(project, [clipId]) : null
    if (paired && paired.size > 1) {
      if (project.tracks.some((item) => item.locked && item.clips.some((candidate) => paired.has(candidate.id)))) return project
      const linkId = newId()
      const offset = clipDuration(project, clip)
      return touch({ ...project, tracks: project.tracks.map((item) => {
        const copies = item.clips.filter((candidate) => paired.has(candidate.id)).map((candidate) => ({
          ...candidate, id: newId(), linkId, positionSeconds: candidate.positionSeconds + offset,
        }))
        return copies.length ? { ...item, clips: [...item.clips, ...copies].sort(byPosition) } : item
      }) })
    }
    const duplicate = { ...clip, id: newId(), linkId: undefined, positionSeconds: clip.positionSeconds + clipDuration(project, clip), textStyle: clip.textStyle ? { ...clip.textStyle } : undefined }
    return touch({ ...project, tracks: project.tracks.map((item) => item.id === track.id ? { ...item, clips: [...item.clips, duplicate].sort(byPosition) } : item) })
  }
  return project
}

export function moveClip(project: EditorProject, clipId: string, positionSeconds: number, snap = true): EditorProject {
  const clip = project.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === clipId)
  const track = project.tracks.find((candidate) => candidate.clips.some((item) => item.id === clipId))
  if (!clip || !track || track.locked) return project
  const duration = clipDuration(project, clip)
  let nextPosition = Math.max(0, positionSeconds)
  if (snap) {
    const boundaries = project.tracks.flatMap((candidateTrack) => candidateTrack.clips).filter((candidate) => candidate.id !== clipId).flatMap((candidate) => [candidate.positionSeconds, candidate.positionSeconds + clipDuration(project, candidate)])
    const target = [nextPosition, nextPosition + duration]
    const snapTo = boundaries.find((boundary) => target.some((edge) => Math.abs(edge - boundary) < 0.18))
    if (snapTo !== undefined) {
      const startDistance = Math.abs(nextPosition - snapTo)
      const endDistance = Math.abs(nextPosition + duration - snapTo)
      nextPosition = Math.max(0, snapTo - (startDistance <= endDistance ? 0 : duration))
    }
  }
  return updateClip(project, clipId, { positionSeconds: nextPosition })
}

export function moveClips(project: EditorProject, clipIds: string[], deltaSeconds: number, snap = true, snapPoints: number[] = [], tolerance = .18): EditorProject {
  const ids = linkedClipIds(project, clipIds)
  if (project.tracks.some((track) => track.locked && track.clips.some((clip) => ids.has(clip.id)))) return project
  const selected = project.tracks.flatMap((track) => track.clips.filter((clip) => ids.has(clip.id) && !track.locked))
  if (!selected.length) return project
  const minimum = Math.min(...selected.map((clip) => clip.positionSeconds))
  let delta = Math.max(-minimum, timelineFrame(minimum + deltaSeconds, project.output.frameRate) - minimum)
  if (snap) {
    const otherClips = project.tracks.flatMap((track) => track.clips).filter((clip) => !ids.has(clip.id))
    const boundaries = [...otherClips.flatMap((clip) => [clip.positionSeconds, clip.positionSeconds + clipDuration(project, clip)]), ...snapPoints.filter(Number.isFinite)]
    const movingEdges = selected.flatMap((clip) => {
      const duration = clipDuration(project, clip)
      return [clip.positionSeconds + delta, clip.positionSeconds + duration + delta]
    })
    let best: { adjustment: number; distance: number } | null = null
    for (const edge of movingEdges) for (const boundary of boundaries) {
      const adjustment = boundary - edge
      const distance = Math.abs(adjustment)
      if (distance < tolerance && (!best || distance < best.distance)) best = { adjustment, distance }
    }
    if (best) delta = Math.max(-minimum, delta + best.adjustment)
  }
  if (Math.abs(delta) < 1e-8) return project
  return touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => ids.has(clip.id) ? { ...clip, positionSeconds: Math.max(0, clip.positionSeconds + delta) } : clip).sort(byPosition) })) })
}

export function withProjectName(project: EditorProject, name: string): EditorProject {
  return touch({ ...project, name: name.trim().slice(0, 80) || 'Untitled project' })
}

export function duplicateProject(project: EditorProject): EditorProject {
  const now = new Date().toISOString()
  const idMap = new Map(project.tracks.flatMap((track) => track.clips).map((clip) => [clip.id, newId()]))
  return { ...project, id: newId(), name: `${project.name} copy`, createdAt: now, modifiedAt: now, assets: project.assets.map((asset) => ({ ...asset, highlights: [...asset.highlights] })), tracks: project.tracks.map((track) => ({ ...track, id: newId(), clips: track.clips.map((clip) => ({ ...clip, id: idMap.get(clip.id)!, textStyle: clip.textStyle ? { ...clip.textStyle } : undefined })) })) }
}

function touch(project: EditorProject): EditorProject {
  return { ...project, modifiedAt: new Date().toISOString() }
}

function byPosition(a: EditorClip, b: EditorClip) { return a.positionSeconds - b.positionSeconds }
