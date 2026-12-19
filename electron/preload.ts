import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { OverlayAction, OverlayDisplay, OverlayLayoutDraft, OverlayPreviewSample, OverlayRuntimeSnapshot, OverlaySettings, OverlaySettingsPatch, OverlayShortcutStatus, OverlayVoiceSnapshot } from '../src/overlay/types.js'
import type { ScreenSourcePickerRequest } from '../src/live/types/screenShare.js'
import type { RigStorageBenchmarkResult, StudioAudioEndpoint, StudioEncoderVerification, StudioRigSnapshot, StudioSettings, StudioSnapshot } from '../src/studio/types.js'
import type { SceneArrangement } from '../src/studio/studioScenes.js'
import type { OfflineExportPlan } from '../src/studio/offlineExportPlan.js'
import type { OverlayEvent, QueuedOverlayEvent } from '../src/overlay/events.js'
import type { UpdatePreferences, UpdateStatus } from '../src/updates/types.js'

const removeListener = (channel: string, listener: (...args: unknown[]) => void) => {
  ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('apxDesktop', Object.freeze({
  getInfo: () => ipcRenderer.invoke('desktop:get-info') as Promise<{ version: string; platform: string }>,
  updates: Object.freeze({
    getStatus: () => ipcRenderer.invoke('updates:get-status') as Promise<UpdateStatus>,
    check: () => ipcRenderer.invoke('updates:check') as Promise<UpdateStatus>,
    download: () => ipcRenderer.invoke('updates:download') as Promise<UpdateStatus>,
    setPreferences: (preferences: UpdatePreferences) => ipcRenderer.invoke('updates:set-preferences', preferences) as Promise<UpdateStatus>,
    install: () => ipcRenderer.invoke('updates:install') as Promise<{ installed: boolean; workloads: UpdateStatus['workloads'] }>,
    onStatus: (callback: (status: UpdateStatus) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus) => callback(status)
      ipcRenderer.on('updates:status', listener)
      return () => ipcRenderer.removeListener('updates:status', listener)
    },
  }),
  setCaptionTheme: (theme: 'light' | 'dark') => ipcRenderer.send('desktop:caption-theme', theme),
  overlay: Object.freeze({
    captureShortcut: (active: boolean) => ipcRenderer.send('overlay:shortcut-capture', active),
    onCapturedShortcut: (callback: (accelerator: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, accelerator: string) => callback(accelerator)
      ipcRenderer.on('overlay:captured-shortcut', listener)
      return () => ipcRenderer.removeListener('overlay:captured-shortcut', listener)
    },
    getSettings: () => ipcRenderer.invoke('overlay:get-settings') as Promise<OverlaySettings>,
    getHistory: () => ipcRenderer.invoke('overlay:history') as Promise<QueuedOverlayEvent[]>,
    studioEvent: (event: OverlayEvent) => ipcRenderer.send('overlay:studio-event', event),
    setCompatibilityHighlightAvailable: (available: boolean) => ipcRenderer.send('overlay:compatibility-highlight-available', available),
    offerSocial: (category: string, id: string) => ipcRenderer.invoke('overlay:social-delivery', category, id) as Promise<boolean>,
    onCritical: (callback: (event: OverlayEvent) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, value: OverlayEvent) => callback(value)
      ipcRenderer.on('overlay:critical', listener)
      return () => removeListener('overlay:critical', listener as (...args: unknown[]) => void)
    },
    getDisplays: () => ipcRenderer.invoke('overlay:get-displays') as Promise<OverlayDisplay[]>,
    getShortcutStatuses: () => ipcRenderer.invoke('overlay:get-shortcut-status') as Promise<OverlayShortcutStatus>,
    updateSettings: (patch: OverlaySettingsPatch) => ipcRenderer.invoke('overlay:update-settings', patch) as Promise<{ settings: OverlaySettings; shortcuts: OverlayShortcutStatus }>,
    setVisible: (visible: boolean) => ipcRenderer.invoke('overlay:set-visible', visible) as Promise<void>,
    setInteractive: (interactive: boolean) => ipcRenderer.invoke('overlay:set-interactive', interactive) as Promise<void>,
    setLayoutPreview: (sample: OverlayPreviewSample | null) => ipcRenderer.send('overlay:layout-preview', sample),
    updateLayoutPreview: (patch: Partial<OverlayLayoutDraft>) => ipcRenderer.send('overlay:layout-draft', patch),
    getSnapshot: () => ipcRenderer.invoke('overlay:get-snapshot') as Promise<OverlayRuntimeSnapshot>,
    publishVoiceSnapshot: (snapshot: OverlayVoiceSnapshot) => ipcRenderer.send('overlay:publish-voice', snapshot),
    onAction: (callback: (action: OverlayAction) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, value: { action?: OverlayAction }) => {
        if (value?.action === 'toggle-microphone' || value?.action === 'toggle-deafen' || value?.action === 'leave-voice' || value?.action === 'mark-highlight' || value?.action === 'save-replay') callback(value.action)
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
    setNextStudioLayerCapture: () => ipcRenderer.send('capture:next-studio-layer'),
    clearNextStudioLayerCapture: () => ipcRenderer.send('capture:clear-next-studio-layer'),
    onSourcePickerRequest: (callback: (request: ScreenSourcePickerRequest) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, request: ScreenSourcePickerRequest) => callback(request)
      ipcRenderer.on('capture:source-picker-request', listener)
      return () => removeListener('capture:source-picker-request', listener as (...args: unknown[]) => void)
    },
    resolveSourcePicker: (requestId: string, sourceId: string | null, includeSystemAudio?: boolean) => ipcRenderer.invoke('capture:resolve-source-picker', { requestId, sourceId, includeSystemAudio }) as Promise<void>,
  }),
  studio: Object.freeze({
    getRig: (force?: boolean) => ipcRenderer.invoke('studio:get-rig', force) as Promise<StudioRigSnapshot>,
    sessionPreferences:()=>ipcRenderer.invoke('library:session-preferences'),
    gamingHistory:(command:import('../src/library/gaming.ts').Command)=>ipcRenderer.invoke('library:history',command),
    onGamingHistory:(callback:(id?:string)=>void)=>{
      const listener=(_event:Electron.IpcRendererEvent,id?:string)=>callback(id)
      ipcRenderer.on('library:history-changed',listener)
      return ()=>ipcRenderer.removeListener('library:history-changed',listener)
    },
    showInstallation:(id:string)=>ipcRenderer.invoke('library:show-installation',id),
    launchGame: (command:import('../src/library/launch.ts').LaunchRequest)=>ipcRenderer.invoke('library:request',command),
    onGameActivity: (cb:(history:import('../src/library/launch.ts').Activity[])=>void)=>{
      const listener=(_event:Electron.IpcRendererEvent,history:import('../src/library/launch.ts').Activity[])=>cb(history)
      ipcRenderer.on('library:activity',listener)
      return ()=>ipcRenderer.removeListener('library:activity',listener)
    },
    onDiscoveryBatch:(callback:(games:import('../src/rig/installedGames.js').InstalledRigGame[])=>void)=>{
      const notify=(_event:Electron.IpcRendererEvent,games:import('../src/rig/installedGames.js').InstalledRigGame[])=>callback(games)
      ipcRenderer.on('studio:discovery-batch',notify)
      return ()=>ipcRenderer.removeListener('studio:discovery-batch',notify)
    },
    onDiscoveryHint:(callback:()=>void)=>{
      const notify=()=>callback()
      ipcRenderer.on('studio:discovery-hint',notify)
      return ()=>ipcRenderer.removeListener('studio:discovery-hint',notify)
    },
    discoverySettings:()=>ipcRenderer.invoke('studio:discovery-settings'),
    getRigInstalledGames: (provider?:string) => ipcRenderer.invoke('studio:rig-installed-games',provider) as Promise<import('../src/rig/installedGames.js').RigGameDiscoveryResult>,
    deepScanRigGameFolder: () => ipcRenderer.invoke('studio:rig-game-deep-scan') as Promise<import('../src/rig/installedGames.js').InstalledRigGame[]>,
    cancelRigGameDeepScan: () => ipcRenderer.invoke('studio:rig-game-deep-scan-cancel') as Promise<void>,
    onRigGameScanProgress: (callback: (progress:{directories:number;maximum:number;candidates:number;current:string;paused:boolean})=>void) => { const listener=(_event:Electron.IpcRendererEvent,progress:{directories:number;maximum:number;candidates:number;current:string;paused:boolean})=>callback(progress);ipcRenderer.on('studio:rig-game-scan-progress',listener);return()=>ipcRenderer.removeListener('studio:rig-game-scan-progress',listener) },
    pauseRigGameDeepScan: () => ipcRenderer.invoke('studio:rig-game-deep-scan-pause') as Promise<void>,
    resumeRigGameDeepScan: () => ipcRenderer.invoke('studio:rig-game-deep-scan-resume') as Promise<void>,
    scanConfiguredRigGameLocations: () => ipcRenderer.invoke('studio:rig-game-scan-configured') as Promise<import('../src/rig/installedGames.js').InstalledRigGame[]>,
    pickRigGameExecutables: () => ipcRenderer.invoke('studio:rig-game-pick-executables') as Promise<{path:string;name:string}[]>,
    validateDroppedRigGameExecutables: (files:File[]) => ipcRenderer.invoke('studio:rig-game-validate-drop',files.slice(0,20).map(file=>webUtils.getPathForFile(file))) as Promise<{path:string;name:string}[]>,
    pickRigGameFolder: () => ipcRenderer.invoke('studio:rig-game-pick-folder') as Promise<string|null>,
    pickRigGameFolders: () => ipcRenderer.invoke('studio:rig-game-pick-folders') as Promise<string[]>,
    pickRigGameShortcut: () => ipcRenderer.invoke('studio:rig-game-pick-shortcut') as Promise<{path:string;name:string}|null>,
    pickRigGameArtwork: () => ipcRenderer.invoke('studio:rig-game-pick-artwork') as Promise<string|null>,
    lab: (cmd:import('../src/rig/lab.js').LabCommand)=>ipcRenderer.invoke('studio:lab',cmd) as Promise<void>,
    labState: ()=>ipcRenderer.invoke('studio:lab-state') as Promise<import('../src/rig/lab.js').LabState>,
    drivers:(cmd:import('../src/rig/drivers.ts').Command)=>ipcRenderer.invoke('studio:drivers',cmd),
    stability:(cmd:import('../src/rig/stability.ts').Command)=>ipcRenderer.invoke('studio:stability',cmd),
    tuning:(cmd:import('../src/rig/tuning.ts').Command)=>ipcRenderer.invoke('studio:tuning',cmd),
    optimizationCenter:(cmd:import('../src/rig/center.ts').CenterCommand)=>ipcRenderer.invoke('studio:optimization-center',cmd),
    engineControl:(command:import('../src/rig/decision.ts').EngineCommand)=>ipcRenderer.invoke('studio:rig-engine-control',command),
    receipts:(command?:{remove:string}|{keep:number})=>ipcRenderer.invoke('studio:rig-receipts',command),
    getRigOptimizationMemory: () => ipcRenderer.invoke('studio:rig-optimization-memory') as Promise<import('../src/rig/optimizationMemory.js').OptimizationMemorySnapshot>,
    removeRigOptimizationMemory: (id: string) => ipcRenderer.invoke('studio:rig-optimization-memory-remove', id) as Promise<import('../src/rig/optimizationMemory.js').OptimizationMemorySnapshot>,
    clearRigOptimizationMemory: () => ipcRenderer.invoke('studio:rig-optimization-memory-clear') as Promise<import('../src/rig/optimizationMemory.js').OptimizationMemorySnapshot>,
    activateRigGameBoost: (profileId: string) => ipcRenderer.invoke('studio:rig-game-boost-activate', profileId) as Promise<import('../src/rig/gameBoost.js').RigGameSession | null>,
    stopRigGameBoost: (profileId: string) => ipcRenderer.invoke('studio:rig-game-boost-stop', profileId) as Promise<import('../src/rig/gameBoost.js').RigGameSession | null>,
    scanSystemConfiguration: () => ipcRenderer.invoke('studio:scan-system-configuration') as Promise<import('../src/rig/systemAudit.js').SystemConfigurationSnapshot>,
    applyRigPowerPlan: (planGuid: string) => ipcRenderer.invoke('studio:rig-apply-power-plan', planGuid) as Promise<import('../src/rig/optimizationActions.js').OptimizationTransaction | null>,
    restoreRigPowerPlan: (transactionId: string) => ipcRenderer.invoke('studio:rig-restore-power-plan', transactionId) as Promise<import('../src/rig/optimizationActions.js').OptimizationTransaction | null>,
    getRigOptimizationActions: () => ipcRenderer.invoke('studio:rig-optimization-actions') as Promise<ReturnType<import('../src/rig/optimizationActions.js').OptimizationActionService<unknown>['list']>>,
    getRigOptimizationHistory: () => ipcRenderer.invoke('studio:rig-optimization-history') as Promise<import('../src/rig/optimizationActions.js').OptimizationTransaction[]>,
    getRigStartupEntries: () => ipcRenderer.invoke('studio:rig-startup-entries') as Promise<import('../src/rig/startup.js').RigStartupEntry[]>,
    changeRigStartup: (name: string, enabled: boolean) => ipcRenderer.invoke('studio:rig-startup-change', name, enabled) as Promise<import('../src/rig/optimizationActions.js').OptimizationTransaction | null>,
    restoreRigStartup: (transactionId: string) => ipcRenderer.invoke('studio:rig-startup-restore', transactionId) as Promise<import('../src/rig/optimizationActions.js').OptimizationTransaction | null>,
    resourceActivity:(owner:string,state:string)=>ipcRenderer.send('resource:activity',owner,state),
    resourceRoute:(name:string)=>ipcRenderer.invoke('resource:route',name),
    resourceMonitor:(active:boolean,prefs?:unknown)=>ipcRenderer.invoke('resource:monitor',active,prefs),
    onResourcePolicy:(fn:(p:import('../src/rig/resources.ts').Policy)=>void)=>{
     const listener=(_:unknown,p:import('../src/rig/resources.ts').Policy)=>fn(p)
     ipcRenderer.on('resource:policy',listener)
     return ()=>{ipcRenderer.removeListener('resource:policy',listener)}
    },
    setRigMonitoring: (active: boolean) => ipcRenderer.invoke('studio:rig-monitoring', active) as Promise<void>,
    setRigProcessMonitoring: (active: boolean) => ipcRenderer.invoke('studio:rig-process-monitoring', active) as Promise<void>,
    runStorageBenchmark: (sizeMb: 16 | 32 | 64 | 128) => ipcRenderer.invoke('studio:storage-benchmark', sizeMb) as Promise<RigStorageBenchmarkResult | null>,
    cancelStorageBenchmark: () => ipcRenderer.send('studio:storage-benchmark-cancel'),
    audioEndpoints: (refresh?: boolean) => ipcRenderer.invoke('studio:audio-endpoints', refresh) as Promise<StudioAudioEndpoint[] | undefined>,
    calibrateEncoder: () => ipcRenderer.invoke('studio:calibrate-encoder') as Promise<StudioEncoderVerification>,
    cancelCalibration: () => ipcRenderer.send('studio:cancel-calibration'),
    applyRecommendedProfile: () => ipcRenderer.invoke('studio:apply-recommended-profile') as Promise<StudioSettings>,
    restorePreviousConfiguration: () => ipcRenderer.invoke('studio:restore-configuration') as Promise<StudioSettings>,
    audioStreams: (id: string) => ipcRenderer.invoke('studio:audio-streams', id),
    waveform: (id: string, start: number, duration: number, peaks: number, stream = 0) =>
      ipcRenderer.invoke('studio:waveform', id, start, duration, peaks, stream),
    nativeState: () => ipcRenderer.invoke('studio:native-state'),
    nativeStatus: () => ipcRenderer.invoke('studio:native-status'),
    nativePreviewFrame: (quality: string) => ipcRenderer.invoke('studio:native-preview-frame', quality),
    pauseNativeRecording: (paused: boolean) => ipcRenderer.invoke('studio:native-pause', paused),
    markNativeHighlight: () => ipcRenderer.invoke('studio:native-highlight'),
    saveNativeReplay: () => ipcRenderer.invoke('studio:native-replay'),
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
    getSceneArrangement: () => ipcRenderer.invoke('studio:get-scenes') as Promise<SceneArrangement | null>,
    updateSceneArrangement: (arrangement: SceneArrangement) => ipcRenderer.invoke('studio:update-scenes', arrangement) as Promise<SceneArrangement>,
    updateSettings: (patch: Partial<StudioSettings>) => ipcRenderer.invoke('studio:update-settings', patch) as Promise<StudioSettings>,
    chooseRecordingsDirectory: () => ipcRenderer.invoke('studio:choose-recordings-directory') as Promise<StudioSettings | null>,
    checkCompatibilityStorage: () => ipcRenderer.invoke('studio:check-compatibility-storage') as Promise<void>,
    openRecordingsDirectory: () => ipcRenderer.invoke('studio:open-recordings-directory') as Promise<void>,
    revealLocalRecording: (id: string) => ipcRenderer.invoke('studio:reveal-local-recording', id) as Promise<void>,
  }),
}))

