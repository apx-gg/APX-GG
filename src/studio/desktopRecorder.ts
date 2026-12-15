import type { StudioCapturePreference, StudioRecordingFile, StudioSettings, StudioSnapshot } from './types.ts'
import { recommendStudioOutput } from './recordingProfile.ts'
import { createManualHighlightEvent, gameEventEngine } from './gameEvents.ts'
import type { GameId } from '../types/index.ts'
import { StudioCaptureMixer } from './studioCaptureMixer.ts'
import { StudioCaptureComposition } from './studioCaptureComposition.ts'
import { baseVideoLayer, needsComposition, type CaptureLayer } from './studioScenes.ts'
import { releaseUnusedResources, sceneResourceIds, sharePendingInitialization } from './studioSceneResources.ts'
import { withRecordedWebmDuration } from './webmDuration.ts'
import type { ApxDesktopBridge } from '../../electron/preload.js'
import type { OverlayEvent } from '../overlay/events.ts'
import { measureEditorMedia } from './editorStore.ts'

function studioOverlayEvent(event: OverlayEvent) {
  if (typeof window !== 'undefined') (window as Window & { apxDesktop?: ApxDesktopBridge }).apxDesktop?.overlay.studioEvent(event)
}

function publishHighlightAvailability() {
  (window as Window & { apxDesktop?: ApxDesktopBridge }).apxDesktop?.overlay
    .setCompatibilityHighlightAvailable(desktopRecorder.getRecordingState() === 'recording')
}

async function announceSavedMedia(id: string, replay = false) {
  try {
    const video = await measureEditorMedia(await desktopRecorder.getRecordingBlob(id), 'video')
    if (!video.width || !video.height) throw new Error('Studio could not identify the saved video.')
    await updateStoredRecording(id, (recording) => ({ ...recording, verifiedPlayable: true }))
    notifyStudioChanged()
    studioOverlayEvent({ key: `saved:${id}`, category: replay ? 'replay' : 'recording', severity: 'info',
      title: replay ? 'Replay saved' : 'Recording saved', detail: 'Find it later in Studio.' })
  } catch {
    studioOverlayEvent({ key: `verify:${id}`, category: 'safety', severity: 'important', title: 'Studio could not verify the saved video',
      detail: 'Check playback in Studio Library.' })
  }
}

const databaseName = 'apx-studio-local-v1'
const databaseVersion = 1
const recordingsStore = 'recordings'
const chunksStore = 'chunks'
const videoTypes = {
  h264: 'video/mp4;codecs=avc1,mp4a.40.2',
  vp8: 'video/webm;codecs=vp8,opus',
  vp9: 'video/webm;codecs=vp9,opus',
}

export function supportsRecordingCodec(codec: keyof typeof videoTypes) {
  return typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(videoTypes[codec])
}

type StoredRecording = StudioRecordingFile & {
  mimeType: string
  chunkCount: number
  startedAt: number
  mode: StudioCapturePreference
}
type StoredChunk = {
  key: string
  recordingId: string
  sequence: number
  createdAt: number
  blob: Blob
}

type ActiveCapture = {
  id: string
  gameId: GameId
  playerId: string
  mode: StudioCapturePreference
  replayDurationSeconds: number
  startedAt: number
  mediaStartedAt: number
  pausedAt: number | null
  pausedDurationMs: number
  recorder: MediaRecorder
  sourceStream: MediaStream
  previewConstraints: MediaTrackConstraints
  recordingStream: MediaStream
  mimeType: string
  sequence: number
  bytesWritten: number
  chunkCount: number
  writeQueue: Promise<void>
  stopPromise: Promise<void>
  resolveStopped: () => void
  failure: string | null
  interrupted?: boolean
  saveCopy?: (recording: StudioRecordingFile, chunks: readonly Blob[]) => Promise<void>
  copyFailure?: string
}

let databasePromise: Promise<IDBDatabase> | null = null
let activeCapture: ActiveCapture | null = null
let selectedStream: MediaStream | null = null
const mixer = new StudioCaptureMixer()
let sceneLayers: readonly CaptureLayer[] = [baseVideoLayer]
let selectedComposition: StudioCaptureComposition | null = null
const sceneCameras = new Map<string, HTMLVideoElement>()
const getSceneCamera = (id: string) => sceneCameras.get(id)
const pendingSceneCameras = new Map<string, Promise<MediaTrackSettings>>()
const sceneCaptures = new Map<string, HTMLVideoElement>()
const getSceneCapture = (id: string) => sceneCaptures.get(id)
let previewVisible = false
let audioGainValue = 1
let microphoneGain = 1
let microphoneDevice = ''
let microphoneWarning: string | null = null
const audioGainKey = 'apx-studio-audio-gain-v1'
const microphoneGainKey = 'apx-studio-microphone-gain-v1'
const microphoneDeviceKey = 'apx-studio-microphone-device-v1'
const microphoneMixKey = 'apx-studio-microphone-mix-v1:'

