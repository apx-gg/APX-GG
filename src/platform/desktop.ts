/**
 * Desktop shell boundary.
 *
 * The interface runs in the browser today. When Electron is added, this file
 * is the only module that should talk to a preload bridge for capture,
 * window controls, or local files. Components call these functions and
 * render the result. They should not import Electron themselves.
 */

export type DesktopResult = {
  ok: false
  reason: 'not-connected'
  message: string
}

export type ActivityListener = () => void

export type ActivitySubscription = (listener: ActivityListener) => () => void

export const desktopBridge = {
  isAvailable: false,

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