export type ApxDesktopBridge = {
  getInfo: () => Promise<{ version: string; platform: string }>
  updates: {
    getStatus: () => Promise<UpdateStatus>
    check: () => Promise<UpdateStatus>
    download: () => Promise<UpdateStatus>
    setPreferences: (preferences: UpdatePreferences) => Promise<UpdateStatus>
    install: () => Promise<{ installed: boolean; workloads: UpdateStatus['workloads'] }>
    onStatus: (callback: (status: UpdateStatus) => void) => () => void
  }
  setCaptionTheme: (theme: 'light' | 'dark') => void
  overlay: {
    getSettings: () => Promise<OverlaySettings>
    getHistory: () => Promise<QueuedOverlayEvent[]>
    studioEvent: (event: OverlayEvent) => void
    setCompatibilityHighlightAvailable: (available: boolean) => void
    offerSocial: (category: string, id: string) => Promise<boolean>
    onCritical: (callback: (event: OverlayEvent) => void) => () => void
    getDisplays: () => Promise<OverlayDisplay[]>
    getShortcutStatuses: () => Promise<OverlayShortcutStatus>
    updateSettings: (patch: OverlaySettingsPatch) => Promise<{ settings: OverlaySettings; shortcuts: OverlayShortcutStatus }>
    setVisible: (visible: boolean) => Promise<void>
    setInteractive: (interactive: boolean) => Promise<void>
    setLayoutPreview: (sample: OverlayPreviewSample | null) => void
    updateLayoutPreview: (patch: Partial<OverlayLayoutDraft>) => void
    getSnapshot: () => Promise<OverlayRuntimeSnapshot>
    publishVoiceSnapshot: (snapshot: OverlayVoiceSnapshot) => void
    onAction: (callback: (action: OverlayAction) => void) => () => void
    onShortcutStatus: (callback: (status: OverlayShortcutStatus) => void) => () => void
  }
  capture: {
    setNextStudioLayerCapture: () => void
    clearNextStudioLayerCapture: () => void
    onSourcePickerRequest: (callback: (request: ScreenSourcePickerRequest) => void) => () => void
    resolveSourcePicker: (requestId: string, sourceId: string | null, includeSystemAudio?: boolean) => Promise<void>
  }
  studio: {
    nativePreviewAvailable: () => Promise<boolean>
    startNativePreview: () => Promise<boolean>
    stopNativePreview: () => Promise<{ destination: string; counters: string; interrupted: boolean } | null>
    registerLocalMedia: (file: File) => Promise<{ id: string; mimeType: string }>
    getSnapshot: () => Promise<StudioSnapshot>
    getSceneArrangement: () => Promise<SceneArrangement | null>
    updateSceneArrangement: (arrangement: SceneArrangement) => Promise<SceneArrangement>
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