function readMicrophoneMix(deviceId: string) {
  try {
    const settings = JSON.parse(localStorage.getItem(microphoneMixKey + deviceId) ?? 'null')
    if (settings && typeof settings.volume === 'number' && Number.isFinite(settings.volume)) {
      return { volume: Math.max(0, Math.min(2, settings.volume)), muted: settings.muted === true }
    }
  } catch { /* Use normal gain when preferences cannot be read. */ }
  return { volume: 1, muted: false }
}

function currentSource() {
  return activeCapture?.sourceStream ?? selectedStream
}

function sourceDetails(stream: MediaStream | null) {
  const track = stream?.getVideoTracks()[0]
  const settings = track?.getSettings()
  return {
    label: track?.label || null,
    width: typeof settings?.width === 'number' ? settings.width : null,
    height: typeof settings?.height === 'number' ? settings.height : null,
  }
}

async function stopSelectedSource() {
  const stream = selectedStream
  selectedStream = null
  stream?.getTracks().forEach((track) => track.stop())
  selectedComposition?.close()
  selectedComposition = null
  for (const [id, camera] of sceneCameras) {
    const media = camera.srcObject as MediaStream | null
    media?.getTracks().forEach((track) => track.stop())
    camera.srcObject = null
    sceneCameras.delete(id)
  }
  for (const [id, capture] of sceneCaptures) {
    ;(capture.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop())
    capture.srcObject = null
    sceneCaptures.delete(id)
  }
  mixer.clearSystem()
  notifyStudioChanged()
}

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Browser storage request failed.'))
  })
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Browser storage transaction failed.'))
  })
}

function openDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('Local storage is unavailable for Studio recordings.'))
  if (databasePromise) return databasePromise
  databasePromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(recordingsStore)) database.createObjectStore(recordingsStore, { keyPath: 'id' })
      if (!database.objectStoreNames.contains(chunksStore)) {
        const chunks = database.createObjectStore(chunksStore, { keyPath: 'key' })
        chunks.createIndex('recordingId', 'recordingId', { unique: false })
      }
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close()
        databasePromise = null
      }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('Studio could not open local storage.'))
    request.onblocked = () => reject(new Error('Close another APX tab to finish updating Studio storage.'))
  }).catch((error) => {
    databasePromise = null
    throw error
  })
  return databasePromise!
}

function notifyStudioChanged() {
  window.dispatchEvent(new Event('apx-studio-changed'))
}

function recordingName(prefix: string) {
  const timestamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-')
  return `APX ${prefix} ${timestamp}`
}

function extensionFor(mimeType: string) {
  return mimeType.toLowerCase().includes('mp4') ? 'MP4' : 'WEBM'
}

async function updateStoredRecording(id: string, mutate: (recording: StoredRecording) => StoredRecording, strict = false) {
  const database = await openDatabase()
  const transaction = database.transaction(recordingsStore, 'readwrite', strict ? { durability: 'strict' } : undefined)
  const complete = transactionComplete(transaction)
  const store = transaction.objectStore(recordingsStore)
  const current = await requestValue(store.get(id)) as StoredRecording | undefined
  if (!current) throw new Error('This Studio recording is no longer available.')
  const updated = mutate(current)
  store.put(updated)
  await complete
  return updated
}

async function readChunks(id: string): Promise<StoredChunk[]> {
  const database = await openDatabase()
  const transaction = database.transaction(chunksStore, 'readonly')
  const complete = transactionComplete(transaction)
  const request = transaction.objectStore(chunksStore).index('recordingId').getAll(IDBKeyRange.only(id))
  const chunks = await requestValue(request) as StoredChunk[]
  await complete
  return chunks.sort((a, b) => a.sequence - b.sequence)
}

async function deleteRecordingData(id: string) {
  const database = await openDatabase()
  const transaction = database.transaction([recordingsStore, chunksStore], 'readwrite')
  const complete = transactionComplete(transaction)
  transaction.objectStore(recordingsStore).delete(id)
  const index = transaction.objectStore(chunksStore).index('recordingId')
  await new Promise<void>((resolve, reject) => {
    const request = index.openKeyCursor(IDBKeyRange.only(id))
    request.onerror = () => reject(request.error ?? new Error('Studio could not remove recording data.'))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) { resolve(); return }
      transaction.objectStore(chunksStore).delete(cursor.primaryKey)
      cursor.continue()
    }
  })
  await complete
}

