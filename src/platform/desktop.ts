import { normalizeOverlaySettings, type OverlayAction, type OverlayDisplay, type OverlayLayoutDraft, type OverlayPreviewSample, type OverlaySettings, type OverlaySettingsPatch, type OverlayShortcutStatus, type OverlayVoiceSnapshot } from '../overlay/types.ts'
import type { ScreenSourcePickerRequest } from '../live/types/screenShare.ts'
import type { StudioAudioEndpoint, StudioEncoderVerification, StudioNativeState, StudioRecordingFile, StudioRigSnapshot, StudioSettings, StudioSnapshot } from '../studio/types.ts'
import type { OfflineExportPlan } from '../studio/offlineExportPlan.ts'
import type { GameId } from '../types/index.ts'
import type { StudioAudioStream } from '../studio/editorTypes.ts'
import { desktopRecorder } from '../studio/desktopRecorder.ts'
import { localEditorMediaUrl, measureEditorMedia } from '../studio/editorStore.ts'
import { withRecordedWebmDuration } from '../studio/webmDuration.ts'
import { highlightConfirmationKey, interruptionSuppressed, mediaTimestamp, type OverlayCategory, type OverlayEvent, type QueuedOverlayEvent } from '../overlay/events.ts'

const voiceSnapshots = new Map<string, OverlayVoiceSnapshot>()

/**
 * Desktop shell boundary.
 *
 * Components call this boundary instead of importing Electron. Browser builds
 * intentionally expose no game capture or operating-system overlay controls.
 */

export type DesktopResult = {
  ok: false
  reason: 'not-connected'
  message: string
}

export type ActivityListener = () => void

export type ActivitySubscription = (listener: ActivityListener) => () => void

type DesktopWindow = Window & {
  apxDesktop?: {
    getInfo: () => Promise<{ version: string; platform: string }>
    overlay: {
      captureShortcut: (active: boolean) => void
      onCapturedShortcut: (callback: (accelerator: string) => void) => () => void
      getSettings: () => Promise<OverlaySettings>
      getHistory: () => Promise<QueuedOverlayEvent[]>
      studioEvent: (event: OverlayEvent) => void
      offerSocial: (category: string, id: string) => Promise<boolean>
      onCritical: (callback: (event: OverlayEvent) => void) => () => void
      getDisplays: () => Promise<OverlayDisplay[]>
      getShortcutStatuses: () => Promise<OverlayShortcutStatus>
      updateSettings: (patch: OverlaySettingsPatch) => Promise<{ settings: OverlaySettings; shortcuts: OverlayShortcutStatus }>
      setVisible: (visible: boolean) => Promise<void>
      setInteractive: (interactive: boolean) => Promise<void>
      setLayoutPreview: (sample: OverlayPreviewSample | null) => void
      updateLayoutPreview: (patch: Partial<OverlayLayoutDraft>) => void
      publishVoiceSnapshot: (snapshot: OverlayVoiceSnapshot) => void
      onAction: (callback: (action: OverlayAction) => void) => () => void
      onShortcutStatus: (callback: (status: OverlayShortcutStatus) => void) => () => void
    }
    capture: {
      onSourcePickerRequest: (callback: (request: ScreenSourcePickerRequest) => void) => () => void
      resolveSourcePicker: (requestId: string, sourceId: string | null, includeSystemAudio?: boolean) => Promise<void>
    }
    studio: {
      getRig: (force?: boolean) => Promise<StudioRigSnapshot>
      audioEndpoints: (force?: boolean) => Promise<StudioAudioEndpoint[] | undefined>
      calibrateEncoder: () => Promise<StudioEncoderVerification>
      cancelCalibration: () => void
      applyRecommendedProfile: () => Promise<StudioSettings>
      restorePreviousConfiguration: () => Promise<StudioSettings>
      audioStreams: (id: string) => Promise<StudioAudioStream[] | null>
      waveform: (id: string, start: number, duration: number, peaks: number, stream?: number) => Promise<number[] | null>
      nativeState: () => Promise<StudioNativeState>
      nativeStatus?: () => Promise<StudioNativeState>
      nativePreviewFrame: (quality: 'low' | 'standard') => Promise<Uint8Array | null>
      pauseNativeRecording: (paused: boolean) => Promise<boolean>
      markNativeHighlight: () => Promise<number>
      saveNativeReplay: () => Promise<string>
      selectNativeSource: () => Promise<void>
      releaseNativeSource: () => Promise<void>
      startNativeRecording: () => Promise<boolean>
      stopNativePreview: () => Promise<unknown>
      findLegacyVideoSource: (assetId: string, name: string, size: number, modified: number) => Promise<{ id: string; mimeType: string; verified: boolean } | null>
      rememberLegacyVideoSource: (assetId: string, name: string, size: number, modified: number, localId: string) => Promise<void>
      offlineExportAvailable: () => Promise<boolean>
      renderOfflineExport: (id: string, plan: OfflineExportPlan, titles: Uint8Array[]) => Promise<boolean>
      finalizeMp4Export: (id: string) => Promise<void>
      offlineExportProgress: (id: string) => Promise<{ frames: number; elapsed: number; encoder: string; cudaDecode: boolean; gpuResident: boolean } | null>
      exportFolder: (current: string, pick: boolean) => Promise<string | null>
      planExport: (folder: string, name: string, bytes: number, increment: boolean, replace: boolean) => Promise<string>
      startExport: (destination: string, format: 'mp4' | 'webm', bytes: number, replace: boolean) => Promise<string | null>
      writeExport: (id: string, bytes: Uint8Array) => Promise<void>
      sealExport: (id: string, indexWebm: boolean) => Promise<number>
      publishExport: (id: string, notify: boolean, openFolder: boolean, sound: boolean) => Promise<void>
      abortExport: (id: string) => Promise<void>
      exportAction: (id: string, action: 'play' | 'folder') => Promise<void>
      notifyExportFailed: () => Promise<void>
      registerLocalMedia: (file: File) => Promise<{ id: string; mimeType: string }>
      getSnapshot: () => Promise<StudioSnapshot>
      updateSettings: (patch: Partial<StudioSettings>) => Promise<StudioSettings>
      chooseRecordingsDirectory: () => Promise<StudioSettings | null>
      checkCompatibilityStorage?: () => Promise<void>
      openRecordingsDirectory: () => Promise<void>
      revealLocalRecording: (id: string) => Promise<void>
    }
  }
}

