import assert from 'node:assert/strict'
import test from 'node:test'
import { addAssetClip, addTextClip, assetFromRecording, audioPeakEnvelope, clipsInTimelineWindow, clipDuration, createEditorProject, duplicateClip, duplicateProject, exportResolutionWarning, fitMediaInFrame, moveClips, normalizeOutputDimension, projectDuration, rearrangeClips, removeClip, removeClips, splitClip, toggleClipLink, trimClips } from '../src/studio/editorModel.ts'
import type { EditorAsset } from '../src/studio/editorTypes.ts'
import { appendHighlightRanges, relinkEditorAsset } from '../src/studio/editorModel.ts'
import { activeClipAt, canReuseVideoAudio, crossfadeProgress, timelineCrossfade } from '../src/studio/editorRender.ts'

const asset: EditorAsset = {
  id: 'recording-1', source: 'studio-recording', recordingId: 'recording-1', name: 'round.webm', kind: 'video', mimeType: 'video/webm',
  sizeBytes: 1024, durationSeconds: 60, width: 1920, height: 1080, modifiedAt: '2026-12-05T00:00:00.000Z', highlights: [34],
}

test('relinking retains stable clip references and highlights, and rejects files with different media metadata', () => {
  const project = createEditorProject('Relink', asset, true)
  const replacement = { localId: 'new-source', mimeType: asset.mimeType, sizeBytes: asset.sizeBytes,
    durationSeconds: asset.durationSeconds, width: asset.width, height: asset.height }
  const relinked = relinkEditorAsset(project, asset.id, replacement)
  assert.equal(relinked.assets[0].offlineLocalMedia?.id, replacement.localId)
  assert.deepEqual(relinked.assets[0].highlights, asset.highlights)
  assert.equal(relinked.tracks, project.tracks)
  assert.equal(project.assets[0].source, 'studio-recording')
  assert.throws(() => relinkEditorAsset(project, asset.id, { ...replacement, durationSeconds: 35 }), /duration differs/)
  assert.throws(() => relinkEditorAsset(project, asset.id, { ...replacement, sizeBytes: 2 }), /media type, size, or dimensions differ/)
})

test('highlight montages merge overlap from the same recording and trim linked audio with video', () => {
  const source = { ...asset, highlightEdits: { '8': { before: 4, after: 4 }, '10': { before: 4, after: 4 }, '40': { before: 2, after: 3 } } }
  const original = { ...createEditorProject('Montage'), assets: [source] }
  const result = appendHighlightRanges(original, [40, 10, 8].map((time) => ({ assetId: asset.id, time })))
  assert.equal(result.clipIds.length, 2)
  const [video, audio] = ['video', 'clip-audio'].map((kind) => result.project.tracks.find((track) => track.kind === kind)!.clips)
  assert.deepEqual(video.map((clip) => [clip.positionSeconds, clip.sourceStartSeconds, clip.sourceEndSeconds]), [[0, 4, 14], [10, 38, 43]])
  assert.deepEqual(audio.map((clip) => clip.linkId), video.map((clip) => clip.linkId))
  assert.deepEqual(audio.map((clip) => clip.sourceEndSeconds), [14, 43])
  assert.equal(original.tracks.flatMap(({ clips }) => clips).length, 0)
})

test('inserted video can carry linked source audio through edits without copying media', () => {
  const project = createEditorProject('Linked source audio', asset, true)
  const visual = project.tracks.find((track) => track.kind === 'video')!.clips[0]
  const track = project.tracks.find((item) => item.kind === 'clip-audio')!
  const audible = track.clips[0]
  assert.equal(visual.assetId, audible.assetId)
  assert.equal(visual.linkId, audible.linkId)
  assert.equal(canReuseVideoAudio(visual, audible), true)
  const split = splitClip(project, visual.id, 18)
  const editedAudio = split.tracks.find((item) => item.id === track.id)!.clips
  assert.equal(editedAudio[0].sourceEndSeconds, 18)
  assert.equal(editedAudio[1].positionSeconds, 18)
  const duplicated = duplicateClip(project, visual.id)
  assert.equal(duplicated.tracks.find((item) => item.id === track.id)!.clips.length, 2)
  assert.equal(duplicated.assets.length, 1)
  const silent = createEditorProject('Silent source', { ...asset, hasAudio: false }, true)
  assert.equal(silent.tracks.some((item) => item.kind === 'clip-audio'), false)
})

