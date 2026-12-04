import type { OverlayAction, OverlayDisplay, OverlaySettings, OverlaySettingsPatch, OverlayShortcutStatus, OverlayVoiceSnapshot } from '../overlay/types.ts'
import type { ScreenSourcePickerRequest } from '../live/types/screenShare.ts'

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
