import type { EditorClip, EditorMedia, EditorProject } from './editorTypes.ts'

function wholeUneditedClip(clip: EditorClip, duration: number) {
  return clip.positionSeconds === 0 && clip.sourceStartSeconds === 0 && clip.sourceEndSeconds === duration
    && !clip.muted && clip.volume === 1 && !clip.fadeIn && !clip.fadeOut && !clip.transitionOut
    && !clip.audioFadeInSeconds && !clip.audioFadeOutSeconds && !clip.textFadeInSeconds && !clip.textFadeOutSeconds
    && (clip.scalePercent ?? 100) === 100 && !clip.offsetXPercent && !clip.offsetYPercent && !clip.rotationDegrees
    && (clip.opacityPercent ?? 100) === 100
}

export function originalExportAsset(project: EditorProject) {
  const tracks = project.tracks.filter((track) => track.clips.length)
  const video = tracks.find((track) => track.kind === 'video')
  const clip = video?.clips[0]
  const asset = project.assets.find((item) => item.id === clip?.assetId)
  if (!clip || video.clips.length !== 1 || !video.visible || video.muted || clip.kind !== 'video' || asset?.kind !== 'video'
    || !asset.durationSeconds || !asset.sizeBytes || !wholeUneditedClip(clip, asset.durationSeconds)
    || asset.width !== project.output.width || asset.height !== project.output.height) return null
  const format = project.output.format ?? 'webm'
  if (asset.mimeType !== `video/${format}`) return null
  if (!clip.audioDetached) return tracks.length === 1 ? asset : null
  const audio = tracks.find((track) => track.kind === 'clip-audio')
  const linked = audio?.clips[0]
  return tracks.length === 2 && audio?.clips.length === 1 && audio.visible && !audio.muted
    && linked?.kind === 'audio' && linked.assetId === asset.id && !!clip.linkId && linked.linkId === clip.linkId
    && wholeUneditedClip(linked, asset.durationSeconds) ? asset : null
}

export async function copyOriginalExport(source: EditorMedia, expectedBytes: number, signal: AbortSignal,
  onChunk: (chunk: Blob) => Promise<void>, onProgress: (fraction: number) => void) {
  signal.throwIfAborted()
  const response = typeof source === 'string' ? await fetch(source, { signal }) : new Response(source)
  if (!response.ok || !response.body) throw new Error('Studio could not read the original recording.')
  const reader = response.body.getReader()
  let copied = 0
  try {
    for (;;) {
      signal.throwIfAborted()
      const { value, done } = await reader.read()
      if (done) break
      copied += value.byteLength
      if (copied > expectedBytes) throw new Error('The original recording size changed.')
      await onChunk(new Blob([value]))
      onProgress(copied / expectedBytes)
    }
    if (copied !== expectedBytes) throw new Error('The original recording copy is incomplete.')
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