test('partial overlaps crossfade, while adjacent clips stay cuts', () => {
  const project = createEditorProject('Overlap', asset)
  const overlapping = addAssetClip(project, asset.id, 59)
  const track = overlapping.tracks.find((item) => item.kind === 'video')!
  const fade = timelineCrossfade(overlapping, track, activeClipAt(overlapping, track, 59.5), 59.5)!
  assert.equal(fade.outgoing.id, track.clips[0].id)
  assert.equal(crossfadeProgress(fade, 59.5), .5)
  assert.equal(timelineCrossfade(overlapping, track, activeClipAt(overlapping, track, 60), 60), null)
  const adjacent = addAssetClip(project, asset.id, 60)
  const adjacentTrack = adjacent.tracks.find((item) => item.kind === 'video')!
  assert.equal(timelineCrossfade(adjacent, adjacentTrack, activeClipAt(adjacent, adjacentTrack, 60), 60), null)
})

test('large library imports open in projects as local file references', () => {
  const media = assetFromRecording({
    id: 'local-clip', name: 'Gameplay', extension: 'MP4', sizeBytes: 30 * 1024 ** 3,
    modifiedAt: asset.modifiedAt, status: 'ready', durationSeconds: 7260, highlights: [],
    localFile: { mimeType: 'video/mp4', width: 2560, height: 1440 },
  })
  assert.equal(media.source, 'local-file')
  assert.equal(media.recordingId, null)
  assert.equal(media.sizeBytes, 30 * 1024 ** 3)
  assert.equal(media.width, 2560)
  assert.equal(projectDuration(createEditorProject('Large clip', media)), 7260)
})

test('project timeline edits preserve source references and split clips non-destructively', () => {
  const original = createEditorProject('Round review', asset)
  const clip = original.tracks.find((track) => track.kind === 'video')!.clips[0]
  const split = splitClip(original, clip.id, 18)
  const parts = split.tracks.find((track) => track.kind === 'video')!.clips

  assert.equal(parts.length, 2)
  assert.equal(parts[0].sourceEndSeconds, 18)
  assert.equal(parts[1].sourceStartSeconds, 18)
  assert.equal(parts[1].positionSeconds, 18)
  assert.equal(clipDuration(split, parts[1]), 42)
  assert.equal(original.tracks.find((track) => track.kind === 'video')!.clips.length, 1)
  assert.equal(split.assets[0].recordingId, 'recording-1')
})

test('linked audio and video split on the same project frame, including a one-frame clip', () => {
  const source = createEditorProject('Linked tracks', asset)
  const audio = { ...asset, id: 'audio', kind: 'audio' as const, width: null, height: null }
  const project = addAssetClip({ ...source, assets: [...source.assets, audio] }, audio.id, 0)
  const videoId = project.tracks[1].clips[0].id
  const audioId = project.tracks[2].clips[0].id
  const linked = toggleClipLink(project, [videoId, audioId])
  const split = splitClip(linked, videoId, .02)
  const [, video, sound] = split.tracks
  assert.equal(video.clips[0].sourceEndSeconds, 1 / 60)
  assert.equal(sound.clips[0].sourceEndSeconds, 1 / 60)
  assert.equal(video.clips[1].linkId, sound.clips[1].linkId)
  assert.notEqual(video.clips[0].linkId, video.clips[1].linkId)
  const removed = removeClips(split, [videoId, audioId], true)
  assert.equal(removed.tracks[1].clips[0].positionSeconds, 0)
  assert.equal(removed.tracks[2].clips[0].positionSeconds, 0)
  assert.equal(removed.assets, project.assets)
})

