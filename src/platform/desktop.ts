import type { OverlayAction, OverlayDisplay, OverlaySettings, OverlaySettingsPatch, OverlayShortcutStatus, OverlayVoiceSnapshot } from '../overlay/types.ts'
import type { ScreenSourcePickerRequest } from '../live/types/screenShare.ts'
import type { StudioSettings, StudioSnapshot } from '../studio/types.ts'
import type { GameId } from '../types/index.ts'
import { browserStudio } from '../studio/browserStudio.ts'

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
      resolveSourcePicker: (requestId: string, sourceId: string | null) => Promise<void>
    }
    studio: {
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
    resolveSourcePicker(requestId: string, sourceId: string | null) {
      return desktopWindowBridge()?.capture.resolveSourcePicker(requestId, sourceId) ?? Promise.reject(new Error('Desktop screen selection is not available in this browser.'))
    },
  },

  studio: {
    getSnapshot() {
      return desktopWindowBridge()?.studio.getSnapshot() ?? browserStudio.getSnapshot()
    },
    updateSettings(patch: Partial<StudioSettings>) {
      return desktopWindowBridge()?.studio.updateSettings(patch) ?? browserStudio.updateSettings(patch)
    },
    chooseRecordingsDirectory() {
      return desktopWindowBridge()?.studio.chooseRecordingsDirectory() ?? browserStudio.chooseRecordingsDirectory()
    },
    openRecordingsDirectory() {
      return desktopWindowBridge()?.studio.openRecordingsDirectory() ?? browserStudio.openRecordingsDirectory()
    },
    selectSource() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('Browser source selection is only available in APX Web.'))
        : browserStudio.selectSource()
    },
    getPreviewStream() {
      return desktopWindowBridge() ? null : browserStudio.getPreviewStream()
    },
    releaseSource() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('Native source control is not available in this build.'))
        : browserStudio.releaseSource()
    },
    setAudioGain(value: number) {
      if (desktopWindowBridge()) throw new Error('Native audio mixing is not available in this build.')
      browserStudio.setAudioGain(value)
    },
    getAudioLevel() {
      return desktopWindowBridge() ? null : browserStudio.getAudioLevel()
    },
    importVideo(file: File) {
      return desktopWindowBridge()
        ? Promise.reject(new Error('Video import is available in APX Web.'))
        : browserStudio.importVideo(file)
    },
    startRecording(input: { gameId: GameId; playerId: string }) {
      return desktopWindowBridge()
        ? Promise.reject(new Error('The native APX Desktop capture engine is not available in this build.'))
        : browserStudio.startRecording(input)
    },
    stopRecording() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('The native APX Desktop capture engine is not available in this build.'))
        : browserStudio.stopRecording()
    },
    pauseRecording() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('The native APX Desktop capture engine is not available in this build.'))
        : browserStudio.pauseRecording()
    },
    resumeRecording() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('The native APX Desktop capture engine is not available in this build.'))
        : browserStudio.resumeRecording()
    },
    markHighlight() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('The native APX Desktop capture engine is not available in this build.'))
        : browserStudio.markHighlight()
    },
    saveReplay() {
      return desktopWindowBridge()
        ? Promise.reject(new Error('The native APX Desktop replay engine is not available in this build.'))
        : browserStudio.saveReplay()
    },
    getRecordingBlob(id: string) {
      return desktopWindowBridge()
        ? Promise.reject(new Error('Local desktop recording playback is not available in this build.'))
        : browserStudio.getRecordingBlob(id)
    },
    deleteRecording(id: string) {
      return desktopWindowBridge()
        ? Promise.reject(new Error('Local desktop recording management is not available in this build.'))
        : browserStudio.deleteRecording(id)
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
function desktopWindowBridge() {
  return typeof window !== 'undefined' ? (window as DesktopWindow).apxDesktop : undefined
}
