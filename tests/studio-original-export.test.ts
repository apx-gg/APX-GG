import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addTextClip, createEditorProject, updateClip } from '../src/studio/editorModel.ts'
import type { EditorAsset } from '../src/studio/editorTypes.ts'
import { copyOriginalExport, originalExportAsset } from '../src/studio/originalExport.ts'

const asset: EditorAsset = {
  id: 'gameplay', name: 'gameplay.mp4', source: 'local-file', recordingId: null, kind: 'video', mimeType: 'video/mp4',
  width: 1920, height: 1080, sizeBytes: 4000, durationSeconds: 15, modifiedAt: '', highlights: [],
}

test('Original quality requires one whole unmodified video with its source audio', () => {
  const project = createEditorProject('Gameplay', asset, true)
  project.output.format = 'mp4'
  const video = project.tracks.find((track) => track.kind === 'video')!.clips[0]
  const audio = project.tracks.find((track) => track.kind === 'clip-audio')!.clips[0]
  assert.equal(originalExportAsset(project), asset)
  assert.equal(originalExportAsset(updateClip(project, video.id, { sourceStartSeconds: 1 })), null)
  assert.equal(originalExportAsset(updateClip(project, video.id, { positionSeconds: 2 })), null)
  assert.equal(originalExportAsset(updateClip(project, video.id, { opacityPercent: 98 })), null)
  assert.equal(originalExportAsset(updateClip(project, audio.id, { volume: 0.8 })), null)
  assert.equal(originalExportAsset(updateClip(project, audio.id, { muted: true })), null)
  assert.equal(originalExportAsset(addTextClip(project, 0)), null)
  assert.equal(originalExportAsset({ ...project, output: { ...project.output, width: 1280 } }), null)
  assert.equal(originalExportAsset({ ...project, output: { ...project.output, format: 'webm' } }), null)
})

test('Original quality streams exact bytes and rejects a size mismatch', async () => {
  const source = new Blob(['abcde'])
  const chunks: Blob[] = []
  const signal = new AbortController().signal
  const write = async (chunk: Blob) => { chunks.push(chunk) }
  await copyOriginalExport(source, source.size, signal, write, () => undefined)
  assert.equal(await new Blob(chunks).text(), 'abcde')
  await assert.rejects(copyOriginalExport(source, 6, signal, write, () => undefined), /incomplete/)
})
