import { contextBridge, ipcRenderer } from 'electron'
import type { OverlayAction, OverlayRuntimeSnapshot } from '../src/overlay/types.js'

const isAction = (value: unknown): value is OverlayAction => value === 'toggle-microphone' || value === 'toggle-deafen' ||
  value === 'leave-voice' || value === 'mark-highlight'

contextBridge.exposeInMainWorld('apxOverlay', Object.freeze({
  getSnapshot: () => ipcRenderer.invoke('overlay:get-snapshot') as Promise<OverlayRuntimeSnapshot>,
  subscribe: (callback: (snapshot: OverlayRuntimeSnapshot) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, value: OverlayRuntimeSnapshot) => callback(value)
    ipcRenderer.on('overlay:snapshot', listener)
    return () => ipcRenderer.removeListener('overlay:snapshot', listener)
  },
  requestAction: (action: OverlayAction) => {
    if (isAction(action)) ipcRenderer.send('overlay:request-action', { action })
  },
  hide: () => ipcRenderer.send('overlay:hide'),
  exitInteractive: () => ipcRenderer.send('overlay:exit-interactive'),
}))

declare global {
  interface Window {
    apxOverlay?: {
      getSnapshot: () => Promise<OverlayRuntimeSnapshot>
      subscribe: (callback: (snapshot: OverlayRuntimeSnapshot) => void) => () => void
      requestAction: (action: OverlayAction) => void
      hide: () => void
      exitInteractive: () => void
    }
  }
}
