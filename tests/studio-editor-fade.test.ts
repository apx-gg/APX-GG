import assert from 'node:assert/strict'
import test from 'node:test'
import { clipFadeEnvelope } from '../src/studio/editorFade.ts'
import { addTextClip, createEditorProject, setClipFade, splitClip } from '../src/studio/editorModel.ts'

test('clip fades clamp to the available duration and affect the rendered envelope', () => {
  const project = addTextClip(createEditorProject('Fades'), 0)
  const clip = project.tracks[0].clips[0]
  const withIn = setClipFade(project, clip.id, 'fadeIn', { durationSeconds: 1, curve: 'fast' })
  const edited = setClipFade(withIn, clip.id, 'fadeOut', { durationSeconds: 99, curve: 'slow' })
  const result = edited.tracks[0].clips[0]
  const duration = result.sourceEndSeconds - result.sourceStartSeconds

  assert.equal(result.fadeOut?.durationSeconds, duration - 1)
  assert.equal(clipFadeEnvelope(result, duration, 0), 0)
  assert.equal(clipFadeEnvelope(result, duration, 0.5), 0.75)
  assert.equal(clipFadeEnvelope(result, duration, (duration + 1) / 2), 0.25)
  assert.equal(clipFadeEnvelope(result, duration, duration), 0)
  assert.equal(clip.fadeIn, undefined)

  const [left, right] = splitClip(edited, clip.id, 1).tracks[0].clips
  assert.deepEqual(left.fadeIn, result.fadeIn)
  assert.equal(left.fadeOut?.durationSeconds ?? 0, 0)
  assert.equal(right.fadeIn?.durationSeconds ?? 0, 0)
  assert.deepEqual(right.fadeOut, result.fadeOut)
})
