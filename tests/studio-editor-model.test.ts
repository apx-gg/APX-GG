import assert from 'node:assert/strict'
import test from 'node:test'
import { addAssetClip, addTextClip, audioPeakEnvelope, clipsInTimelineWindow, clipDuration, createEditorProject, duplicateClip, duplicateProject, exportResolutionWarning, fitMediaInFrame, moveClips, normalizeOutputDimension, projectDuration, removeClip, splitClip } from '../src/studio/editorModel.ts'
import type { EditorAsset } from '../src/studio/editorTypes.ts'

const asset: EditorAsset = {
  id: 'recording-1', source: 'studio-recording', recordingId: 'recording-1', name: 'round.webm', kind: 'video', mimeType: 'video/webm',
  sizeBytes: 1024, durationSeconds: 60, width: 1920, height: 1080, modifiedAt: '2026-12-05T00:00:00.000Z', highlights: [34],
}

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
