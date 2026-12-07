import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addAssetClip, addTextClip, createEditorProject, updateClip } from '../src/studio/editorModel.ts'
import type { EditorAsset } from '../src/studio/editorTypes.ts'
import { offlineExportPlan, offlineFrameCount } from '../src/studio/offlineExportPlan.ts'

test('offline rendering plans exact source and timeline frames for contiguous cuts', () => {
  const asset: EditorAsset = {
    id: 'game', source: 'local-file', recordingId: null, kind: 'video', name: 'game.mp4',
    mimeType: 'video/mp4', hasAudio: true, durationSeconds: 45, width: 1920, height: 1080,
    sizeBytes: 100_000, modifiedAt: '', highlights: [],
  }
  let project = createEditorProject('Cuts', asset, true)
  project = addAssetClip(project, asset.id, 45, true)
  project.output.format = 'mp4'
  project.tracks = project.tracks.map((track) => ({
    ...track,
    clips: track.clips.map((clip, index) => ({ ...clip,
      positionSeconds: index * 20,
      sourceStartSeconds: index + 1,
      sourceEndSeconds: index + 21,
    })),
  }))
  assert.deepEqual(offlineExportPlan(project, 20_000_000)?.segments, [
    { assetId: 'game', startFrame: 60, frames: 1200 },
    { assetId: 'game', startFrame: 120, frames: 1200 },
  ])
  const video = project.tracks.find((track) => track.kind === 'video')!.clips[1]
  const audio = project.tracks.find((track) => track.kind === 'clip-audio')!.clips[1]
  assert.equal(offlineExportPlan(updateClip(project, video.id, { positionSeconds: 19 }), 20_000_000), null)
  assert.equal(offlineExportPlan(updateClip(project, audio.id, { volume: 0.8 }), 20_000_000)?.audio?.[1].gain, 0.8)
  assert.equal(offlineExportPlan(addTextClip(project, 0), 20_000_000)?.titles?.[0].frames, 240)
  const crossfade = offlineExportPlan(updateClip(updateClip(project, video.id, { positionSeconds: 19 }),
    audio.id, { positionSeconds: 19 }), 20_000_000)!
  assert.equal(crossfade.segments[1].overlapFrames, 60)
  assert.equal(offlineFrameCount(crossfade), 2340)
  assert.equal(crossfade.audio?.[0].fadeOut, 60)
  assert.equal(crossfade.audio?.[1].fadeIn, 60)
  const oldImport = { ...project, assets: [{ ...asset, source: 'imported-file' as const, mimeType: 'video/matroska' }] }
  assert.equal(offlineExportPlan(oldImport, 20_000_000), null)
  const verifiedSource = { ...oldImport, assets: [{ ...oldImport.assets[0], offlineLocalMedia: { id: 'verified', mimeType: 'video/x-matroska' } }],
    tracks: oldImport.tracks.filter((track) => track.kind !== 'clip-audio').map((track) => ({
      ...track, clips: track.clips.map((clip, index) => ({ ...clip, audioDetached: false,
        ...(index === 1 ? { positionSeconds: 19, fadeOut: { curve: 'linear' as const, durationSeconds: 2 } } : {}),
      })),
    })) }
  const verifiedPlan = offlineExportPlan(verifiedSource, 20_000_000)!
  assert.equal(verifiedPlan.segments[1].assetId, 'verified')
  assert.equal(verifiedPlan.segments[1].fadeOut, 120)
  assert.equal(verifiedPlan.segments[1].overlapFrames, 60)
  assert.equal(verifiedPlan.audio?.[1].fadeOut, 0)
  const mkv = { ...asset, name: 'game.mkv', mimeType: 'video/x-matroska', durationSeconds: null }
  const withEmbeddedAudio = { ...project, assets: [mkv], tracks: project.tracks
    .filter((track) => track.kind !== 'clip-audio')
    .map((track) => ({ ...track, clips: track.clips.map((clip) => ({ ...clip, audioDetached: false })) })) }
  assert.deepEqual(offlineExportPlan(withEmbeddedAudio, 20_000_000)?.segments, [
    { assetId: 'game', startFrame: 60, frames: 1200 },
    { assetId: 'game', startFrame: 120, frames: 1200 },
  ])
})
