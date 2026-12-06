import type { StudioRecordingFile } from './types.ts'
import type { EditorAsset, EditorClip, EditorProject, EditorTrack, EditorTrackKind } from './editorTypes.ts'

export const MIN_CLIP_DURATION_SECONDS = 0.1
export const MIN_OUTPUT_DIMENSION = 320
export const MAX_OUTPUT_DIMENSION = 7680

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

export function createEditorProject(name = 'Untitled project', asset?: EditorAsset): EditorProject {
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
  if (asset) return addAssetClip(project, asset.id, 0)
  return project
}

export function assetFromRecording(recording: StudioRecordingFile, metadata?: { durationSeconds?: number | null; width?: number | null; height?: number | null }): EditorAsset {
  return {
    id: recording.id,
    source: 'studio-recording',
    recordingId: recording.id,
    name: recording.name,
    kind: 'video',
    mimeType: `video/${recording.extension.toLowerCase()}`,
    sizeBytes: recording.sizeBytes,
    durationSeconds: metadata?.durationSeconds ?? recording.durationSeconds,
    width: metadata?.width ?? null,
    height: metadata?.height ?? null,
    modifiedAt: recording.modifiedAt,
    highlights: [...recording.highlights],
    eventMarkers: [...(recording.eventMarkers ?? [])],
  }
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

export function addAssetClip(project: EditorProject, assetId: string, positionSeconds?: number): EditorProject {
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
  return touch({ ...project, tracks: project.tracks.map((item) => item.id === track.id ? { ...item, clips: [...item.clips, clip].sort(byPosition) } : item) })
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

export function updateTrack(project: EditorProject, trackId: string, patch: Partial<Pick<EditorTrack, 'visible' | 'muted' | 'locked' | 'name'>>): EditorProject {
  return touch({ ...project, tracks: project.tracks.map((track) => track.id === trackId ? { ...track, ...patch } : track) })
}

export function splitClip(project: EditorProject, clipId: string, playheadSeconds: number): EditorProject {
  for (const track of project.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId)
    if (!clip || track.locked) continue
    const duration = clipDuration(project, clip)
    const splitAt = playheadSeconds - clip.positionSeconds
    if (splitAt < MIN_CLIP_DURATION_SECONDS || splitAt > duration - MIN_CLIP_DURATION_SECONDS) return project
    const sourceSplit = clip.sourceStartSeconds + splitAt
    const first: EditorClip = { ...clip, sourceEndSeconds: sourceSplit }
    const second: EditorClip = { ...clip, id: newId(), positionSeconds: playheadSeconds, sourceStartSeconds: sourceSplit }
    return touch({ ...project, tracks: project.tracks.map((item) => item.id === track.id ? { ...item, clips: item.clips.flatMap((candidate) => candidate.id === clipId ? [first, second] : [candidate]).sort(byPosition) } : item) })
  }
  return project
}

export function removeClip(project: EditorProject, clipId: string, ripple = false): EditorProject {
  const track = project.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === clipId))
  if (!track || track.locked) return project
  const clip = track.clips.find((candidate) => candidate.id === clipId)!
  const start = clip.positionSeconds
  const end = clip.positionSeconds + clipDuration(project, clip)
  const duration = clipDuration(project, clip)
  return touch({ ...project, tracks: project.tracks.map((item) => ({
    ...item,
    clips: item.clips.flatMap((candidate) => {
      if (candidate.id === clipId) return []
      if (!ripple || duration <= 0) return [candidate]
      const candidateDuration = clipDuration(project, candidate)
      const candidateEnd = candidate.positionSeconds + candidateDuration
      if (candidate.positionSeconds >= end) return [{ ...candidate, positionSeconds: Math.max(0, candidate.positionSeconds - duration) }]
      if (candidateEnd <= start || candidateDuration <= 0) return [candidate]
      if (candidate.positionSeconds < start && candidateEnd > end) {
        const originalSourceEnd = candidate.sourceEndSeconds ?? candidate.sourceStartSeconds + candidateDuration
        const beforeDuration = start - candidate.positionSeconds
        const afterSourceStart = candidate.sourceStartSeconds + (end - candidate.positionSeconds)
        const before = { ...candidate, sourceEndSeconds: candidate.sourceStartSeconds + beforeDuration, transitionOut: undefined }
        const after = { ...candidate, id: newId(), positionSeconds: start, sourceStartSeconds: afterSourceStart, sourceEndSeconds: originalSourceEnd }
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

export function duplicateClip(project: EditorProject, clipId: string): EditorProject {
  for (const track of project.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId)
    if (!clip || track.locked) continue
    const duplicate = { ...clip, id: newId(), positionSeconds: clip.positionSeconds + clipDuration(project, clip), textStyle: clip.textStyle ? { ...clip.textStyle } : undefined }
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

export function moveClips(project: EditorProject, clipIds: string[], deltaSeconds: number, snap = true, snapPoints: number[] = []): EditorProject {
  const ids = new Set(clipIds)
  const selected = project.tracks.flatMap((track) => track.clips.filter((clip) => ids.has(clip.id) && !track.locked))
  if (!selected.length) return project
  const minimum = Math.min(...selected.map((clip) => clip.positionSeconds))
  let delta = Math.max(-minimum, deltaSeconds)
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
      if (distance < .18 && (!best || distance < best.distance)) best = { adjustment, distance }
    }
    if (best) delta = Math.max(-minimum, delta + best.adjustment)
  }
  return touch({ ...project, tracks: project.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => ids.has(clip.id) && !track.locked ? { ...clip, positionSeconds: Math.max(0, clip.positionSeconds + delta) } : clip).sort(byPosition) })) })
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