async function saveChunk(capture: ActiveCapture, blob: Blob) {
  const database = await openDatabase()
  const sequence = capture.sequence++
  const createdAt = Date.now()
  const key = `${capture.id}:${String(sequence).padStart(9, '0')}`
  const transaction = database.transaction([recordingsStore, chunksStore], 'readwrite')
  const complete = transactionComplete(transaction)
  const chunk: StoredChunk = { key, recordingId: capture.id, sequence, createdAt, blob }
  transaction.objectStore(chunksStore).add(chunk)
  const records = transaction.objectStore(recordingsStore)
  const existing = await requestValue(records.get(capture.id)) as StoredRecording | undefined
  if (!existing) throw new Error('Studio lost the active recording metadata.')
  let sizeBytes = existing.sizeBytes + blob.size
  let chunkCount = existing.chunkCount + 1
  records.put({ ...existing, sizeBytes, chunkCount, modifiedAt: new Date(createdAt).toISOString() })

  if (capture.mode === 'moments') {
    const cutoff = createdAt - capture.replayDurationSeconds * 1000
    const index = transaction.objectStore(chunksStore).index('recordingId')
    await new Promise<void>((resolve, reject) => {
      const request = index.openCursor(IDBKeyRange.only(capture.id))
      request.onerror = () => reject(request.error ?? new Error('Studio could not rotate the replay buffer.'))
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) { resolve(); return }
        const oldChunk = cursor.value as StoredChunk
        if (oldChunk.createdAt < cutoff) {
          sizeBytes -= oldChunk.blob.size
          chunkCount -= 1
          cursor.delete()
        }
        cursor.continue()
      }
    })
    records.put({ ...existing, sizeBytes, chunkCount, modifiedAt: new Date(createdAt).toISOString() })
  }

  await complete
  capture.bytesWritten = sizeBytes
  capture.chunkCount = chunkCount
}

async function finishCapture(capture: ActiveCapture, endedAt: number, interrupted = false) {
  await capture.writeQueue
  if (selectedStream === capture.sourceStream && !interrupted && capture.sourceStream.active &&
      capture.sourceStream.getVideoTracks()[0]?.readyState === 'live') {
    await capture.sourceStream.getVideoTracks()[0].applyConstraints(capture.previewConstraints).catch(() => undefined)
    if (selectedComposition) {
      selectedComposition.configure(capture.sourceStream.getVideoTracks()[0].getSettings(), 30)
      selectedComposition.setActive(previewVisible)
    }
  } else if (selectedStream === capture.sourceStream) {
    await stopSelectedSource()
    await mixer.close()
  }
  if (capture.mode === 'moments') {
    if (!capture.failure) await deleteRecordingData(capture.id)
    else await updateStoredRecording(capture.id, (recording) => ({ ...recording, status: 'failed' }))
  } else {
    if (!capture.failure && !capture.chunkCount) capture.failure = 'No recording data was produced.'
    const status: StudioRecordingFile['status'] = capture.failure ? 'failed' : interrupted ? 'interrupted' : 'ready'
    const durationSeconds = activeMediaTime(capture, endedAt)
    const recording = await updateStoredRecording(capture.id, (recording) => ({
      ...recording,
      status,
      durationSeconds,
      modifiedAt: new Date().toISOString(),
    }))
    if (status === 'ready' && capture.saveCopy && recording) {
      try {
        const chunks = await readChunks(capture.id)
        await capture.saveCopy(recording, chunks.map((chunk) => chunk.blob))
      } catch (error) {
        capture.copyFailure = `The recording is in Studio Library. The folder copy failed. ${error instanceof Error ? error.message : ''}`
      }
    }
  }
  if (activeCapture?.id === capture.id) activeCapture = null
  if (capture.failure || interrupted) studioOverlayEvent({ key: 'compatibility-end', category: 'safety',
    severity: 'critical', title: capture.failure ? 'Recording failed' : 'Recording ended unexpectedly',
    detail: capture.failure ?? 'Check the recovered footage in Studio Library.' })
  else {
    studioOverlayEvent({ key: 'compatibility-stopped', category: 'recording', severity: 'info', title: 'Capture ended' })
    if (capture.mode !== 'moments') void announceSavedMedia(capture.id)
  }
  notifyStudioChanged()
}

function activeMediaTime(capture: ActiveCapture, now = performance.now()) {
  return Math.max(0, ((capture.pausedAt ?? now) - capture.mediaStartedAt - capture.pausedDurationMs) / 1000)
}

function supportsDesktopCapture() {
  return typeof window !== 'undefined'
    && Boolean((window as Window & { apxDesktop?: unknown }).apxDesktop)
    && Boolean(navigator.mediaDevices?.getDisplayMedia)
    && typeof MediaRecorder !== 'undefined'
}