test('trimming clamps at source bounds and the timeline origin without changing the original', () => {
  const source = createEditorProject('Trim', asset)
  const clipId = source.tracks[1].clips[0].id
  const shortened = trimClips(source, clipId, 'start', 1.012)
  assert.equal(shortened.tracks[1].clips[0].sourceStartSeconds, 61 / 60)
  assert.equal(shortened.tracks[1].clips[0].positionSeconds, 61 / 60)
  const trimmed = trimClips(shortened, clipId, 'end', -10)
  assert.equal(trimmed.tracks[1].clips[0].sourceEndSeconds, 50)
  const restored = trimClips(trimmed, clipId, 'end', 20)
  assert.equal(restored.tracks[1].clips[0].sourceEndSeconds, 60)
  assert.equal(trimClips(restored, clipId, 'start', -10).tracks[1].clips[0].positionSeconds, 0)
  assert.equal(source.tracks[1].clips[0].sourceStartSeconds, 0)
})

test('dropping onto another video rearranges their order without burying either clip', () => {
  const first = createEditorProject('Order', asset)
  const project = addAssetClip(first, asset.id, 60)
  const [a, b] = project.tracks[1].clips
  const rearranged = rearrangeClips(project, [a.id], 62, [], 0)
  assert.deepEqual(rearranged.tracks[1].clips.map((clip) => [clip.id, clip.positionSeconds]), [[b.id, 0], [a.id, 60]])
})

test('moving and ripple deleting clips adjust timeline positions across tracks', () => {
  let project = createEditorProject('Timeline', asset)
  const videoTrack = project.tracks.find((track) => track.kind === 'video')!
  const first = videoTrack.clips[0]
  project = addAssetClip(project, asset.id, 70)
  const second = project.tracks.find((track) => track.kind === 'video')!.clips[1]
  project = addTextClip(project, 80, 'Round title')
  const title = project.tracks.find((track) => track.kind === 'text')!.clips[0]

  const moved = moveClips(project, [second.id], 5, false)
  assert.equal(moved.tracks.find((track) => track.kind === 'video')!.clips.find((clip) => clip.id === second.id)!.positionSeconds, 75)

  const ripple = removeClip(moved, first.id, true)
  assert.equal(ripple.tracks.find((track) => track.kind === 'video')!.clips.find((clip) => clip.id === second.id)!.positionSeconds, 15)
  assert.equal(ripple.tracks.find((track) => track.kind === 'text')!.clips.find((clip) => clip.id === title.id)!.positionSeconds, 20)
})

test('moving clips snaps their edges to the playhead and supplied timeline markers', () => {
  let project = createEditorProject('Snap', asset)
  project = addAssetClip(project, asset.id, 70)
  const videoTrack = project.tracks.find((track) => track.kind === 'video')!
  const second = videoTrack.clips[1]
  const moved = moveClips(project, [second.id], -3.9, true, [66])
  assert.equal(moved.tracks.find((track) => track.kind === 'video')!.clips.find((clip) => clip.id === second.id)!.positionSeconds, 66)
})

test('ripple deletion splits overlapping clips so the removed section is not played', () => {
  const project = createEditorProject('Ripple', asset)
  const videoTrack = project.tracks.find((track) => track.kind === 'video')!
  const remove = videoTrack.clips[0]
  const titleProject = addTextClip(project, 0, 'Full length title')
  const titleTrack = titleProject.tracks.find((track) => track.kind === 'text')!
  const title = { ...titleTrack.clips[0], sourceEndSeconds: 30 }
  const withTitle = { ...titleProject, tracks: titleProject.tracks.map((track) => track.id === titleTrack.id ? { ...track, clips: [title] } : track) }
  const firstVideo = { ...remove, sourceEndSeconds: 10 }
  const middleVideo = { ...remove, id: 'middle', positionSeconds: 10, sourceStartSeconds: 10, sourceEndSeconds: 20 }
  const lastVideo = { ...remove, id: 'last', positionSeconds: 20, sourceStartSeconds: 20, sourceEndSeconds: 30 }
  const timeline = { ...withTitle, tracks: withTitle.tracks.map((track) => track.kind === 'video' ? { ...track, clips: [firstVideo, middleVideo, lastVideo] } : track) }

  const ripple = removeClip(timeline, middleVideo.id, true)
  const parts = ripple.tracks.find((track) => track.kind === 'text')!.clips
  assert.equal(parts.length, 2)
  assert.deepEqual(parts.map((clip) => [clip.positionSeconds, clip.sourceStartSeconds, clip.sourceEndSeconds]), [[0, 0, 10], [10, 20, 30]])
})

