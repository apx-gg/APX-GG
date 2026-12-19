import {LeasePool} from '../../src/rig/resources.ts'
import { createHash } from 'node:crypto'
import { access, lstat, mkdtemp, readdir, rmdir, statfs } from 'node:fs/promises'
import path from 'node:path'
import { app, dialog, shell, type BrowserWindow } from 'electron'
import { DEFAULT_STUDIO_SETTINGS, STUDIO_OUTPUT_CODECS, STUDIO_OUTPUT_HEIGHTS, STUDIO_REPLAY_DURATIONS, type StudioCapturePreference, type StudioFoundation, type StudioOutput, type StudioPerformancePreference, type StudioRecordingFile, type StudioSettings, type StudioSnapshot } from '../../src/studio/types.js'
import { normalizeGameEventPreferences } from '../../src/studio/gameEvents.js'
import { StudioHardware } from './StudioHardware.js'
import type { StudioConfigurationChange, StudioRigConfiguration } from '../../src/studio/types.js'
import { decodeSceneArrangement, encodeSceneArrangement } from '../../src/studio/studioScenePersistence.js'
import type { SceneArrangement } from '../../src/studio/studioScenes.js'
import { readRecoverableJson, writeRecoverableJson } from './studioConfigFile.js'
import { normalizeRigDashboardPreferences, validateRigDashboardPreferencePatch } from '../../src/rig/dashboard.js'
import { RigSystemAudit } from './RigSystemAudit.js'
import { normalizeRigGameProfiles, validateRigGameProfilesPatch } from '../../src/rig/gameProfiles.js'
import { normalizeRigGameDiscoverySettings, validateRigGameDiscoverySettings } from '../../src/rig/gameDiscoverySettings.js'

const videoExtensions = new Set(['.mkv', '.mp4', '.mov', '.webm', '.m4v'])
const foundationValues = new Set<StudioFoundation>(['simple', 'custom', 'advanced'])
const performanceValues = new Set<StudioPerformancePreference>(['gameplay-first', 'balanced', 'quality-first'])
const captureValues = new Set<StudioCapturePreference>(['full-session', 'moments', 'both'])
const maxLibraryFiles = 500
const highlightEdges = { highlightBeforeSeconds: 0, highlightAfterSeconds: 0.1 } as const
type HighlightEdge = keyof typeof highlightEdges