export const desktopRecorder = {
  getRecordingState(): StudioSnapshot['runtime']['recordingState'] {
    if (!activeCapture) return 'idle'
    if (activeCapture.recorder.state === 'inactive') return 'stopping'
    if (activeCapture.recorder.state === 'paused') return 'paused'
    return activeCapture.mode === 'moments' ? 'buffering' : 'recording'
  },

  async getSnapshot(): Promise<Pick<StudioSnapshot, 'storage' | 'runtime' | 'recordings'>> {
    const database = await openDatabase()
    const transaction = database.transaction(recordingsStore, 'readonly')
    const complete = transactionComplete(transaction)
    const stored = await requestValue(transaction.objectStore(recordingsStore).getAll()) as StoredRecording[]
    await complete
    const recordings: StudioRecordingFile[] = []
    for (const recording of stored) {
      if ((recording.status === 'recording' || recording.status === 'buffering') && activeCapture?.id !== recording.id) {
        await updateStoredRecording(recording.id, (value) => ({ ...value, status: 'interrupted' }))
        recordings.push({ ...recording, status: 'interrupted' })
      } else {
        recordings.push({ ...recording, eventMarkers: Array.isArray(recording.eventMarkers) ? recording.eventMarkers : [] })
      }
    }

    let availableBytes: number | null = null
    try {
      const estimate = await navigator.storage?.estimate()
      if (typeof estimate?.quota === 'number') availableBytes = Math.max(0, estimate.quota - (estimate.usage ?? 0))
    } catch { /* Browser storage estimates are optional. */ }

    const captureSupported = supportsDesktopCapture()
    const elapsed = activeCapture
      ? Math.floor(activeMediaTime(activeCapture))
      : 0
    const recordingState = desktopRecorder.getRecordingState()
    const source = currentSource()
    const details = sourceDetails(source)
    const storedGainValue = localStorage.getItem(audioGainKey)
    const storedGain = storedGainValue === null ? 1 : Number(storedGainValue)
    audioGainValue = Number.isFinite(storedGain) ? Math.max(0, Math.min(2, storedGain)) : 1
    microphoneDevice = localStorage.getItem(microphoneDeviceKey) ?? ''
    const micLevel = Number(localStorage.getItem(microphoneGainKey) ?? 1)
    microphoneGain = Number.isFinite(micLevel) ? Math.max(0, Math.min(2, micLevel)) : 1

    return {
      storage: {
        directory: null,
        label: 'APX Desktop library',
        scope: 'browser-origin',
        exists: true,
        writable: true,
        availableBytes,
      },
      runtime: {
        engineAvailable: captureSupported,
        captureMethod: captureSupported ? 'desktop' : 'unavailable',
        recordingState,
        activeRecordingId: activeCapture?.id ?? null,
        activeElapsedSeconds: elapsed,
        audioTrackCount: source?.getAudioTracks().length ?? 0,
        sourceSelected: Boolean(source?.active && source.getVideoTracks().some((track) => track.readyState === 'live')),
        sourceLabel: details.label,
        sourceWidth: details.width,
        sourceHeight: details.height,
        audioGain: audioGainValue,
        microphoneGain,
        microphoneDevice,
        microphoneInputs: mixer.microphoneInputs,
        microphoneWarning,
        microphoneActive: mixer.microphoneActive,
        microphoneMonitoring: mixer.monitoring,
        bytesWritten: activeCapture?.bytesWritten ?? 0,
        compatibilityTelemetry: selectedComposition?.telemetry() ?? null,
        activeCaptureMode: activeCapture?.mode ?? null,
        captureError: activeCapture?.failure ?? null,
        canSaveReplay: Boolean(activeCapture && activeCapture.mode !== 'full-session' && activeCapture.chunkCount
          && activeCapture.sequence === activeCapture.chunkCount
          && Date.now() - activeCapture.startedAt < activeCapture.replayDurationSeconds * 1000),
        mimeType: activeCapture?.mimeType ?? null,
        reason: captureSupported
          ? 'Choose a game window or display to record.'
          : 'Gameplay capture is available in APX Desktop.',
      },
      recordings: recordings.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)).slice(0, 500),
    }
  },

  async startRecording(input: { gameId: GameId; playerId: string }, settings: StudioSettings, system: StudioSnapshot['system'],
    saveCopy?: ActiveCapture['saveCopy'], voiceLabels?: () => string[]): Promise<void> {
    if (activeCapture) throw new Error('A Studio capture is already active.')
    if (!supportsDesktopCapture()) throw new Error('Studio display capture requires APX Desktop.')
    const stream = selectedStream
    if (!stream?.active) throw new Error('Choose a display or window before recording.')
    if (!sceneLayers.some((layer) => layer.visible && (layer.opacity ?? 100) > 0)) throw new Error('Show a source in the scene before recording.')
    // A failed secondary source is omitted by the compositor; it must not block or end recording.
    await selectedComposition?.prepareImages()
    if (stream !== selectedStream || activeCapture) throw new Error('The capture source changed before recording could start.')
    const videoTrack = stream.getVideoTracks()[0]
    const previewConstraints = videoTrack.getConstraints()
    const { width = 1920, height = 1080 } = videoTrack.getSettings()
    const output = settings.output ?? recommendStudioOutput(system, settings.performancePreference, { width, height })
    const automaticCodecs = system.hardwareVideoEncoding ? ['h264', 'vp8', 'vp9'] as const : ['vp8', 'vp9', 'h264'] as const
    const codecs = output.codec === 'auto' ? automaticCodecs : [output.codec]
    const codec = codecs.find(supportsRecordingCodec)
    const mimeType = codec ? videoTypes[codec] : undefined
    if (!mimeType && output.codec !== 'auto') throw new Error('The selected codec is unavailable. Choose Automatic or another codec in Output.')
    const scale = Math.min(1, output.height / Math.min(width, height))
    await videoTrack.applyConstraints({
      width: { max: Math.max(2, Math.floor(width * scale / 2) * 2) },
      height: { max: Math.max(2, Math.floor(height * scale / 2) * 2) },
      frameRate: { ideal: output.frameRate, max: output.frameRate },
    })
    if (voiceLabels && !selectedComposition) selectedComposition = new StudioCaptureComposition(stream, sceneLayers, getSceneCamera, getSceneCapture)
    if (selectedComposition) selectedComposition.voiceLabels = voiceLabels
    selectedComposition?.configure(videoTrack.getSettings(), output.frameRate)
    selectedComposition?.setActive(true)
    const recordingStream = new MediaStream([...(selectedComposition?.stream.getVideoTracks() ?? stream.getVideoTracks()), ...mixer.recordingTracks])
    let recorder: MediaRecorder
    try {
      recorder = new MediaRecorder(recordingStream, { mimeType, videoBitsPerSecond: output.bitrateMbps * 1_000_000, audioBitsPerSecond: 192_000 })
    } catch (cause) {
      throw new Error(cause instanceof Error ? `Studio could not start recording: ${cause.message}` : 'Studio could not start recording.')
    }

    const actualMimeType = recorder.mimeType || mimeType || 'video/webm'
    const id = crypto.randomUUID()
    const startedAt = Date.now()
    const mode = settings.capturePreference ?? 'full-session'
    const recording: StoredRecording = {
      id,
      name: recordingName(mode === 'moments' ? 'Replay Buffer' : 'Recording'),
      extension: extensionFor(actualMimeType),
      sizeBytes: 0,
      modifiedAt: new Date(startedAt).toISOString(),
      status: mode === 'moments' ? 'buffering' : 'recording',
      durationSeconds: 0,
      highlights: [],
      eventMarkers: [],
      mimeType: actualMimeType,
      hasAudio: recordingStream.getAudioTracks().length > 0,
      chunkCount: 0,
      startedAt,
      mode,
    }
    const database = await openDatabase()
    const transaction = database.transaction(recordingsStore, 'readwrite')
    const complete = transactionComplete(transaction)
    transaction.objectStore(recordingsStore).add(recording)
    await complete

    let resolveStopped: () => void = () => {}
    const stopPromise = new Promise<void>((resolve) => { resolveStopped = resolve })
    const capture: ActiveCapture = {
      id,
      gameId: input.gameId,
      playerId: input.playerId,
      mode,
      replayDurationSeconds: settings.replayDurationSeconds,
      startedAt,
      mediaStartedAt: performance.now(),
      pausedAt: null,
      pausedDurationMs: 0,
      recorder,
      sourceStream: stream,
      previewConstraints,
      recordingStream,
      mimeType: actualMimeType,
      sequence: 0,
      bytesWritten: 0,
      chunkCount: 0,
      writeQueue: Promise.resolve(),
      stopPromise,
      resolveStopped,
      failure: null,
      saveCopy,
    }
    activeCapture = capture

    recorder.addEventListener('start', () => studioOverlayEvent({ key: 'compatibility-start', category: 'recording',
      severity: 'info', title: mode === 'moments' ? 'Replay buffer started' : 'Recording started' }), { once: true })
    recorder.addEventListener('pause', () => studioOverlayEvent({ key: `${id}:pause`, category: 'recording', severity: 'info', title: 'Recording paused' }))
    recorder.addEventListener('resume', () => studioOverlayEvent({ key: `${id}:resume`, category: 'recording', severity: 'info', title: 'Recording resumed' }))
    for (const event of ['start', 'pause', 'resume', 'stop']) recorder.addEventListener(event, publishHighlightAvailability)

    recorder.addEventListener('dataavailable', (event) => {
      if (!event.data.size) return
      capture.writeQueue = capture.writeQueue.then(() => saveChunk(capture, event.data)).catch((cause) => {
        capture.failure = cause instanceof Error ? cause.message : 'Studio could not save recording data.'
        if (capture.recorder.state !== 'inactive') capture.recorder.stop()
      })
    })
    recorder.addEventListener('error', (event) => {
      const errorEvent = event as Event & { error?: DOMException }
      capture.failure = errorEvent.error?.message ?? 'Studio stopped recording unexpectedly.'
      if (capture.recorder.state !== 'inactive') capture.recorder.stop()
    })
    recorder.addEventListener('stop', () => {
      void finishCapture(capture, performance.now(), capture.interrupted).catch((cause) => {
        capture.failure = cause instanceof Error ? cause.message : 'Studio could not finish saving the recording.'
        if (activeCapture?.id === capture.id) activeCapture = null
        studioOverlayEvent({ key: 'compatibility-end', category: 'safety', severity: 'critical', title: 'Recording failed', detail: capture.failure })
        notifyStudioChanged()
      }).finally(() => capture.resolveStopped())
    }, { once: true })
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (recorder.state !== 'inactive') {
        capture.interrupted = true
        recorder.stop()
      }
    }, { once: true })

    try {
      capture.startedAt = Date.now()
      capture.mediaStartedAt = performance.now()
      recorder.start(1000)
      notifyStudioChanged()
    } catch (cause) {
      stream.getTracks().forEach((track) => track.stop())
      selectedStream = null
      selectedComposition?.close()
      selectedComposition = null
      await mixer.close()
      await deleteRecordingData(id)
      activeCapture = null
      throw cause
    }
  },

  async selectSource(input: 'display' | 'camera' = 'display'): Promise<void> {
    if (!supportsDesktopCapture()) throw new Error('Studio display capture requires APX Desktop.')
    if (activeCapture) throw new Error('Stop the active recording before changing its source.')
    const stream = input === 'camera'
      ? await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    const videoTrack = stream.getVideoTracks()[0]
    if (videoTrack) {
      videoTrack.contentHint = 'motion'
      await videoTrack.applyConstraints({ frameRate: { ideal: 60, max: 60 } }).catch(() => undefined)
    }
    try {
      await mixer.setSystem(stream, audioGainValue)
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop())
      throw error
    }
    selectedStream?.getTracks().forEach((track) => track.stop())
    selectedComposition?.close()
    selectedComposition = null
    selectedStream = stream
    desktopRecorder.setSceneLayers(sceneLayers)
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (selectedStream?.id === stream.id && !activeCapture) void stopSelectedSource()
    }, { once: true })
    notifyStudioChanged()
  },

  getPreviewStream(): MediaStream | null {
    return selectedComposition?.stream ?? currentSource()
  },

  setSceneLayers(layers: readonly CaptureLayer[]) {
    if (activeCapture) {
      if (selectedComposition && layers.length === sceneLayers.length
        && layers.every((layer, index) => layer.id === sceneLayers[index].id && layer.kind === sceneLayers[index].kind)) {
        sceneLayers = layers
        selectedComposition.layers = layers
      }
      return
    }
    sceneLayers = layers
    if (!selectedStream || !needsComposition(layers)) {
      if (!selectedComposition) return
      selectedComposition.close()
      selectedComposition = null
      notifyStudioChanged()
    } else if (selectedComposition) selectedComposition.layers = layers
    else {
      selectedComposition = new StudioCaptureComposition(selectedStream, layers, getSceneCamera, getSceneCapture)
      selectedComposition.setActive(previewVisible)
      notifyStudioChanged()
    }
  },

  isSceneComposed() {
    return selectedComposition !== null
  },

  async connectSceneCamera(deviceId: string) {
    if (activeCapture) throw new Error('Stop recording before connecting a camera.')
    const selectedDeviceId = deviceId || (await navigator.mediaDevices.enumerateDevices().catch(() => []))
      .find((device) => device.kind === 'videoinput')?.deviceId || ''
    return sharePendingInitialization(selectedDeviceId, pendingSceneCameras, async () => {
      const previous = sceneCameras.get(selectedDeviceId)
      const currentTrack = (previous?.srcObject as MediaStream | null)?.getVideoTracks()[0]
      if (currentTrack?.readyState === 'live') return currentTrack.getSettings()
      const stream = await navigator.mediaDevices.getUserMedia({
        video: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true,
        audio: false,
      })
      const track = stream.getVideoTracks()[0]
      if (!track || selectedStream === null || activeCapture) {
        stream.getTracks().forEach((item) => item.stop())
        throw new Error('Select a primary capture source before connecting a camera.')
      }
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      try { await video.play() }
      catch (error) {
        stream.getTracks().forEach((item) => item.stop())
        video.srcObject = null
        throw error instanceof Error ? error : new Error('The selected camera could not start.')
      }
      if (track.readyState !== 'live') {
        stream.getTracks().forEach((item) => item.stop())
        video.srcObject = null
        throw new Error('The selected camera disconnected during setup.')
      }
      const id = track.getSettings().deviceId || deviceId
      const existing = sceneCameras.get(id)
      if (existing) {
        stream.getTracks().forEach((item) => item.stop())
        return (existing.srcObject as MediaStream).getVideoTracks()[0].getSettings()
      }
      sceneCameras.set(id, video)
      track.addEventListener('ended', () => {
        if (sceneCameras.get(id) !== video) return
        sceneCameras.delete(id)
        video.srcObject = null
        notifyStudioChanged()
      }, { once: true })
      notifyStudioChanged()
      return { ...track.getSettings(), deviceId: id }
    })
  },

  async addSceneCapture(captureId: string) {
    if (activeCapture) throw new Error('Stop recording before adding a display or window capture.')
    if (!selectedStream) throw new Error('Choose a primary capture source first.')
    if (sceneCaptures.has(captureId)) throw new Error('This capture source is already connected.')
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
      const track = stream.getVideoTracks()[0]
      if (!track || track.readyState !== 'live') throw new Error('The selected display or window is unavailable.')
      track.contentHint = 'motion'
      await track.applyConstraints({ frameRate: { ideal: 60, max: 60 } }).catch(() => undefined)
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
      if (track.readyState !== 'live') throw new Error('The selected display or window closed during setup.')
      sceneCaptures.set(captureId, video)
      track.addEventListener('ended', () => {
        if (sceneCaptures.get(captureId) !== video) return
        sceneCaptures.delete(captureId)
        video.pause()
        video.srcObject = null
        notifyStudioChanged()
      }, { once: true })
      notifyStudioChanged()
      const settings = track.getSettings() as MediaTrackSettings & { displaySurface?: string }
      return { width: settings.width, height: settings.height, label: track.label,
        captureType: settings.displaySurface === 'window' ? 'window' as const : 'display' as const }
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop())
      throw error
    }
  },

  getSceneCaptureTrack(captureId: string) {
    return sceneCaptures.get(captureId)?.srcObject instanceof MediaStream
      ? (sceneCaptures.get(captureId)?.srcObject as MediaStream).getVideoTracks()[0]
      : undefined
  },

  getSceneCameraTrack(deviceId: string) {
    return (sceneCameras.get(deviceId)?.srcObject as MediaStream | null)?.getVideoTracks()[0]
  },

  getPrimaryCaptureTrack() {
    return selectedStream?.getVideoTracks()[0]
  },

  removeUnusedSceneCameras(layers: readonly CaptureLayer[]) {
    releaseUnusedResources(sceneCameras, sceneResourceIds(layers, 'camera'), (camera) => {
      ;(camera.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop())
      camera.srcObject = null
    })
    releaseUnusedResources(sceneCaptures, sceneResourceIds(layers, 'capture'), (video) => {
      video.pause()
      ;(video.srcObject as MediaStream | null)?.getTracks().forEach((track) => track.stop())
      video.srcObject = null
    })
  },

  setCapturePreviewVisible(visible: boolean) {
    previewVisible = visible
    selectedComposition?.setActive(visible || Boolean(activeCapture))
  },

  async releaseSource(): Promise<void> {
    if (activeCapture) throw new Error('Stop the active recording before releasing its source.')
    await stopSelectedSource()
  },

  setAudioGain(value: number): void {
    if (!Number.isFinite(value)) throw new TypeError('Audio level must be a number.')
    audioGainValue = Math.max(0, Math.min(2, value))
    localStorage.setItem(audioGainKey, String(audioGainValue))
    mixer.setLevel('system', audioGainValue)
    notifyStudioChanged()
  },

  getAudioLevel(channel: 'system' | 'microphone' = 'system'): number | null {
    return mixer.getLevel(channel)
  },

  async getMicrophones() {
    return (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === 'audioinput')
      .map((device) => ({ id: device.deviceId, label: device.label }))
  },

  async enableMicrophone(deviceId: string) {
    if (activeCapture) throw new Error('Stop capture before changing the microphone device.')
    microphoneDevice = await mixer.enableMicrophone(deviceId, microphoneGain, (label) => {
      microphoneWarning = `${label || 'A recording audio input'} disconnected.`
      notifyStudioChanged()
    }, readMicrophoneMix(deviceId))
    microphoneWarning = null
    localStorage.setItem(microphoneDeviceKey, microphoneDevice)
    notifyStudioChanged()
  },

  async disableMicrophone(deviceId: string) {
    if (activeCapture) throw new Error('Stop capture before removing an audio input.')
    mixer.disableMicrophone(deviceId)
    notifyStudioChanged()
  },

  getMicrophoneLevels(deviceId: string) {
    return mixer.getMicrophoneLevels(deviceId)
  },

  setMicrophoneMix(deviceId: string, volume: number, muted: boolean) {
    if (!Number.isFinite(volume)) throw new TypeError('Audio level must be a number.')
    const settings = { volume: Math.max(0, Math.min(2, volume)), muted }
    mixer.setMicrophoneMix(deviceId, settings)
    localStorage.setItem(microphoneMixKey + deviceId, JSON.stringify(settings))
    notifyStudioChanged()
  },

  setMicrophoneGain(value: number) {
    if (!Number.isFinite(value)) throw new TypeError('Microphone level must be a number.')
    microphoneGain = Math.max(0, Math.min(2, value))
    localStorage.setItem(microphoneGainKey, String(microphoneGain))
    mixer.setLevel('microphone', microphoneGain)
    notifyStudioChanged()
  },

  async monitorMicrophone(enabled: boolean) {
    mixer.setMonitoring(enabled)
    notifyStudioChanged()
  },

  async stopRecording(): Promise<void> {
    const capture = activeCapture
    if (!capture) return
    if (capture.recorder.state !== 'inactive') capture.recorder.stop()
    await capture.stopPromise
    if (capture.failure) throw new Error(capture.failure)
    if (capture.copyFailure) throw new Error(capture.copyFailure)
  },

  async pauseRecording(): Promise<void> {
    const capture = activeCapture
    if (!capture || capture.recorder.state !== 'recording') return
    capture.recorder.pause()
    capture.pausedAt = performance.now()
    await updateStoredRecording(capture.id, (recording) => ({ ...recording, status: 'recording' }))
    notifyStudioChanged()
  },

  async resumeRecording(): Promise<void> {
    const capture = activeCapture
    if (!capture || capture.recorder.state !== 'paused') return
    if (capture.pausedAt !== null) capture.pausedDurationMs += performance.now() - capture.pausedAt
    capture.pausedAt = null
    capture.recorder.resume()
    await updateStoredRecording(capture.id, (recording) => ({ ...recording, status: capture.mode === 'moments' ? 'buffering' : 'recording' }))
    notifyStudioChanged()
  },

  async markHighlight(): Promise<number> {
    const capture = activeCapture
    if (!capture || capture.mode === 'moments' || capture.recorder.state !== 'recording') {
      throw new Error('Highlights need an active full-session recording.')
    }
    const timestamp = activeMediaTime(capture)
    const event = createManualHighlightEvent({
      gameId: capture.gameId,
      playerId: capture.playerId,
      recordingSessionId: capture.id,
      recordingTimestampSeconds: timestamp,
      monotonicTimestampMs: performance.now(),
    })
    await updateStoredRecording(capture.id, (recording) => ({
      ...recording,
      highlights: [...recording.highlights, timestamp],
      eventMarkers: [...(recording.eventMarkers ?? []), event],
    }), true)
    const ingested = gameEventEngine.ingest(event)
    if (ingested.accepted) gameEventEngine.drain()
    notifyStudioChanged()
    return timestamp
  },

  async saveReplay(): Promise<StudioRecordingFile> {
    const capture = activeCapture
    if (!capture || capture.mode === 'full-session') throw new Error('Start a replay buffer or combined capture first.')
    await capture.writeQueue
    const cutoff = Date.now() - capture.replayDurationSeconds * 1000
    const sourceChunks = (await readChunks(capture.id)).filter((chunk) => chunk.createdAt >= cutoff)
    if (!sourceChunks.length) throw new Error('The replay buffer is still warming up.')
    if (sourceChunks[0].sequence !== 0) throw new Error('This replay no longer has its initialization data. Studio could not save a playable clip.')

    const id = crypto.randomUUID()
    const startedAt = sourceChunks[0].createdAt
    const durationSeconds = Math.max(1, activeMediaTime(capture))
    if (capture.mimeType.startsWith('video/webm')) {
      sourceChunks[0] = { ...sourceChunks[0], blob: await withRecordedWebmDuration(sourceChunks[0].blob, durationSeconds) }
    }
    const replay: StoredRecording = {
      id,
      replayOfSessionId: capture.id,
      name: recordingName('Replay'),
      extension: extensionFor(capture.mimeType),
      sizeBytes: sourceChunks.reduce((total, chunk) => total + chunk.blob.size, 0),
      modifiedAt: new Date().toISOString(),
      status: 'ready',
      durationSeconds,
      highlights: [],
      eventMarkers: [],
      mimeType: capture.mimeType,
      hasAudio: capture.recordingStream.getAudioTracks().length > 0,
      chunkCount: sourceChunks.length,
      startedAt,
      mode: 'moments',
    }
    const database = await openDatabase()
    const transaction = database.transaction([recordingsStore, chunksStore], 'readwrite')
    transaction.objectStore(recordingsStore).add(replay)
    const store = transaction.objectStore(chunksStore)
    sourceChunks.forEach((source, index) => store.add({
      key: `${id}:${String(index).padStart(9, '0')}`,
      recordingId: id,
      sequence: index,
      createdAt: source.createdAt,
      blob: source.blob,
    } satisfies StoredChunk))
    await transactionComplete(transaction)
    void announceSavedMedia(id, true)
    notifyStudioChanged()
    return replay
  },

  async importVideoReference(file: File, id: string, localFile: NonNullable<StudioRecordingFile['localFile']>, durationSeconds: number | null): Promise<StudioRecordingFile> {
    if (!localFile.mimeType.startsWith('video/')) throw new Error('Choose a video file to import.')
    const modifiedAt = new Date().toISOString()
    const extension = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || extensionFor(localFile.mimeType)
    const recording: StoredRecording = {
      id,
      name: file.name.replace(/\.[^.]+$/, '') || 'Imported video',
      extension,
      sizeBytes: file.size,
      modifiedAt,
      status: 'ready',
      durationSeconds,
      highlights: [],
      eventMarkers: [],
      localFile,
      mimeType: localFile.mimeType,
      chunkCount: 0,
      startedAt: Date.now(),
      mode: 'full-session',
    }
    const database = await openDatabase()
    const transaction = database.transaction(recordingsStore, 'readwrite')
    const complete = transactionComplete(transaction)
    const store = transaction.objectStore(recordingsStore)
    if (await requestValue(store.getKey(id))) {
      await complete
      throw new Error(`${file.name} is already in the Studio Library.`)
    }
    store.add(recording)
    await complete
    notifyStudioChanged()
    return recording
  },

  async getRecordingBlob(id: string): Promise<Blob> {
    const database = await openDatabase()
    const transaction = database.transaction(recordingsStore, 'readonly')
    const complete = transactionComplete(transaction)
    const recording = await requestValue(transaction.objectStore(recordingsStore).get(id)) as StoredRecording | undefined
    await complete
    if (!recording) throw new Error('This recording is no longer available in the Studio library.')
    const chunks = await readChunks(id)
    if (!chunks.length) throw new Error('This recording has no saved video data.')
    return new Blob(chunks.map((chunk) => chunk.blob), { type: recording.mimeType })
  },

  async deleteRecording(id: string): Promise<void> {
    if (activeCapture?.id === id) throw new Error('Stop the active capture before removing it.')
    await deleteRecordingData(id)
    notifyStudioChanged()
  },

}