test('duplicate projects get distinct timeline ids while sharing source assets', () => {
  const project = createEditorProject('Source', asset)
  const copy = duplicateProject(project)
  assert.notEqual(copy.id, project.id)
  assert.notEqual(copy.tracks[1].id, project.tracks[1].id)
  assert.notEqual(copy.tracks[1].clips[0].id, project.tracks[1].clips[0].id)
  assert.equal(copy.assets[0].id, project.assets[0].id)
})

test('duplicate clips create a new timeline reference without copying source media', () => {
  const project = createEditorProject('Cut', asset)
  const original = project.tracks.find((track) => track.kind === 'video')!.clips[0]
  const copy = duplicateClip(project, original.id)
  const clips = copy.tracks.find((track) => track.kind === 'video')!.clips

  assert.equal(clips.length, 2)
  assert.notEqual(clips[1].id, original.id)
  assert.equal(clips[1].assetId, original.assetId)
  assert.equal(clips[1].positionSeconds, clipDuration(project, original))
  assert.equal(copy.assets.length, project.assets.length)
})

test('project duration follows the furthest clip end', () => {
  let project = createEditorProject('Duration', asset)
  project = addTextClip(project, 62, 'End card')
  assert.equal(projectDuration(project), 66)
})

test('media framing defaults to contain and centers source without cropping', () => {
  const layout = fitMediaInFrame(1080, 1920, 1920, 1080, {})
  assert.deepEqual(layout, { centerX: 540, centerY: 960, width: 1080, height: 607.5, rotationRadians: 0, opacity: 1 })
})

test('cover framing fills the output and applies scale, position, rotation, and opacity', () => {
  const layout = fitMediaInFrame(1080, 1920, 1920, 1080, { fitMode: 'cover', scalePercent: 150, offsetXPercent: 10, offsetYPercent: -5, rotationDegrees: 90, opacityPercent: 50 })
  assert.deepEqual(layout, { centerX: 648, centerY: 864, width: 5120, height: 2880, rotationRadians: Math.PI / 2, opacity: .5 })
})

test('invalid source dimensions cannot produce a render layout', () => {
  assert.equal(fitMediaInFrame(1080, 1920, 0, 1080, {}), null)
})

test('custom output dimensions are clamped and normalized to even pixels', () => {
  assert.equal(normalizeOutputDimension(1017), 1018)
  assert.equal(normalizeOutputDimension(100), 320)
  assert.equal(normalizeOutputDimension(9000), 7680)
  assert.equal(normalizeOutputDimension(Number.NaN), 1920)
})

test('timeline window selection includes overlapping clips and skips offscreen clips', () => {
  let project = createEditorProject('Virtual window', asset)
  project = addAssetClip(project, asset.id, 100)
  project = addAssetClip(project, asset.id, 200)
  const track = project.tracks.find((item) => item.kind === 'video')!
  assert.deepEqual(clipsInTimelineWindow(project, track.id, 50, 70).map((clip) => clip.positionSeconds), [0])
  assert.deepEqual(clipsInTimelineWindow(project, track.id, 150, 230).map((clip) => clip.positionSeconds), [100, 200])
  assert.deepEqual(clipsInTimelineWindow(project, 'missing-track', 0, 10), [])
})

test('audio waveform envelope captures per-bucket peaks across channels', () => {
  const peaks = audioPeakEnvelope([new Float32Array([0.1, -0.8, 0.2, 0.1]), new Float32Array([0.3, 0.2, -0.6, 0.1])], 2)
  assert.deepEqual(peaks, [0.8, 0.6])
  assert.deepEqual(audioPeakEnvelope([new Float32Array([0, 0])], 4), [0, 0, 0, 0])
  assert.deepEqual(audioPeakEnvelope([], 24), [])
})

test('browser export blocks invalid or oversized canvas dimensions before allocation', () => {
  assert.equal(exportResolutionWarning(3840, 2160), null)
  assert.equal(exportResolutionWarning(2160, 3840), null)
  assert.match(exportResolutionWarning(7680, 4320) ?? '', /4K/)
  assert.match(exportResolutionWarning(0, 1080) ?? '', /valid output dimensions/)
})
