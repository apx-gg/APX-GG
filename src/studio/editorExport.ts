import { clipDuration, projectDuration } from './editorModel.ts'
import { activeClipAt, canReuseVideoAudio, clipGainAt, crossfadeProgress, drawTimelineFrame, outgoingVideoAudio, sourceTimeAt, timelineCrossfade } from './editorRender.ts'
import type { EditorAsset, EditorClip, EditorMedia, EditorProject } from './editorTypes.ts'
import { editorMediaUrl, releaseEditorMediaUrl } from './editorStore.ts'
import { withRecordedWebmDuration } from './webmDuration.ts'

type ExportOptions = {
  project: EditorProject
  getBlob: (asset: EditorAsset) => Promise<EditorMedia>
  recorder: MediaRecorderOptions
  signal: AbortSignal
  onChunk: (chunk: Blob) => Promise<void>
  onProgress: (seconds: number) => void
}

function waitForMedia(media: HTMLMediaElement, type: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const listeners = new AbortController()
    const timeout = window.setTimeout(() => finish(new Error('Timed out decoding timeline media.')), 15_000)
    function finish(error?: unknown) {
      window.clearTimeout(timeout)
      listeners.abort()
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    const abort = () => finish(signal.reason)
    if (signal.aborted) { abort(); return }
    signal.addEventListener('abort', abort, { once: true })
    media.addEventListener(type, () => finish(), { once: true, signal: listeners.signal })
    media.addEventListener('error', () => finish(new Error('Timeline media could not be decoded.')), { once: true, signal: listeners.signal })
  })
}

