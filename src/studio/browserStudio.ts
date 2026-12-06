import { DEFAULT_STUDIO_SETTINGS, STUDIO_REPLAY_DURATIONS, type StudioCapturePreference, type StudioFoundation, type StudioPerformancePreference, type StudioRecordingFile, type StudioSettings, type StudioSnapshot } from './types.ts'
import { createManualHighlightEvent, gameEventEngine, normalizeGameEventPreferences } from './gameEvents.ts'
import type { GameId } from '../types/index.ts'

const databaseName = 'apx-studio-local-v1'
const databaseVersion = 1
const recordingsStore = 'recordings'
const chunksStore = 'chunks'
const settingsKey = 'apx-studio-settings-v1'
const videoTypes = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
]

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
  pausedAt: number | null
  pausedDurationMs: number
  recorder: MediaRecorder
  sourceStream: MediaStream
  recordingStream: MediaStream
  audioContext: AudioContext | null
  gain: GainNode | null
  analyser: AnalyserNode | null
  mimeType: string
  sequence: number
  bytesWritten: number
  chunkCount: number
  writeQueue: Promise<void>
  stopPromise: Promise<void>
  resolveStopped: () => void
  failure: string | null
}

let databasePromise: Promise<IDBDatabase> | null = null
let activeCapture: ActiveCapture | null = null
let selectedStream: MediaStream | null = null
let selectedRecordingStream: MediaStream | null = null
let selectedAudioContext: AudioContext | null = null
let selectedGain: GainNode | null = null
let selectedAnalyser: AnalyserNode | null = null
let audioGainValue = 1
const audioGainKey = 'apx-studio-audio-gain-v1'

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
  selectedRecordingStream = null
  stream?.getTracks().forEach((track) => track.stop())
  const context = selectedAudioContext
  selectedAudioContext = null
  selectedGain = null
  selectedAnalyser = null
  if (context && context.state !== 'closed') await context.close().catch(() => undefined)
  notifyStudioChanged()
}

async function prepareAudio(stream: MediaStream) {
  const audioTracks = stream.getAudioTracks()
  const videoTracks = stream.getVideoTracks()
  let recordingStream = new MediaStream(videoTracks)
  let audioContext: AudioContext | null = null
  let gain: GainNode | null = null
  let analyser: AnalyserNode | null = null

  if (audioTracks.length && typeof AudioContext !== 'undefined') {
    try {
      audioContext = new AudioContext()
      await audioContext.resume()
      const source = audioContext.createMediaStreamSource(new MediaStream(audioTracks))
      gain = audioContext.createGain()
      gain.gain.value = audioGainValue
      analyser = audioContext.createAnalyser()
      analyser.fftSize = 512
      const destination = audioContext.createMediaStreamDestination()
      source.connect(gain)
      gain.connect(analyser)
      gain.connect(destination)
      recordingStream = new MediaStream([...videoTracks, ...destination.stream.getAudioTracks()])
    } catch {
      if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => undefined)
      audioContext = null
      gain = null
      analyser = null
      recordingStream = new MediaStream([...videoTracks, ...audioTracks])
    }
  } else if (audioTracks.length) {
    recordingStream = new MediaStream([...videoTracks, ...audioTracks])
  }
  return { recordingStream, audioContext, gain, analyser }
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
  if (!('indexedDB' in window)) return Promise.reject(new Error('This browser does not provide local storage for Studio recordings.'))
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
    request.onerror = () => reject(request.error ?? new Error('Studio could not open browser storage.'))
    request.onblocked = () => reject(new Error('Close another APX tab to finish updating Studio storage.'))
  }).catch((error) => {
    databasePromise = null
    throw error
  })
  return databasePromise!
}

