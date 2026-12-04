import { contextBridge, ipcRenderer } from 'electron'
import type { OverlayAction, OverlayDisplay, OverlayRuntimeSnapshot, OverlaySettings, OverlaySettingsPatch, OverlayShortcutStatus, OverlayVoiceSnapshot } from '../src/overlay/types.js'
import type { ScreenSourcePickerRequest } from '../src/live/types/screenShare.js'

const removeListener = (channel: string, listener: (...args: unknown[]) => void) => {
  ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('apxDesktop', Object.freeze({
  getInfo: () => ipcRenderer.invoke('desktop:get-info') as Promise<{ version: string; platform: string }>,
  overlay: Object.freeze({
    getSettings: () => ipcRenderer.invoke('overlay:get-settings') as Promise<OverlaySettings>,
    getDisplays: () => ipcRenderer.invoke('overlay:get-displays') as Promise<OverlayDisplay[]>,
    getShortcutStatuses: () => ipcRenderer.invoke('overlay:get-shortcut-status') as Promise<OverlayShortcutStatus>,
    updateSettings: (patch: OverlaySettingsPatch) => ipcRenderer.invoke('overlay:update-settings', patch) as Promise<{ settings: OverlaySettings; shortcuts: OverlayShortcutStatus }>,
    setVisible: (visible: boolean) => ipcRenderer.invoke('overlay:set-visible', visible) as Promise<void>,
    setInteractive: (interactive: boolean) => ipcRenderer.invoke('overlay:set-interactive', interactive) as Promise<void>,
    getSnapshot: () => ipcRenderer.invoke('overlay:get-snapshot') as Promise<OverlayRuntimeSnapshot>,
    publishVoiceSnapshot: (snapshot: OverlayVoiceSnapshot) => ipcRenderer.send('overlay:publish-voice', snapshot),
    onAction: (callback: (action: OverlayAction) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, value: { action?: OverlayAction }) => {
        if (value?.action === 'toggle-microphone' || value?.action === 'toggle-deafen' || value?.action === 'leave-voice') callback(value.action)
      }
      ipcRenderer.on('overlay:action', listener)
      return () => removeListener('overlay:action', listener as (...args: unknown[]) => void)
    },
    onShortcutStatus: (callback: (status: OverlayShortcutStatus) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, value: OverlayShortcutStatus) => callback(value)
      ipcRenderer.on('overlay:shortcut-status', listener)
      return () => removeListener('overlay:shortcut-status', listener as (...args: unknown[]) => void)
    },
  }),
  capture: Object.freeze({
    onSourcePickerRequest: (callback: (request: ScreenSourcePickerRequest) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, request: ScreenSourcePickerRequest) => callback(request)
      ipcRenderer.on('capture:source-picker-request', listener)
      return () => removeListener('capture:source-picker-request', listener as (...args: unknown[]) => void)
    },
    resolveSourcePicker: (requestId: string, sourceId: string | null) => ipcRenderer.invoke('capture:resolve-source-picker', { requestId, sourceId }) as Promise<void>,
  }),
}))

export type ApxDesktopBridge = {
  getInfo: () => Promise<{ version: string; platform: string }>
  overlay: {
    getSettings: () => Promise<OverlaySettings>
    getDisplays: () => Promise<OverlayDisplay[]>
    getShortcutStatuses: () => Promise<OverlayShortcutStatus>
    updateSettings: (patch: OverlaySettingsPatch) => Promise<{ settings: OverlaySettings; shortcuts: OverlayShortcutStatus }>
    setVisible: (visible: boolean) => Promise<void>
    setInteractive: (interactive: boolean) => Promise<void>
    getSnapshot: () => Promise<OverlayRuntimeSnapshot>
    publishVoiceSnapshot: (snapshot: OverlayVoiceSnapshot) => void
    onAction: (callback: (action: OverlayAction) => void) => () => void
    onShortcutStatus: (callback: (status: OverlayShortcutStatus) => void) => () => void
  }
  capture: {
    onSourcePickerRequest: (callback: (request: ScreenSourcePickerRequest) => void) => () => void
    resolveSourcePicker: (requestId: string, sourceId: string | null) => Promise<void>
  }
}

declare global {
  interface Window {
    apxDesktop?: ApxDesktopBridge
  }
}
