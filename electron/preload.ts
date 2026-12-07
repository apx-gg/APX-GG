import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { OverlayAction, OverlayDisplay, OverlayRuntimeSnapshot, OverlaySettings, OverlaySettingsPatch, OverlayShortcutStatus, OverlayVoiceSnapshot } from '../src/overlay/types.js'
import type { ScreenSourcePickerRequest } from '../src/live/types/screenShare.js'
import type { StudioSettings, StudioSnapshot } from '../src/studio/types.js'
import type { OfflineExportPlan } from '../src/studio/offlineExportPlan.js'

const removeListener = (channel: string, listener: (...args: unknown[]) => void) => {
  ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('apxDesktop', Object.freeze({
  getInfo: () => ipcRenderer.invoke('desktop:get-info') as Promise<{ version: string; platform: string }>,
  setCaptionTheme: (theme: 'light' | 'dark') => ipcRenderer.send('desktop:caption-theme', theme),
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
    resolveSourcePicker: (requestId: string, sourceId: string | null, includeSystemAudio?: boolean) => ipcRenderer.invoke('capture:resolve-source-picker', { requestId, sourceId, includeSystemAudio }) as Promise<void>,
  }),
  studio: Object.freeze({
    nativeState: () => ipcRenderer.invoke('studio:native-state'),
    selectNativeSource: () => ipcRenderer.invoke('studio:native-select'),
    releaseNativeSource: () => ipcRenderer.invoke('studio:native-release'),
    startNativeRecording: () => ipcRenderer.invoke('studio:native-start'),
    nativePreviewAvailable: () => ipcRenderer.invoke('studio:native-preview-available') as Promise<boolean>,
    startNativePreview: () => ipcRenderer.invoke('studio:native-preview-start') as Promise<boolean>,
    stopNativePreview: () => ipcRenderer.invoke('studio:native-preview-stop') as Promise<{ destination: string; counters: string; interrupted: boolean } | null>,
    findLegacyVideoSource: (assetId: string, name: string, size: number, modified: number) => ipcRenderer.invoke('studio:legacy-video-source', assetId, name, size, modified) as Promise<{ id: string; mimeType: string; verified: boolean } | null>,
    rememberLegacyVideoSource: (assetId: string, name: string, size: number, modified: number, localId: string) => ipcRenderer.invoke('studio:remember-legacy-video-source', assetId, name, size, modified, localId) as Promise<void>,
    offlineExportAvailable: () => ipcRenderer.invoke('studio:export-offline-available') as Promise<boolean>,
    renderOfflineExport: (id: string, plan: OfflineExportPlan, titles: Uint8Array[]) => ipcRenderer.invoke('studio:export-offline-render', id, plan, titles) as Promise<boolean>,
    finalizeMp4Export: (id: string) => ipcRenderer.invoke('studio:export-finalize-mp4', id) as Promise<void>,
    offlineExportProgress: (id: string) => ipcRenderer.invoke('studio:export-offline-progress', id) as Promise<{ frames: number; elapsed: number; encoder: string; cudaDecode: boolean; gpuResident: boolean } | null>,
    exportFolder: (current: string, pick: boolean) => ipcRenderer.invoke('studio:export-folder', current, pick) as Promise<string | null>,
    planExport: (folder: string, name: string, bytes: number, increment: boolean, replace: boolean) => ipcRenderer.invoke('studio:export-plan', folder, name, bytes, increment, replace) as Promise<string>,
    startExport: (destination: string, format: 'mp4' | 'webm', bytes: number, replace: boolean) => ipcRenderer.invoke('studio:export-start', destination, format, bytes, replace) as Promise<string | null>,
    writeExport: (id: string, bytes: Uint8Array) => ipcRenderer.invoke('studio:export-write', id, bytes) as Promise<void>,
    sealExport: (id: string, indexWebm: boolean) => ipcRenderer.invoke('studio:export-seal', id, indexWebm) as Promise<number>,
    publishExport: (id: string, notify: boolean, openFolder: boolean, sound: boolean) => ipcRenderer.invoke('studio:export-publish', id, notify, openFolder, sound) as Promise<void>,
    abortExport: (id: string) => ipcRenderer.invoke('studio:export-abort', id) as Promise<void>,
    exportAction: (id: string, action: 'play' | 'folder') => ipcRenderer.invoke('studio:export-action', id, action) as Promise<void>,
    notifyExportFailed: () => ipcRenderer.invoke('studio:export-failed') as Promise<void>,
    registerLocalMedia: (file: File) => ipcRenderer.invoke('studio:register-local-media', webUtils.getPathForFile(file)) as Promise<{ id: string; mimeType: string }>,
    getSnapshot: () => ipcRenderer.invoke('studio:get-snapshot') as Promise<StudioSnapshot>,
    updateSettings: (patch: Partial<StudioSettings>) => ipcRenderer.invoke('studio:update-settings', patch) as Promise<StudioSettings>,
    chooseRecordingsDirectory: () => ipcRenderer.invoke('studio:choose-recordings-directory') as Promise<StudioSettings | null>,
    openRecordingsDirectory: () => ipcRenderer.invoke('studio:open-recordings-directory') as Promise<void>,
  }),
}))

export type ApxDesktopBridge = {
  getInfo: () => Promise<{ version: string; platform: string }>
  setCaptionTheme: (theme: 'light' | 'dark') => void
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
    resolveSourcePicker: (requestId: string, sourceId: string | null, includeSystemAudio?: boolean) => Promise<void>
  }
  studio: {
    nativePreviewAvailable: () => Promise<boolean>
    startNativePreview: () => Promise<boolean>
    stopNativePreview: () => Promise<{ destination: string; counters: string; interrupted: boolean } | null>
    registerLocalMedia: (file: File) => Promise<{ id: string; mimeType: string }>
    getSnapshot: () => Promise<StudioSnapshot>
    updateSettings: (patch: Partial<StudioSettings>) => Promise<StudioSettings>
    chooseRecordingsDirectory: () => Promise<StudioSettings | null>
    openRecordingsDirectory: () => Promise<void>
  }
}

declare global {
  interface Window {
    apxDesktop?: ApxDesktopBridge
  }
}