export const desktopBridge = {
  get isAvailable() {
    return typeof window !== 'undefined' && Boolean((window as DesktopWindow).apxDesktop)
  },

  getInfo() {
    const bridge = typeof window !== 'undefined' ? (window as DesktopWindow).apxDesktop : undefined
    return bridge ? bridge.getInfo() : Promise.reject(new Error('APX Desktop is not available in this browser.'))
  },

  overlay: {
    captureShortcut(active: boolean) { desktopWindowBridge()?.overlay.captureShortcut(active) },
    onCapturedShortcut(callback: (accelerator: string) => void) {
      return desktopWindowBridge()?.overlay.onCapturedShortcut(callback) ?? (() => undefined)
    },
    offerSocial(category: OverlayCategory, id: string) {
      return desktopWindowBridge()?.overlay.offerSocial(category, id) ??
        Promise.resolve(!interruptionSuppressed(browserOverlaySettings().policy, category, { now: Date.now() }))
    },
    onCritical(callback: (event: OverlayEvent) => void) {
      return desktopWindowBridge()?.overlay.onCritical(callback) ?? (() => undefined)
    },
    studioEvent(event: OverlayEvent) {
      desktopWindowBridge()?.overlay.studioEvent(event)
    },
    getHistory() {
      return desktopWindowBridge()?.overlay.getHistory() ?? Promise.resolve([])
    },
    getSettings() {
      return desktopWindowBridge()?.overlay.getSettings() ?? Promise.resolve(browserOverlaySettings())
    },
    getDisplays() {
      return desktopWindowBridge()?.overlay.getDisplays() ?? Promise.reject(new Error('APX Overlay is available in APX Desktop.'))
    },
    getShortcutStatuses() {
      return desktopWindowBridge()?.overlay.getShortcutStatuses() ?? Promise.reject(new Error('APX Overlay is available in APX Desktop.'))
    },
    updateSettings(patch: OverlaySettingsPatch) {
      return desktopWindowBridge()?.overlay.updateSettings(patch) ?? Promise.reject(new Error('APX Overlay is available in APX Desktop.'))
    },
    setVisible(visible: boolean) {
      return desktopWindowBridge()?.overlay.setVisible(visible) ?? Promise.reject(new Error('APX Overlay is available in APX Desktop.'))
    },
    setInteractive(interactive: boolean) {
      return desktopWindowBridge()?.overlay.setInteractive(interactive) ?? Promise.reject(new Error('APX Overlay is available in APX Desktop.'))
    },
    setLayoutPreview(sample: OverlayPreviewSample | null) {
      desktopWindowBridge()?.overlay.setLayoutPreview(sample)
    },
    updateLayoutPreview(patch: Partial<OverlayLayoutDraft>) {
      desktopWindowBridge()?.overlay.updateLayoutPreview(patch)
    },
    publishVoiceSnapshot(snapshot: OverlayVoiceSnapshot) {
      const identity = snapshot.sourceId ?? 'voice'
      voiceSnapshots.delete(identity)
      if (snapshot.status === 'connected') voiceSnapshots.set(identity, snapshot)
      desktopWindowBridge()?.overlay.publishVoiceSnapshot(snapshot)
    },
    onAction(callback: (action: OverlayAction) => void) {
      return desktopWindowBridge()?.overlay.onAction(callback) ?? (() => undefined)
    },
    onShortcutStatus(callback: (status: OverlayShortcutStatus) => void) {
      return desktopWindowBridge()?.overlay.onShortcutStatus(callback) ?? (() => undefined)
    },
  },

  capture: {
    onSourcePickerRequest(callback: (request: ScreenSourcePickerRequest) => void) {
      return desktopWindowBridge()?.capture.onSourcePickerRequest(callback) ?? (() => undefined)
    },
    resolveSourcePicker(requestId: string, sourceId: string | null, includeSystemAudio?: boolean) {
      return desktopWindowBridge()?.capture.resolveSourcePicker(requestId, sourceId, includeSystemAudio) ?? Promise.reject(new Error('Desktop screen selection is not available in this browser.'))
    },
  },

  studio: {
    ...desktopRecorder,
    nativeStatus() {
      const studio = requireStudioDesktop()
      return studio.nativeStatus?.() ?? studio.nativeState()
    },
    getRig(force = false) { return requireStudioDesktop().getRig(force) },
    audioEndpoints(force = false) { return requireStudioDesktop().audioEndpoints(force) },
    calibrateEncoder() { return requireStudioDesktop().calibrateEncoder() },
    cancelCalibration() { return requireStudioDesktop().cancelCalibration() },
    applyRecommendedProfile() { return requireStudioDesktop().applyRecommendedProfile() },
    restorePreviousConfiguration() { return requireStudioDesktop().restorePreviousConfiguration() },
    audioStreams(id: string) { return requireStudioDesktop().audioStreams(id) },
    waveform(id: string, start: number, duration: number, peaks: number, stream = 0) { return requireStudioDesktop().waveform(id, start, duration, peaks, stream) },
    async findLegacyVideoSource(assetId: string, name: string, size: number, modified: number) {
      return requireStudioDesktop().findLegacyVideoSource(assetId, name, size, modified)
    },
    async rememberLegacyVideoSource(assetId: string, name: string, size: number, modified: number, localId: string) {
      return requireStudioDesktop().rememberLegacyVideoSource(assetId, name, size, modified, localId)
    },
    async offlineExportAvailable() {
      return requireStudioDesktop().offlineExportAvailable()
    },
    async exportFolder(current: string, pick: boolean) {
      return requireStudioDesktop().exportFolder(current, pick)
    },
    async planExport(folder: string, name: string, bytes: number, increment: boolean, replace: boolean) {
      return requireStudioDesktop().planExport(folder, name, bytes, increment, replace)
    },
    async notifyExportFailed() {
      await requireStudioDesktop().notifyExportFailed()
    },
    async startExport(destination: string, format: 'mp4' | 'webm', estimatedBytes: number, replace: boolean) {
      const studio = requireStudioDesktop()
      const id = await studio.startExport(destination, format, estimatedBytes, replace)
      if (!id) return null
      return {
        renderOffline: (plan: OfflineExportPlan, titles: Uint8Array[]) => studio.renderOfflineExport(id, plan, titles),
        finalizeMp4: () => studio.finalizeMp4Export(id),
        offlineProgress: () => studio.offlineExportProgress(id),
        async write(chunk: Blob) {
          const chunkLimit = 8 * 1024 * 1024
          for (let offset = 0; offset < chunk.size; offset += chunkLimit) {
            await studio.writeExport(id, new Uint8Array(await chunk.slice(offset, offset + chunkLimit).arrayBuffer()))
          }
        },
        async seal(indexWebm = false) {
          const size = await studio.sealExport(id, indexWebm)
          return { size, url: localEditorMediaUrl(id) }
        },
        publish: (notify: boolean, openFolder: boolean, sound: boolean) => studio.publishExport(id, notify, openFolder, sound),
        action: (action: 'play' | 'folder') => studio.exportAction(id, action),
        abort: () => studio.abortExport(id),
      }
    },
    registerLocalMedia(file: File) {
      return requireStudioDesktop().registerLocalMedia(file)
    },
    async importVideo(file: File) {
      const { id, mimeType } = await requireStudioDesktop().registerLocalMedia(file)
      if (!mimeType.startsWith('video/')) throw new Error('Choose a video file to import.')
      const { width, height, durationSeconds, hasAudio } = await measureEditorMedia(localEditorMediaUrl(id), 'video')
      return desktopRecorder.importVideoReference(file, id, { mimeType, width, height, hasAudio }, durationSeconds)
    },
    async getSnapshot() {
      const desktop = requireStudioDesktop()
      const [host, recorder, native] = await Promise.all([desktop.getSnapshot(), desktopRecorder.getSnapshot(), desktop.nativeState()])
      const nativeSelected = native.phase !== 'idle' || (recorder.runtime.recordingState === 'idle' && host.settings.recordingBackend === 'native')
      const runtime: StudioSnapshot['runtime'] = nativeSelected ? {
        ...recorder.runtime, backend: 'native', nativeAvailable: native.available, nativeStarting: native.phase === 'starting',
        engineAvailable: native.available, sourceSelected: Boolean(native.sourceLabel), sourceLabel: native.sourceLabel,
        nativeSourceId: native.sourceId,
        sourceWidth: null, sourceHeight: null, recordingState: native.phase === 'starting' ? 'idle' : native.phase,
        activeRecordingId: native.id, activeElapsedSeconds: native.elapsed, activeCaptureMode: native.id ? 'full-session' : null,
        bytesWritten: native.telemetry?.outputBytes ?? 0, audioTrackCount: native.telemetry?.audioTracks ?? 0, nativeTelemetry: native.telemetry,
        canSaveReplay: native.canSaveReplay, nativeReplayShortcut: native.replayShortcut, microphoneActive: false,
        captureError: native.error, mimeType: native.id ? 'video/mp4' : null,
        reason: native.health ?? 'Windows Graphics Capture · H.264 MP4',
      } : { ...recorder.runtime, backend: 'chromium', nativeAvailable: native.available }
      const recordings = [...native.recordings, ...recorder.recordings]
      return { ...recorder, recordings, runtime, settings: host.settings, system: host.system }
    },
    async updateSettings(patch: Partial<StudioSettings>) {
      if (patch.recordingBackend === 'native') {
        if (desktopRecorder.getRecordingState() !== 'idle') throw new Error('Stop the Compatibility recording before changing engines.')
        await desktopRecorder.releaseSource()
      }
      return requireStudioDesktop().updateSettings(patch)
    },
    chooseRecordingsDirectory() {
      return requireStudioDesktop().chooseRecordingsDirectory()
    },
    openRecordingsDirectory() {
      return requireStudioDesktop().openRecordingsDirectory()
    },
    revealLocalRecording(id: string) { return requireStudioDesktop().revealLocalRecording(id) },
    async selectSource(input: 'display' | 'camera' = 'display', backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().selectNativeSource()
      return desktopRecorder.selectSource(input)
    },
    async releaseSource(backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().releaseNativeSource()
      return desktopRecorder.releaseSource()
    },
    async stopRecording(backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().stopNativePreview()
      return desktopRecorder.stopRecording()
    },
    nativePreviewFrame(quality: 'low' | 'standard') {
      return requireStudioDesktop().nativePreviewFrame(quality)
    },
    async pauseRecording(backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().pauseNativeRecording(true)
      return desktopRecorder.pauseRecording()
    },
    async resumeRecording(backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().pauseNativeRecording(false)
      return desktopRecorder.resumeRecording()
    },
    async markHighlight(backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().markNativeHighlight()
      const seconds = await desktopRecorder.markHighlight()
      desktopWindowBridge()?.overlay.studioEvent({ key: highlightConfirmationKey, category: 'highlight', severity: 'info', title: 'Highlight marked.',
        detail: `${mediaTimestamp(seconds)} · Find it later in Studio.` })
      return seconds
    },
    async saveReplay(backend?: 'chromium' | 'native') {
      if (backend === 'native') return requireStudioDesktop().saveNativeReplay()
      return desktopRecorder.saveReplay()
    },
    async startRecording(input: { gameId: GameId; playerId: string }, settings: StudioSettings, system: StudioSnapshot['system']) {
      if (settings.recordingBackend === 'native') {
        await desktopRecorder.releaseSource()
        return requireStudioDesktop().startNativeRecording()
      }
      await requireStudioDesktop().checkCompatibilityStorage?.()
      const directory = settings.recordingsDirectory
      const overlay = await desktopWindowBridge()?.overlay.getSettings().catch(() => null)
      const voiceLabels = overlay?.includeVoiceInRecordings ? () => {
        const voice = [...voiceSnapshots.values()].at(-1)
        if (!voice || voice.participants.find((person) => person.id === voice.currentUserId)?.deafened) return []
        return voice.participants.filter((person) => person.speaking && !person.muted).slice(0, overlay.maxSpeakers)
          .map((person) => overlay.streamerMode || !overlay.usernames ? 'Speaking' : person.displayName.slice(0, 64))
      } : undefined
      return desktopRecorder.startRecording(input, settings, system, directory
        ? (recording, chunks) => saveRecordingCopy(directory, recording, chunks) : undefined, voiceLabels)
    },
  },

  captureGameplay(): DesktopResult {
    return {
      ok: false,
      reason: 'not-connected',
      message:
        'Desktop gameplay capture is not connected yet. It will be added with the Electron shell.',
    }
  },

  /**
   * Electron's preload bridge can call this listener for user activity
   * signals without exposing keys or input contents. The web build has no
   * system-wide activity source and intentionally returns a no-op cleanup.
   */
  subscribeToSystemActivity(_listener: ActivityListener): ReturnType<ActivitySubscription> {
    return () => undefined
  },
}

