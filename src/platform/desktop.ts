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
}