function isHighlightLength(edge: HighlightEdge, value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= highlightEdges[edge] && value <= 300
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function isEndpoint(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && !/[\u0000-\u001f\u007f]/.test(value)
}

function isStudioOutput(value: unknown): value is StudioOutput {
  return isRecord(value) && STUDIO_OUTPUT_HEIGHTS.some((height) => height === value.height)
    && (value.frameRate === 30 || value.frameRate === 60)
    && typeof value.bitrateMbps === 'number' && Number.isInteger(value.bitrateMbps)
    && value.bitrateMbps >= 4 && value.bitrateMbps <= 80
    && STUDIO_OUTPUT_CODECS.some((codec) => codec === value.codec)
    && Object.keys(value).length === 4
}

function normalizeSettings(input: unknown): StudioSettings {
  if (!isRecord(input)) return structuredClone(DEFAULT_STUDIO_SETTINGS)
  const allowedDurations = new Set<number>(STUDIO_REPLAY_DURATIONS)
  return {
    schemaVersion: 1,
    onboardingComplete: input.onboardingComplete === true,
    onboardingStep: Number.isInteger(input.onboardingStep) ? Math.max(0, Math.min(7, Number(input.onboardingStep))) : 0,
    foundation: foundationValues.has(input.foundation as StudioFoundation) ? input.foundation as StudioFoundation : null,
    performancePreference: performanceValues.has(input.performancePreference as StudioPerformancePreference)
      ? input.performancePreference as StudioPerformancePreference : null,
    capturePreference: captureValues.has(input.capturePreference as StudioCapturePreference)
      ? input.capturePreference as StudioCapturePreference : null,
    replayDurationSeconds: allowedDurations.has(Number(input.replayDurationSeconds)) ? Number(input.replayDurationSeconds) : 60,
    highlightBeforeSeconds: isHighlightLength('highlightBeforeSeconds', input.highlightBeforeSeconds) ? input.highlightBeforeSeconds : DEFAULT_STUDIO_SETTINGS.highlightBeforeSeconds,
    highlightAfterSeconds: isHighlightLength('highlightAfterSeconds', input.highlightAfterSeconds) ? input.highlightAfterSeconds : DEFAULT_STUDIO_SETTINGS.highlightAfterSeconds,
    gameEventPreferences: normalizeGameEventPreferences(input.gameEventPreferences),
    recordingsDirectory: typeof input.recordingsDirectory === 'string' && input.recordingsDirectory.length <= 1024
      ? path.resolve(input.recordingsDirectory) : null,
    output: isStudioOutput(input.output) ? input.output : null,
    recordingBackend: input.recordingBackend === 'native' || input.recordingBackend === 'chromium' ? input.recordingBackend : 'auto',
    nativeAudio: input.nativeAudio === 'system' || input.nativeAudio === 'mic' || input.nativeAudio === 'system+mic' ? input.nativeAudio : 'none',
    nativeInputDevice: isEndpoint(input.nativeInputDevice) ? input.nativeInputDevice : null,
    nativeOutputDevice: isEndpoint(input.nativeOutputDevice) ? input.nativeOutputDevice : null,
    nativeRemux: input.nativeRemux === true,
    gameplayMode: input.gameplayMode === true,
    ...normalizeRigDashboardPreferences(input),
    rigGameProfiles: normalizeRigGameProfiles(input.rigGameProfiles),
    rigGameDiscovery: normalizeRigGameDiscoverySettings(input.rigGameDiscovery),
  }
}

function rigConfiguration(settings: StudioSettings): StudioRigConfiguration {
  return { performancePreference: settings.performancePreference, output: settings.output, gameplayMode: settings.gameplayMode }
}

export class StudioManager {
  private readonly hardware = new StudioHardware()
  private readonly systemAudit = new RigSystemAudit()

  onHardwareInventoryRefresh(listener:(system:ReturnType<StudioHardware['systemInfo']>)=>void){return this.hardware.onInventoryRefresh(listener)}
  async refreshHardwareInventory(){await this.hardware.refresh(true);return this.hardware.systemInfo()}

  async getRigSnapshot(force = false) {
    await this.loadSettings()
    const [storage] = await Promise.all([this.getStorageInfo(), this.hardware.refresh(force)])
    const system = this.hardware.systemInfo()
    return { system, resourceHistory: this.hardware.history(), storage, settings: structuredClone(this.settings),
      configurationHistory: structuredClone(this.configurationHistory) }
  }

  async scanSystemConfiguration() {
    const [rig] = await Promise.all([this.getRigSnapshot()])
    const latest = rig.resourceHistory.at(-1)
    return this.systemAudit.scan(rig.system.displays.map(display => ({ label: display.label, width: display.width, height: display.height,
      refreshRate: display.refreshRate, primary: display.primary })), rig.system.appMemoryBytes ?? null, rig.system.appCpuPercent ?? null,
    { read: latest?.diskReadBytesPerSecond ?? null, write: latest?.diskWriteBytesPerSecond ?? null, active: latest?.diskActivePercent ?? null })
  }

  private readonly telemetryOwners=new LeasePool(()=>this.hardware.setRigMonitoringActive(true),()=>this.hardware.setRigMonitoringActive(false))
  policy?:()=>import('../../src/rig/resources.ts').Report
  tuningInventory(){return this.hardware.systemInfo()}
  resourceInterval(){
    const [a,b]=this.hardware.history(2)
    return a&&b?b.at-a.at:undefined
  }
  latestResource(){return this.hardware.latest()}
  resourceProcesses(){return this.hardware.processes}
  resourceView(){
    this.hardware.systemInfo()
    return this.hardware.history(125)
  }
  monitoring(owner:string){return this.telemetryOwners.has(owner)}
  monitor(owner:string,on:boolean){this.telemetryOwners.set(owner,on)}
  private rigRelease?:ReturnType<typeof setTimeout>
  shutdownMonitoring(){
    clearTimeout(this.rigRelease)
    this.telemetryOwners.clear()
  }
  sampleBoost(active:boolean,owner='Game Boost'){
    this.monitor(owner,active)
    if (!active) return
    const system=this.hardware.systemInfo()
    if(!system.hardwareInventoryReadAt)void this.hardware.refresh().catch(()=>{})
    const history=this.hardware.history(31)
    if(history.length&&this.policy)history[history.length-1]={...history.at(-1)!,management:this.policy()}
    return { machine:{cpu:system.cpuModel,memory:system.memoryTotalBytes,gpu:system.gpuAdapters?.map(g=>[g.name,g.driver].filter(Boolean).join(' · ')),
      displays:system.displays.map(d=>d.width+'×'+d.height+' @ '+d.refreshRate+' Hz')},hz:system.displays.find(d=>d.primary)?.refreshRate, displays:system.displays.map(({id,label,refreshRate,primary})=>({id,label,refreshRate,primary})), samples: history, cpu: system.appCpuPercent, memory: system.appMemoryBytes }
  }

  setRigMonitoringActive(active: boolean) {
    clearTimeout(this.rigRelease)
    if(active)this.monitor('Rig UI',true)
    else this.rigRelease=setTimeout(()=>this.monitor('Rig UI',false),250)
  }
  private readonly getMainWindow: () => BrowserWindow | null
  private settings: StudioSettings = structuredClone(DEFAULT_STUDIO_SETTINGS)
  private loading: Promise<void> | undefined
  private settingsWrites: Promise<unknown> = Promise.resolve()
  private configurationHistory: StudioConfigurationChange[] = []
  private sceneArrangement: SceneArrangement | null = null

  async deviceSettings() {
    await this.loadSettings()
    return structuredClone(this.settings)
  }

  async getSceneArrangement(): Promise<SceneArrangement | null> {
    await this.loadSettings()
    return this.sceneArrangement ? structuredClone(this.sceneArrangement) : null
  }

  async updateSceneArrangement(input: unknown): Promise<SceneArrangement> {
    const arrangement = decodeSceneArrangement(input)
    if (!arrangement) throw new TypeError('Invalid Studio scene configuration.')
    await this.queueSettingsWrite(async () => {
      await this.loadSettings()
      await this.persistSettings(this.settings, this.configurationHistory, arrangement)
      this.sceneArrangement = arrangement
      return structuredClone(this.settings)
    })
    return structuredClone(arrangement)
  }

  constructor(getMainWindow: () => BrowserWindow | null) {
    this.getMainWindow = getMainWindow
  }

  async getRigGameProfiles() {
    await this.loadSettings()
    return structuredClone(this.settings.rigGameProfiles)
  }
  async getSnapshot(): Promise<StudioSnapshot> {
    await this.loadSettings()
    const [storage, recordings] = await Promise.all([this.getStorageInfo(), this.listRecordings()])
    return {
      settings: structuredClone(this.settings),
      system: this.hardware.systemInfo(),
      storage,
      runtime: {
        engineAvailable: false,
        captureMethod: 'unavailable',
        recordingState: 'idle',
        activeRecordingId: null,
        activeElapsedSeconds: 0,
        audioTrackCount: 0,
        sourceSelected: false,
        sourceLabel: null,
        sourceWidth: null,
        sourceHeight: null,
        audioGain: 1,
        microphoneGain: 1,
        microphoneDevice: '',
        microphoneInputs: [],
        microphoneActive: false,
        microphoneMonitoring: false,
        bytesWritten: 0,
        activeCaptureMode: null,
        captureError: null,
        canSaveReplay: false,
        mimeType: null,
        reason: process.platform === 'win32'
          ? 'The native Windows capture engine is not packaged in this build.'
          : 'Native gameplay recording is not available on this platform yet.',
      },
      recordings,
    }
  }

  updateSettings(input: unknown): Promise<StudioSettings> {
    return this.queueSettingsWrite(() => this.applySettings(input))
  }

  async flushPendingWrites(): Promise<void> {
    await this.settingsWrites
  }

  applyRecommendedProfile() {
    return this.queueSettingsWrite(() => this.applySettings({ performancePreference: 'balanced', output: null }, 'recommendation'))
  }

  restorePreviousConfiguration() {
    return this.queueSettingsWrite(async () => {
      await this.loadSettings()
      const latest = this.configurationHistory[0]
      if (!latest) throw new Error('There is no previous device configuration to restore.')
      return this.applySettings(latest.before, 'restore')
    })
  }

  reconcileDiscovered(expected:StudioSettings,profiles:StudioSettings['rigGameProfiles'],allowed:()=>boolean){
    return this.queueSettingsWrite(async()=>{
      await this.loadSettings()
      if(!allowed()||!this.settings.rigGameDiscovery.automaticQuickScan||
        JSON.stringify(expected.rigGameDiscovery)!==JSON.stringify(this.settings.rigGameDiscovery)||
        JSON.stringify(expected.rigGameProfiles)!==JSON.stringify(this.settings.rigGameProfiles))throw Error('Discovery changed during scan')
      return this.applySettings({rigGameProfiles:profiles})
    })
  }

  private queueSettingsWrite(action: () => Promise<StudioSettings>) {
    const write = this.settingsWrites.then(action)
    this.settingsWrites = write.catch(() => undefined)
    return write
  }

  private async applySettings(input: unknown, reason: StudioConfigurationChange['reason'] = 'manual'): Promise<StudioSettings> {
    await this.loadSettings()
    const allowedKeys = new Set(['onboardingComplete', 'onboardingStep', 'foundation', 'performancePreference', 'capturePreference', 'replayDurationSeconds', 'highlightBeforeSeconds', 'highlightAfterSeconds', 'gameEventPreferences', 'output', 'recordingBackend', 'nativeAudio', 'nativeInputDevice', 'nativeOutputDevice', 'nativeRemux', 'gameplayMode', 'rigInterfaceMode', 'rigAdvancedLayout', 'rigGraphHistorySeconds', 'rigVisibleGraphs', 'rigGraphUpdateSeconds', 'rigGraphOrder', 'rigGraphColors', 'rigDashboardDensity', 'rigDashboardOrder', 'rigCardSizes', 'rigTemperatureUnit', 'rigShowGrid', 'rigShowTooltips', 'rigBackgroundMonitoring', 'rigGuard','rigPerformanceTarget', 'rigPerformanceDisplayId', 'rigAutoEvidenceCollection', 'rigPerformanceGoal', 'rigDismissedRecommendations', 'rigIntentionalRecommendations', 'rigGameProfiles','rigGameDiscovery'])
    if (!isRecord(input) || Object.keys(input).length > allowedKeys.size || Object.keys(input).some((key) => !allowedKeys.has(key))) {
      throw new TypeError('Invalid Studio settings update.')
    }
    const next = { ...this.settings }
    Object.assign(next, validateRigDashboardPreferencePatch(input))
    if ('rigGameProfiles' in input) next.rigGameProfiles = validateRigGameProfilesPatch(input.rigGameProfiles)
    if ('rigGameDiscovery' in input) next.rigGameDiscovery = validateRigGameDiscoverySettings(input.rigGameDiscovery)
    if ('onboardingComplete' in input) {
      if (typeof input.onboardingComplete !== 'boolean') throw new TypeError('Invalid Studio onboarding state.')
      next.onboardingComplete = input.onboardingComplete
    }
    if ('onboardingStep' in input) {
      if (!Number.isInteger(input.onboardingStep) || Number(input.onboardingStep) < 0 || Number(input.onboardingStep) > 7) throw new TypeError('Invalid Studio onboarding step.')
      next.onboardingStep = Number(input.onboardingStep)
    }
    if ('foundation' in input) {
      if (input.foundation !== null && !foundationValues.has(input.foundation as StudioFoundation)) throw new TypeError('Invalid Studio foundation.')
      next.foundation = input.foundation as StudioFoundation | null
    }
    if ('performancePreference' in input) {
      if (input.performancePreference !== null && !performanceValues.has(input.performancePreference as StudioPerformancePreference)) throw new TypeError('Invalid Studio performance preference.')
      next.performancePreference = input.performancePreference as StudioPerformancePreference | null
    }
    if ('capturePreference' in input) {
      if (input.capturePreference !== null && !captureValues.has(input.capturePreference as StudioCapturePreference)) throw new TypeError('Invalid Studio capture preference.')
      next.capturePreference = input.capturePreference as StudioCapturePreference | null
    }
    if ('replayDurationSeconds' in input) {
      if (!STUDIO_REPLAY_DURATIONS.includes(Number(input.replayDurationSeconds) as typeof STUDIO_REPLAY_DURATIONS[number])) throw new TypeError('Invalid Studio replay duration.')
      next.replayDurationSeconds = Number(input.replayDurationSeconds)
    }
    for (const edge of ['highlightBeforeSeconds', 'highlightAfterSeconds'] as const) {
      if (!(edge in input)) continue
      const value = input[edge]
      if (!isHighlightLength(edge, value)) throw new TypeError('Invalid highlight clip duration.')
      next[edge] = value
    }
    if ('gameEventPreferences' in input) next.gameEventPreferences = normalizeGameEventPreferences(input.gameEventPreferences)
    if ('output' in input) {
      if (input.output !== null && !isStudioOutput(input.output)) throw new TypeError('Invalid Studio recording output.')
      next.output = input.output
    }
    if ('recordingBackend' in input) {
      if (input.recordingBackend !== 'auto' && input.recordingBackend !== 'native' && input.recordingBackend !== 'chromium') throw new TypeError('Invalid recording engine.')
      next.recordingBackend = input.recordingBackend
    }
    if ('nativeAudio' in input) {
      if (input.nativeAudio !== 'none' && input.nativeAudio !== 'system' && input.nativeAudio !== 'mic' && input.nativeAudio !== 'system+mic') throw new TypeError('Invalid native audio inputs.')
      next.nativeAudio = input.nativeAudio
    }
    for (const device of ['nativeInputDevice', 'nativeOutputDevice'] as const) {
      if (!(device in input)) continue
      const value = input[device]
      if (value !== null && !isEndpoint(value)) throw new TypeError('Invalid Windows audio endpoint.')
      next[device] = value
    }
    if ('nativeRemux' in input) {
      if (typeof input.nativeRemux !== 'boolean') throw new TypeError('Invalid native remux preference.')
      next.nativeRemux = input.nativeRemux
    }
    if ('gameplayMode' in input) {
      if (typeof input.gameplayMode !== 'boolean') throw new TypeError('Invalid Gameplay Mode preference.')
      next.gameplayMode = input.gameplayMode
    }
    const before = rigConfiguration(this.settings)
    const after = rigConfiguration(next)
    const history = JSON.stringify(before) === JSON.stringify(after) ? this.configurationHistory
      : [{ at: Date.now(), reason, before, after }, ...this.configurationHistory].slice(0, 30)
    await this.persistSettings(next, history)
    this.settings = next
    this.configurationHistory = history
    return structuredClone(next)
  }

  async chooseRecordingsDirectory(): Promise<StudioSettings | null> {
    await this.loadSettings()
    const window = this.getMainWindow()
    if (!window || window.isDestroyed()) throw new Error('APX Desktop is not ready to choose a folder.')
    const result = await dialog.showOpenDialog(window, {
      title: 'Choose your Studio recordings folder',
      defaultPath: this.settings.recordingsDirectory ?? app.getPath('videos'),
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return null
    const directory = path.resolve(result.filePaths[0])
    const details = await lstat(directory).catch(() => null)
    if (!details?.isDirectory() || details.isSymbolicLink()) throw new Error('Choose an accessible folder for your Studio recordings.')
    try {
      const probe = await mkdtemp(path.join(directory, '.apx-write-test-'))
      await rmdir(probe)
    } catch {
      throw new Error('Studio cannot write to that folder. Choose a writable recording folder.')
    }
    return this.queueSettingsWrite(async () => {
      const next = { ...this.settings, recordingsDirectory: directory }
      await this.persistSettings(next)
      this.settings = next
      return structuredClone(next)
    })
  }

  async openRecordingsDirectory(): Promise<void> {
    await this.loadSettings()
    if (!this.settings.recordingsDirectory) throw new Error('Choose a recordings folder first.')
    const directory = path.resolve(this.settings.recordingsDirectory)
    const details = await lstat(directory).catch(() => null)
    if (!details?.isDirectory() || details.isSymbolicLink()) throw new Error('The recordings folder is no longer available.')
    const error = await shell.openPath(directory)
    if (error) throw new Error(error)
  }

  private loadSettings(): Promise<void> {
    this.loading ??= readRecoverableJson(this.settingsPath()).then((stored) => {
      if (!stored) return
      this.settings = normalizeSettings(stored)
      if (isRecord(stored)) this.sceneArrangement = decodeSceneArrangement(stored.sceneArrangement)
      if (isRecord(stored) && Array.isArray(stored.configurationHistory)) {
        this.configurationHistory = stored.configurationHistory.slice(0, 30).flatMap((entry: unknown) => {
          if (!isRecord(entry) || typeof entry.at !== 'number' || !Number.isFinite(entry.at) ||
              (entry.reason !== 'manual' && entry.reason !== 'recommendation' && entry.reason !== 'restore') ||
              !isRecord(entry.before) || !isRecord(entry.after)) return []
          return [{ at: entry.at, reason: entry.reason, before: rigConfiguration(normalizeSettings(entry.before)), after: rigConfiguration(normalizeSettings(entry.after)) }]
        })
      }
    }).catch((error: NodeJS.ErrnoException) => {
      this.loading = undefined
      throw error
    })
    return this.loading
  }

  private async getStorageInfo() {
    const directory = this.settings.recordingsDirectory
    if (!directory) return { directory: null, label: null, scope: 'none' as const, exists: false, writable: false, availableBytes: null }
    try {
      const details = await lstat(directory)
      if (!details.isDirectory() || details.isSymbolicLink()) return { directory, label: path.basename(directory), scope: 'folder' as const, exists: false, writable: false, availableBytes: null }
      const [writable, filesystem] = await Promise.all([
        access(directory, 2).then(() => true, () => false),
        statfs(directory).catch(() => null),
      ])
      return {
        directory, label: path.basename(directory), scope: 'folder' as const, exists: true, writable,
        availableBytes: filesystem ? filesystem.bavail * filesystem.bsize : null,
        totalBytes: filesystem ? filesystem.blocks * filesystem.bsize : null,
        usedBytes: filesystem ? (filesystem.blocks - filesystem.bfree) * filesystem.bsize : null,
      }
    } catch {
      return { directory, label: path.basename(directory), scope: 'folder' as const, exists: false, writable: false, availableBytes: null }
    }
  }

  private async listRecordings(): Promise<StudioRecordingFile[]> {
    const directory = this.settings.recordingsDirectory
    if (!directory) return []
    try {
      const info = await lstat(directory)
      if (!info.isDirectory() || info.isSymbolicLink()) return []
      const entries = await readdir(directory, { withFileTypes: true })
      const candidates = entries.filter((entry) => entry.isFile() && videoExtensions.has(path.extname(entry.name).toLowerCase())).slice(0, maxLibraryFiles)
      const items: Array<StudioRecordingFile | null> = await Promise.all(candidates.map(async (entry): Promise<StudioRecordingFile | null> => {
        const filePath = path.join(directory, entry.name)
        const details = await lstat(filePath)
        if (!details.isFile() || details.isSymbolicLink()) return null
        const id = createHash('sha256').update(`${entry.name}\0${details.size}\0${details.mtimeMs}`).digest('hex').slice(0, 24)
        return {
          id,
          name: entry.name,
          extension: path.extname(entry.name).slice(1).toUpperCase(),
          sizeBytes: details.size,
          modifiedAt: details.mtime.toISOString(),
          status: 'ready',
          durationSeconds: null,
          highlights: [],
        }
      }))
      return items.filter((item): item is StudioRecordingFile => item !== null)
        .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))
    } catch {
      return []
    }
  }

  private settingsPath() {
    return path.join(app.getPath('userData'), 'studio-settings.json')
  }

  private async persistSettings(settings: StudioSettings, history = this.configurationHistory, arrangement = this.sceneArrangement) {
    const target = this.settingsPath()
    const sceneArrangement = arrangement ? encodeSceneArrangement(arrangement) : null
    await writeRecoverableJson(target, { ...settings, configurationHistory: history, sceneArrangement })
  }
}