const browserSettingsKey = 'apx-notification-policy-v1'
function browserOverlaySettings() {
  try {
    return normalizeOverlaySettings({ policy: JSON.parse(localStorage.getItem(browserSettingsKey) ?? 'null') })
  } catch {
    return normalizeOverlaySettings(null)
  }
}

export function saveBrowserNotificationPolicy(policy: OverlaySettings['policy']) {
  localStorage.setItem(browserSettingsKey, JSON.stringify(policy))
}

async function saveRecordingCopy(directory: string, recording: StudioRecordingFile, chunks: readonly Blob[]) {
  const studio = requireStudioDesktop()
  const format = recording.extension.toLowerCase() === 'mp4' ? 'mp4' : 'webm'
  const filename = `${recording.name.replace(/[\\/:*?"<>|]/g, '-') }.${format}`
  const reserve = recording.sizeBytes + 64 * 1024
  const destination = await studio.planExport(directory, filename, reserve, true, false)
  const id = await studio.startExport(destination, format, reserve, false)
  if (!id) throw new Error('The recording copy destination is unavailable.')
  try {
    for (const [index, chunk] of chunks.entries()) {
      const bytes = index === 0 && format === 'webm'
        ? await withRecordedWebmDuration(chunk, recording.durationSeconds ?? 0, true) : chunk
      for (let offset = 0; offset < bytes.size; offset += 8 * 1024 * 1024) {
        await studio.writeExport(id, new Uint8Array(await bytes.slice(offset, offset + 8 * 1024 * 1024).arrayBuffer()))
      }
    }
    await studio.sealExport(id, format === 'webm')
    const details = await measureEditorMedia(localEditorMediaUrl(id), 'video')
    if (!details.width || !details.height || !details.durationSeconds) throw new Error('The saved copy could not be verified as a playable video.')
    await studio.publishExport(id, false, false, false)
  } catch (error) {
    await studio.abortExport(id).catch(() => undefined)
    throw error
  }
}
function requireStudioDesktop() {
  const studio = desktopWindowBridge()?.studio
  if (!studio) throw new Error('Studio is available in APX Desktop.')
  return studio
}

function desktopWindowBridge() {
  return typeof window !== 'undefined' ? (window as DesktopWindow).apxDesktop : undefined
}