export async function renderEditorExport({ project, getBlob, recorder: options, signal, onChunk, onProgress }: ExportOptions): Promise<string> {
  const videoTrack = project.tracks.find((track) => track.kind === 'video')
  const musicTrack = project.tracks.find((track) => track.kind === 'music')
  const clipAudioTrack = project.tracks.find((track) => track.kind === 'clip-audio')
  const duration = projectDuration(project)
  const cuts = [...new Set([0, duration, ...[videoTrack, musicTrack, clipAudioTrack].flatMap((track) => track?.clips.flatMap((clip) =>
    [clip.positionSeconds, clip.positionSeconds + clipDuration(project, clip)]) ?? [])])].sort((a, b) => a - b)
  const canvas = document.createElement('canvas')
  canvas.width = project.output.width
  canvas.height = project.output.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Studio could not create the export canvas.')
  const video = document.createElement('video')
  const outgoingVideo = document.createElement('video')
  const audio = document.createElement('audio')
  const clipAudio = document.createElement('audio')
  const image = new Image()
  video.playsInline = true
  for (const media of [video, outgoingVideo, audio, clipAudio, image]) media.crossOrigin = 'anonymous'
  const urls = new Map<HTMLMediaElement | HTMLImageElement, { id: string; url: string }>()
  const audioContext = new AudioContext()
  const destination = audioContext.createMediaStreamDestination()
  for (const media of [video, outgoingVideo, audio, clipAudio]) audioContext.createMediaElementSource(media).connect(destination)
  const stream = canvas.captureStream(0)
  const videoOutput = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  const recorder = new MediaRecorder(new MediaStream([...stream.getVideoTracks(), ...destination.stream.getAudioTracks()]), options)
  let writeChain = Promise.resolve()
  let isFirstChunk = true
  let failure: unknown
  const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve() })
  recorder.ondataavailable = ({ data }) => {
    if (!data.size) return
    const first = isFirstChunk
    isFirstChunk = false
    writeChain = writeChain.then(async () => {
      await onChunk(first && recorder.mimeType.startsWith('video/webm') ? await withRecordedWebmDuration(data, duration, true) : data)
    }).catch((error) => { failure ??= error })
  }
  recorder.onerror = (event) => {
    const details = (event as Event & { error?: DOMException }).error?.message
    failure ??= new Error(details ? `The Studio encoder stopped: ${details}` : 'The Studio encoder stopped unexpectedly.')
  }

  async function prepare(media: HTMLMediaElement | HTMLImageElement, clip: EditorClip | null, at: number) {
    if (!clip?.assetId) return
    const asset = project.assets.find((item) => item.id === clip.assetId)
    if (!asset) throw new Error('A clip refers to missing media.')
    const previous = urls.get(media)
    if (previous?.id !== asset.id) {
      const blob = await getBlob(asset)
      signal.throwIfAborted()
      if (previous) releaseEditorMediaUrl(previous.url)
      const url = editorMediaUrl(blob)
      urls.set(media, { id: asset.id, url })
      if (media instanceof HTMLMediaElement) {
        const ready = waitForMedia(media, 'loadeddata', signal)
        media.src = url
        await ready
      } else {
        media.src = url
        await media.decode()
      }
    }
    if (media instanceof HTMLMediaElement) {
      const target = sourceTimeAt(clip, at)
      if (Math.abs(media.currentTime - target) > .0005) {
        const seeked = waitForMedia(media, 'seeked', signal)
        media.currentTime = target
        await seeked
      }
    }
  }

  try {
    await audioContext.resume()
    for (let index = 0; index + 1 < cuts.length; index++) {
      signal.throwIfAborted()
      const start = cuts[index]
      const end = cuts[index + 1]
      if (end - start < .00001) continue
      const visual = activeClipAt(project, videoTrack, start)
      const fade = timelineCrossfade(project, videoTrack, visual, start)
      const music = activeClipAt(project, musicTrack, start, true)
      const embedded = activeClipAt(project, clipAudioTrack, start, true)
      const reuseVideoAudio = canReuseVideoAudio(visual, embedded)
      const independentAudio = reuseVideoAudio ? null : embedded
      const videoAudio = reuseVideoAudio ? embedded : visual?.kind === 'video' && !visual.audioDetached && !videoTrack?.muted ? visual : null
      const foreground = visual?.kind === 'image' ? image : video
      await Promise.all([prepare(foreground, visual, start), prepare(outgoingVideo, fade?.outgoing ?? null, start),
        prepare(audio, music, start), prepare(clipAudio, independentAudio, start)])
      const paint = (at: number) => {
        const progress = fade ? crossfadeProgress(fade, at) : 1
        video.volume = videoAudio ? progress * clipGainAt(videoAudio, project, at) : 0
        const outgoing = fade?.outgoing
        const fadeAudio = outgoing?.audioDetached ? outgoingVideoAudio(clipAudioTrack, outgoing, at) : videoTrack?.muted ? null : outgoing
        outgoingVideo.volume = fadeAudio ? (1 - progress) * clipGainAt(fadeAudio, project, at) : 0
        audio.volume = music ? clipGainAt(music, project, at) : 0
        clipAudio.volume = independentAudio ? clipGainAt(independentAudio, project, at) : 0
        drawTimelineFrame(context, project, at, visual, visual ? foreground : null, project.output,
          outgoing ? { clip: outgoing, media: outgoingVideo, progress } : undefined)
        videoOutput.requestFrame()
      }
      paint(start)
      if (recorder.state === 'inactive') recorder.start(1000)
      else recorder.resume()
      const play = []
      if (visual?.kind === 'video') play.push(video.play())
      if (fade) play.push(outgoingVideo.play())
      if (music) play.push(audio.play())
      if (independentAudio) play.push(clipAudio.play())
      await Promise.all(play)
      const started = performance.now()
      let current = start
      while (current < end) {
        signal.throwIfAborted()
        if (failure) throw failure
        await new Promise<void>((resolve) => setTimeout(resolve, 1000 / project.output.frameRate))
        current = Math.min(end, start + (performance.now() - started) / 1000)
        if (current < end) paint(current)
        onProgress(current)
      }
      video.pause()
      outgoingVideo.pause()
      audio.pause()
      clipAudio.pause()
      if (index + 2 < cuts.length) recorder.pause()
    }
    if (recorder.state === 'inactive') throw new Error('There are no frames to export.')
    recorder.stop()
    await stopped
    await writeChain
    if (failure) throw failure
    return recorder.mimeType
  } finally {
    video.pause()
    outgoingVideo.pause()
    audio.pause()
    clipAudio.pause()
    if (recorder.state !== 'inactive') {
      recorder.stop()
      await stopped
    }
    await writeChain
    for (const { url } of urls.values()) releaseEditorMediaUrl(url)
    for (const track of recorder.stream.getTracks()) track.stop()
    await audioContext.close().catch(() => undefined)
  }
}
