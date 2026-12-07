import type { OverlayAction, OverlayDisplay, OverlaySettings, OverlaySettingsPatch, OverlayShortcutStatus, OverlayVoiceSnapshot } from '../overlay/types.ts'
import type { ScreenSourcePickerRequest } from '../live/types/screenShare.ts'
import type { StudioNativeState, StudioRecordingFile, StudioSettings, StudioSnapshot } from '../studio/types.ts'
import type { OfflineExportPlan } from '../studio/offlineExportPlan.ts'
import type { GameId } from '../types/index.ts'
import { desktopRecorder } from '../studio/desktopRecorder.ts'
import { localEditorMediaUrl, measureEditorMedia } from '../studio/editorStore.ts'
import { withRecordedWebmDuration } from '../studio/webmDuration.ts'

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
      getSettings: () => Promise<OverlaySettings>
      getDisplays: () => Promise<OverlayDisplay[]>
      getShortcutStatuses: () => Promise<OverlayShortcutStatus>
      updateSettings: (patch: OverlaySettingsPatch) => Promise<{ settings: OverlaySettings; shortcuts: OverlayShortcutStatus }>
      setVisible: (visible: boolean) => Promise<void>
      setInteractive: (interactive: boolean) => Promise<void>
      publishVoiceSnapshot: (snapshot: OverlayVoiceSnapshot) => void
      onAction: (callback: (action: OverlayAction) => void) => () => void
      onShortcutStatus: (callback: (status: OverlayShortcutStatus) => void) => () => void
    }
    capture: {
      onSourcePickerRequest: (callback: (request: ScreenSourcePickerRequest) => void) => () => void
      resolveSourcePicker: (requestId: string, sourceId: string | null, includeSystemAudio?: boolean) => Promise<void>
    }
    studio: {
      nativeState: () => Promise<StudioNativeState>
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
      openRecordingsDirectory: () => Promise<void>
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
    getSettings() {
      return desktopWindowBridge()?.overlay.getSettings() ?? Promise.reject(new Error('APX Overlay is available in APX Desktop.'))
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
    publishVoiceSnapshot(snapshot: OverlayVoiceSnapshot) {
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
        sourceWidth: null, sourceHeight: null, recordingState: native.phase === 'starting' ? 'idle' : native.phase,
        activeRecordingId: native.id, activeElapsedSeconds: native.elapsed, activeCaptureMode: native.id ? 'full-session' : null,
        bytesWritten: 0, audioTrackCount: 0, canSaveReplay: false, microphoneActive: false,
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
    async startRecording(input: { gameId: GameId; playerId: string }, settings: StudioSettings, system: StudioSnapshot['system']) {
      if (settings.recordingBackend === 'native') {
        await desktopRecorder.releaseSource()
        return requireStudioDesktop().startNativeRecording()
      }
      const directory = settings.recordingsDirectory
      return desktopRecorder.startRecording(input, settings, system, directory
        ? (recording, chunks) => saveRecordingCopy(directory, recording, chunks) : undefined)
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