function readSettings(): StudioSettings {
  try {
    const value = JSON.parse(localStorage.getItem(settingsKey) ?? 'null') as Partial<StudioSettings> | null
    return {
      ...DEFAULT_STUDIO_SETTINGS,
      onboardingComplete: value?.onboardingComplete === true,
      onboardingStep: Number.isInteger(value?.onboardingStep) ? Math.max(0, Math.min(7, Number(value?.onboardingStep))) : 0,
      foundation: value?.foundation && ['simple', 'custom', 'advanced'].includes(value.foundation) ? value.foundation as StudioFoundation : null,
      performancePreference: value?.performancePreference && ['gameplay-first', 'balanced', 'quality-first'].includes(value.performancePreference) ? value.performancePreference as StudioPerformancePreference : null,
      capturePreference: value?.capturePreference && ['full-session', 'moments', 'both'].includes(value.capturePreference) ? value.capturePreference as StudioCapturePreference : null,
      replayDurationSeconds: STUDIO_REPLAY_DURATIONS.includes(Number(value?.replayDurationSeconds) as typeof STUDIO_REPLAY_DURATIONS[number]) ? Number(value?.replayDurationSeconds) : 60,
      gameEventPreferences: normalizeGameEventPreferences(value?.gameEventPreferences),
      recordingsDirectory: null,
    }
  } catch {
    return { ...DEFAULT_STUDIO_SETTINGS }
  }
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

async function updateStoredRecording(id: string, mutate: (recording: StoredRecording) => StoredRecording) {
  const database = await openDatabase()
  const transaction = database.transaction(recordingsStore, 'readwrite')
  const complete = transactionComplete(transaction)
  const store = transaction.objectStore(recordingsStore)
  const current = await requestValue(store.get(id)) as StoredRecording | undefined
  if (!current) throw new Error('This Studio recording is no longer available.')
  store.put(mutate(current))
  await complete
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

async function finishCapture(capture: ActiveCapture, interrupted = false) {
  await capture.writeQueue
  capture.sourceStream.getTracks().forEach((track) => track.stop())
  if (selectedStream?.id === capture.sourceStream.id) {
    selectedStream = null
    selectedRecordingStream = null
  }
  if (capture.audioContext && capture.audioContext.state !== 'closed') await capture.audioContext.close().catch(() => undefined)
  if (selectedAudioContext === capture.audioContext) {
    selectedAudioContext = null
    selectedGain = null
    selectedAnalyser = null
  }
  if (capture.mode === 'moments') {
    await deleteRecordingData(capture.id)
  } else {
    const status: StudioRecordingFile['status'] = capture.failure ? 'failed' : interrupted ? 'interrupted' : 'ready'
    await updateStoredRecording(capture.id, (recording) => ({
      ...recording,
      status,
      durationSeconds: Math.max(0, Math.floor((Date.now() - capture.startedAt - capture.pausedDurationMs) / 1000)),
      modifiedAt: new Date().toISOString(),
    }))
  }
  if (activeCapture?.id === capture.id) activeCapture = null
  notifyStudioChanged()
}

function supportsBrowserCapture() {
  return typeof navigator !== 'undefined'
    && Boolean(navigator.mediaDevices?.getDisplayMedia)
    && typeof MediaRecorder !== 'undefined'
}

export const browserStudio = {
  supportsCapture: supportsBrowserCapture,

  async getSnapshot(): Promise<StudioSnapshot> {
    const settings = readSettings()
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

    const captureSupported = supportsBrowserCapture()
    const elapsed = activeCapture
      ? Math.max(0, Math.floor((Date.now() - activeCapture.startedAt - activeCapture.pausedDurationMs - (activeCapture.pausedAt ? Date.now() - activeCapture.pausedAt : 0)) / 1000))
      : 0
    const recordingState: StudioSnapshot['runtime']['recordingState'] = !activeCapture
      ? 'idle'
      : activeCapture.recorder.state === 'paused' ? 'paused'
        : activeCapture.mode === 'moments' ? 'buffering' : 'recording'
    const source = currentSource()
    const details = sourceDetails(source)
    const storedGainValue = localStorage.getItem(audioGainKey)
    const storedGain = storedGainValue === null ? 1 : Number(storedGainValue)
    audioGainValue = Number.isFinite(storedGain) ? Math.max(0, Math.min(2, storedGain)) : 1

    return {
      settings,
      system: {
        platform: 'browser',
        operatingSystem: navigator.userAgent,
        cpuModel: null,
        logicalCores: navigator.hardwareConcurrency ?? null,
        memoryTotalBytes: null,
        memoryAvailableBytes: null,
        displays: [],
      },
      storage: {
        directory: null,
        label: 'APX browser library',
        scope: 'browser-origin',
        exists: true,
        writable: true,
        availableBytes,
      },
      runtime: {
        engineAvailable: captureSupported,
        captureMethod: captureSupported ? 'browser' : 'unavailable',
        recordingState,
        activeRecordingId: activeCapture?.id ?? null,
        activeElapsedSeconds: elapsed,
        audioTrackCount: source?.getAudioTracks().length ?? 0,
        sourceSelected: Boolean(source?.active && source.getVideoTracks().some((track) => track.readyState === 'live')),
        sourceLabel: details.label,
        sourceWidth: details.width,
        sourceHeight: details.height,
        audioGain: audioGainValue,
        canSaveReplay: Boolean(activeCapture && activeCapture.mode !== 'full-session'),
        mimeType: activeCapture?.mimeType ?? null,
        reason: captureSupported
          ? 'Browser screen capture is ready. Each start uses the browser’s source picker and permission prompt.'
          : 'This browser does not support both display capture and MediaRecorder for Studio.',
      },
      recordings: recordings.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt)).slice(0, 500),
    }
  },

  async updateSettings(patch: Partial<StudioSettings>): Promise<StudioSettings> {
    const allowed = new Set(['onboardingComplete', 'onboardingStep', 'foundation', 'performancePreference', 'capturePreference', 'replayDurationSeconds', 'gameEventPreferences'])
    if (!patch || typeof patch !== 'object' || Object.keys(patch).some((key) => !allowed.has(key))) throw new TypeError('Invalid Studio settings update.')
    const current = readSettings()
    const next: StudioSettings = { ...current, ...patch, schemaVersion: 1, recordingsDirectory: null }
    if ('gameEventPreferences' in patch) next.gameEventPreferences = normalizeGameEventPreferences(patch.gameEventPreferences)
    if (!Number.isInteger(next.onboardingStep) || next.onboardingStep < 0 || next.onboardingStep > 7) throw new TypeError('Invalid Studio onboarding step.')
    if (next.foundation !== null && !['simple', 'custom', 'advanced'].includes(next.foundation)) throw new TypeError('Invalid Studio foundation.')
    if (next.performancePreference !== null && !['gameplay-first', 'balanced', 'quality-first'].includes(next.performancePreference)) throw new TypeError('Invalid Studio performance preference.')
    if (next.capturePreference !== null && !['full-session', 'moments', 'both'].includes(next.capturePreference)) throw new TypeError('Invalid Studio capture preference.')
    if (!STUDIO_REPLAY_DURATIONS.includes(next.replayDurationSeconds as typeof STUDIO_REPLAY_DURATIONS[number])) throw new TypeError('Invalid Studio replay duration.')
    localStorage.setItem(settingsKey, JSON.stringify(next))
    notifyStudioChanged()
    return next
  },

  async startRecording(input: { gameId: GameId; playerId: string }): Promise<void> {
    if (activeCapture) throw new Error('A Studio capture is already active.')
    if (!supportsBrowserCapture()) throw new Error('This browser cannot capture a display for Studio.')
    if (!selectedStream || !selectedStream.active) await this.selectSource()
    const stream = selectedStream
    if (!stream) throw new Error('Choose a display or window before recording.')
    const recordingStream = selectedRecordingStream ?? stream
    const audioContext = selectedAudioContext
    const gain = selectedGain
    const analyser = selectedAnalyser
    const mimeType = videoTypes.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
    let recorder: MediaRecorder
    try {
      recorder = mimeType ? new MediaRecorder(recordingStream, { mimeType }) : new MediaRecorder(recordingStream)
    } catch (cause) {
      if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => undefined)
      throw new Error(cause instanceof Error ? `This browser couldn’t start recording: ${cause.message}` : 'This browser couldn’t start recording.')
    }

    const actualMimeType = recorder.mimeType || mimeType || 'video/webm'
    const id = crypto.randomUUID()
    const settings = readSettings()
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
      pausedAt: null,
      pausedDurationMs: 0,
      recorder,
      sourceStream: stream,
      recordingStream,
      audioContext,
      gain,
      analyser,
      mimeType: actualMimeType,
      sequence: 0,
      bytesWritten: 0,
      chunkCount: 0,
      writeQueue: Promise.resolve(),
      stopPromise,
      resolveStopped,
      failure: null,
    }
    activeCapture = capture

    recorder.addEventListener('dataavailable', (event) => {
      if (!event.data.size) return
      capture.writeQueue = capture.writeQueue.then(() => saveChunk(capture, event.data)).catch((cause) => {
        capture.failure = cause instanceof Error ? cause.message : 'The browser could not save recording data.'
        if (capture.recorder.state !== 'inactive') capture.recorder.stop()
      })
    })
    recorder.addEventListener('error', (event) => {
      const errorEvent = event as Event & { error?: DOMException }
      capture.failure = errorEvent.error?.message ?? 'The browser stopped recording unexpectedly.'
      if (capture.recorder.state !== 'inactive') capture.recorder.stop()
    })
    recorder.addEventListener('stop', () => {
      void finishCapture(capture, false).catch((cause) => {
        capture.failure = cause instanceof Error ? cause.message : 'Studio could not finish saving the recording.'
        if (activeCapture?.id === capture.id) activeCapture = null
        notifyStudioChanged()
      }).finally(() => capture.resolveStopped())
    }, { once: true })
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (recorder.state !== 'inactive') recorder.stop()
    }, { once: true })

    try {
      recorder.start(1000)
      selectedAudioContext = audioContext
      selectedGain = gain
      selectedAnalyser = analyser
      notifyStudioChanged()
    } catch (cause) {
      stream.getTracks().forEach((track) => track.stop())
      if (audioContext && audioContext.state !== 'closed') await audioContext.close().catch(() => undefined)
      await deleteRecordingData(id)
      activeCapture = null
      throw cause
    }
  },

  async selectSource(): Promise<void> {
    if (!supportsBrowserCapture()) throw new Error('This browser cannot capture a display for Studio.')
    if (activeCapture) throw new Error('Stop the active recording before changing its source.')
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    await stopSelectedSource()
    selectedStream = stream
    const prepared = await prepareAudio(stream)
    selectedRecordingStream = prepared.recordingStream
    selectedAudioContext = prepared.audioContext
    selectedGain = prepared.gain
    selectedAnalyser = prepared.analyser
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (selectedStream?.id === stream.id && !activeCapture) void stopSelectedSource()
    }, { once: true })
    notifyStudioChanged()
  },

  getPreviewStream(): MediaStream | null {
    return currentSource()
  },

  async releaseSource(): Promise<void> {
    if (activeCapture) throw new Error('Stop the active recording before releasing its source.')
    await stopSelectedSource()
  },

  setAudioGain(value: number): void {
    if (!Number.isFinite(value)) throw new TypeError('Audio level must be a number.')
    audioGainValue = Math.max(0, Math.min(2, value))
    localStorage.setItem(audioGainKey, String(audioGainValue))
    const gain = activeCapture?.gain ?? selectedGain
    if (gain) gain.gain.setTargetAtTime(audioGainValue, gain.context.currentTime, 0.015)
    notifyStudioChanged()
  },

  getAudioLevel(): number | null {
    const analyser = activeCapture?.analyser ?? selectedAnalyser
    if (!analyser) return null
    const values = new Float32Array(analyser.fftSize)
    analyser.getFloatTimeDomainData(values)
    const rms = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / values.length)
    return Math.min(1, Math.max(0, rms * 4))
  },

  async stopRecording(): Promise<void> {
    const capture = activeCapture
    if (!capture) return
    if (capture.recorder.state !== 'inactive') capture.recorder.stop()
    await capture.stopPromise
    if (capture.failure) throw new Error(capture.failure)
  },

  async pauseRecording(): Promise<void> {
    const capture = activeCapture
    if (!capture || capture.recorder.state !== 'recording') return
    capture.recorder.pause()
    capture.pausedAt = Date.now()
    await updateStoredRecording(capture.id, (recording) => ({ ...recording, status: 'recording' }))
    notifyStudioChanged()
  },

  async resumeRecording(): Promise<void> {
    const capture = activeCapture
    if (!capture || capture.recorder.state !== 'paused') return
    if (capture.pausedAt) capture.pausedDurationMs += Date.now() - capture.pausedAt
    capture.pausedAt = null
    capture.recorder.resume()
    await updateStoredRecording(capture.id, (recording) => ({ ...recording, status: capture.mode === 'moments' ? 'buffering' : 'recording' }))
    notifyStudioChanged()
  },

  async markHighlight(): Promise<number> {
    const capture = activeCapture
    if (!capture || capture.mode === 'moments') throw new Error('Highlights need a full-session recording. Choose Capture Everything or The Best of Both.')
    const timestamp = Math.max(0, Math.floor((Date.now() - capture.startedAt - capture.pausedDurationMs - (capture.pausedAt ? Date.now() - capture.pausedAt : 0)) / 1000))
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
    }))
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
    if (!sourceChunks.length) throw new Error('The replay buffer is still warming up. Try again after a few seconds.')

    const id = crypto.randomUUID()
    const startedAt = sourceChunks[0].createdAt
    const endedAt = sourceChunks[sourceChunks.length - 1].createdAt
    const replay: StoredRecording = {
      id,
      name: recordingName('Replay'),
      extension: extensionFor(capture.mimeType),
      sizeBytes: sourceChunks.reduce((total, chunk) => total + chunk.blob.size, 0),
      modifiedAt: new Date().toISOString(),
      status: 'ready',
      durationSeconds: Math.max(1, Math.ceil((endedAt - startedAt) / 1000) + 1),
      highlights: [],
      eventMarkers: [],
      mimeType: capture.mimeType,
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
    notifyStudioChanged()
    return replay
  },

  async importVideo(file: File): Promise<StudioRecordingFile> {
    if (!(file instanceof File) || !file.type.startsWith('video/') || file.size <= 0) throw new Error('Choose a non-empty video file to import.')
    const id = crypto.randomUUID()
    const modifiedAt = new Date().toISOString()
    const extension = file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || extensionFor(file.type)
    const recording: StoredRecording = {
      id,
      name: file.name.replace(/\.[^.]+$/, '') || 'Imported video',
      extension,
      sizeBytes: file.size,
      modifiedAt,
      status: 'ready',
      durationSeconds: null,
      highlights: [],
      eventMarkers: [],
      mimeType: file.type || 'video/webm',
      chunkCount: 1,
      startedAt: Date.now(),
      mode: 'full-session',
    }
    const database = await openDatabase()
    const transaction = database.transaction([recordingsStore, chunksStore], 'readwrite')
    const complete = transactionComplete(transaction)
    transaction.objectStore(recordingsStore).add(recording)
    transaction.objectStore(chunksStore).add({
      key: `${id}:000000000`,
      recordingId: id,
      sequence: 0,
      createdAt: Date.now(),
      blob: file,
    } satisfies StoredChunk)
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
    if (!recording) throw new Error('This recording is no longer available in the browser library.')
    const chunks = await readChunks(id)
    if (!chunks.length) throw new Error('This recording has no saved video data.')
    return new Blob(chunks.map((chunk) => chunk.blob), { type: recording.mimeType })
  },

  async deleteRecording(id: string): Promise<void> {
    if (activeCapture?.id === id) throw new Error('Stop the active capture before removing it.')
    await deleteRecordingData(id)
    notifyStudioChanged()
  },

  async chooseRecordingsDirectory(): Promise<StudioSettings | null> {
    throw new Error('Browser recordings stay in the APX browser library. Download a recording to choose where to save it.')
  },

  async openRecordingsDirectory(): Promise<void> {
    throw new Error('A browser cannot open a local folder. Use Download on a recording to save a copy.')
  },
}
