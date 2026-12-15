import {guardDefaults} from '../rig/frameGuard.ts'
import type { APXGameEvent, GameEventPreferences } from './gameEvents.ts'
import type { RigHardwareDetails } from '../rig/hardwareInventory.ts'
import type { RigProcessInfo } from '../rig/processes.ts'
import type { RigWindowsMetrics } from '../rig/windowsTelemetry.ts'

export type StudioFoundation = 'simple' | 'custom' | 'advanced'
export type StudioPerformancePreference = 'gameplay-first' | 'balanced' | 'quality-first'
export type StudioCapturePreference = 'full-session' | 'moments' | 'both'
export type StudioRecordingBackend = 'auto' | 'native' | 'chromium'
export type StudioNativeAudio = 'none' | 'system' | 'mic' | 'system+mic'
export type StudioAudioEndpoint = { id: string; name: string; direction: 'input' | 'output'; multimediaDefault: boolean; communicationsDefault: boolean }
export type StudioNativeTelemetry = {
  submitted: number
  captureFps: number | null
  encodedFps: number | null
  repeatedFrames: number
  poolDrops: number
  rateLimited: number
  encodedSamples: number
  queueBytes: number
  outputBytes: number
  audioTracks: number
  hardware: 'confirmed' | 'unknown'
}

export type StudioNativeState = {
  available: boolean
  sourceLabel: string | null
  sourceId?: string | null
  phase: 'idle' | 'starting' | 'recording' | 'paused' | 'stopping'
  id: string | null
  elapsed: number
  health: string | null
  error: string | null
  telemetry: StudioNativeTelemetry | null
  canSaveReplay: boolean
  replayShortcut: boolean | null
  recordings: StudioRecordingFile[]
}

export const STUDIO_OUTPUT_HEIGHTS = [720, 1080, 1440, 2160] as const
export const STUDIO_OUTPUT_CODECS = ['auto', 'h264', 'vp8', 'vp9'] as const
export const DEFAULT_HIGHLIGHT_RANGE = { before: 30, after: 10 } as const

export type StudioOutput = {
  height: typeof STUDIO_OUTPUT_HEIGHTS[number]
  frameRate: 30 | 60
  bitrateMbps: number
  codec: typeof STUDIO_OUTPUT_CODECS[number]
}

export type StudioSettings = {
  schemaVersion: 1
  onboardingComplete: boolean
  onboardingStep: number
  foundation: StudioFoundation | null
  performancePreference: StudioPerformancePreference | null
  capturePreference: StudioCapturePreference | null
  replayDurationSeconds: number
  highlightBeforeSeconds: number
  highlightAfterSeconds: number
  gameEventPreferences: GameEventPreferences
  recordingsDirectory: string | null
  output: StudioOutput | null
  recordingBackend: StudioRecordingBackend
  nativeAudio: StudioNativeAudio
  nativeInputDevice: string | null
  nativeOutputDevice: string | null
  nativeRemux: boolean
  gameplayMode: boolean
  rigInterfaceMode: RigInterfaceMode
  rigAdvancedLayout: RigAdvancedLayout
  rigGraphHistorySeconds: RigGraphHistorySeconds
  rigVisibleGraphs: RigGraphMetric[]
  rigGraphUpdateSeconds: RigGraphUpdateSeconds
  rigGraphOrder: RigGraphMetric[]
  rigGraphColors: Partial<Record<RigGraphMetric, string>>
  rigDashboardDensity: RigDashboardDensity
  rigDashboardOrder: string[]
  rigCardSizes: Record<string, RigCardSize>
  rigTemperatureUnit: RigTemperatureUnit
  rigShowGrid: boolean
  rigShowTooltips: boolean
  rigBackgroundMonitoring: boolean
  rigGuard: import('../rig/frameGuard.js').GuardSettings
  rigPerformanceTarget: import('../rig/targets.js').Target
  rigPerformanceDisplayId: string | null
  rigAutoEvidenceCollection: boolean
  rigPerformanceGoal: RigPerformanceGoal
  rigDismissedRecommendations: string[]
  rigIntentionalRecommendations: string[]
  rigGameProfiles: import('../rig/gameProfiles.js').RigGameProfile[]
  rigGameDiscovery: import('../rig/gameDiscoverySettings.js').RigGameDiscoverySettings
}

export type RigInterfaceMode = 'simple' | 'advanced'
export type RigAdvancedLayout = 'dashboard' | 'live-graphs' | 'hybrid'
export type RigGraphHistorySeconds = 30 | 60 | 300 | 900
export type RigGraphMetric = 'cpu' | 'memory' | 'gpu' | 'vram' | 'encoder' | 'temperature' | 'disk' | 'network'
export type RigGraphUpdateSeconds = 1 | 2 | 5
export type RigDashboardDensity = 'compact' | 'comfortable'
export type RigCardSize = 'small' | 'wide'
export type RigTemperatureUnit = 'celsius' | 'fahrenheit'
export type RigPerformanceGoal = 'competitive' | 'casual' | 'balanced' | 'visual-quality' | 'gaming-recording' | 'content-creation' | 'battery-efficiency' | 'custom'

export type StudioDisplay = {
  id: string
  label: string
  width: number
  height: number
  refreshRate: number
  scaleFactor: number
  primary: boolean
}

export type StudioRecordingFile = {
  backend?: 'native'
  id: string
  name: string
  extension: string
  sizeBytes: number
  modifiedAt: string
  status: 'ready' | 'recording' | 'buffering' | 'interrupted' | 'failed'
  durationSeconds: number | null
  highlights: number[]
  unavailableHighlights?: number[]
  eventMarkers?: APXGameEvent[]
  hasAudio?: boolean
  captureSessionId?: string
  replayOfSessionId?: string
  destinationFolder?: string
  verifiedPlayable?: boolean
  localFile?: { mimeType: string; width: number | null; height: number | null; hasAudio?: boolean }
}

export type StudioSystemInfo = {
  platform: string
  operatingSystem: string
  cpuModel: string | null
  logicalCores: number | null
  memoryTotalBytes: number | null
  memoryAvailableBytes: number | null
  hardwareVideoEncoding: boolean
  appCpuPercent?: number
  gpuNames?: string[]
  displays: StudioDisplay[]
  architecture?: string
  cpuManufacturer?: string | null
  physicalCores?: number | null
  maxClockMHz?: number | null
  systemCpuPercent?: number | null
  perCoreCpuPercent?: number[]
  appMemoryBytes?: number | null
  gpuAdapters?: { name: string; driver: string | null }[]
  volumes?: { mount: string; label: string | null; type: string; totalBytes: number; availableBytes: number }[]
  audioEndpoints?: Omit<StudioAudioEndpoint, 'id'>[]
  hardwareInventoryReadAt?: number | null
  hardwareDetails?: RigHardwareDetails
  rigTelemetry?: RigWindowsMetrics & { stale: boolean; windowsCountersAvailable: boolean; nvidiaSmiAvailable: boolean;
    windowsSampleIntervalMs: number | null; nvidiaSampleIntervalMs: number | null; windowsCollectorCpuPercent: number | null }
}

export type StudioEncoderVerification = {
  status: 'verified' | 'unconfirmed' | 'failed'
  testedAt: number
  frames: number | null
  wallMs: number | null
}

export type StudioRigSnapshot = Pick<StudioSnapshot, 'system' | 'storage' | 'settings'> & {
  gameBoost?: import('../rig/gameBoost.ts').RigGameBoostSnapshot
  systemConfiguration?: import('../rig/systemAudit.ts').SystemConfigurationSnapshot | null
  nativeEncoder: StudioEncoderVerification | null
  canCalibrate: boolean
  workloads: string[]
  captureBusy: boolean
  nativeTelemetry: StudioNativeTelemetry | null
  configurationHistory: StudioConfigurationChange[]
  resourceHistory?: { at: number; cpuPercent: number | null; memoryUsedBytes: number | null; memoryTotalBytes: number | null;
    gpuPercent?: number | null; vramUsedBytes?: number | null; vramTotalBytes?: number | null; encoderPercent?: number | null;
    gpuTemperatureC?: number | null; gpuTemperatureLimitC?: number | null; thermalThrottle?: boolean | null; powerThrottle?: boolean | null;
    gpuClockMHz?: number | null; gpuPowerWatts?: number | null; cpuCorePercent?: number[];
    diskReadBytesPerSecond?: number | null; diskWriteBytesPerSecond?: number | null;
    diskActivePercent?: number | null; networkReceiveBytesPerSecond?: number | null; networkSendBytesPerSecond?: number | null }[]
  processMonitor?: { available: boolean; stale: boolean; sampledAt: number | null; processes: RigProcessInfo[]; truncated: boolean; unavailableReason: string | null }
  benchmarkResult?: RigStorageBenchmarkResult | null
}

export type StudioRigConfiguration = Pick<StudioSettings, 'performancePreference' | 'output' | 'gameplayMode'>
export type RigStorageBenchmarkResult = { sizeBytes: number; writeMegabytesPerSecond: number | null; readMegabytesPerSecond: number | null; durationMilliseconds: number }
export type StudioConfigurationChange = {
  at: number
  reason: 'manual' | 'recommendation' | 'restore'
  before: StudioRigConfiguration
  after: StudioRigConfiguration
}

export type StudioStorageInfo = {
  directory: string | null
  label: string | null
  scope: 'folder' | 'browser-origin' | 'none'
  exists: boolean
  writable: boolean
  availableBytes: number | null
  totalBytes?: number | null
  usedBytes?: number | null
}

export type StudioRuntime = {
  backend?: 'native' | 'chromium'
  nativeAvailable?: boolean
  nativeStarting?: boolean
  nativeTelemetry?: StudioNativeTelemetry | null
  compatibilityTelemetry?: {
    captureFps: number | null
    compositionFps: number | null
    captureFrameDrops: number
    compositionRenderCostMs: number | null
  } | null
  nativeReplayShortcut?: boolean | null
  engineAvailable: boolean
  captureMethod: 'desktop' | 'unavailable'
  recordingState: 'idle' | 'recording' | 'buffering' | 'paused' | 'stopping'
  activeRecordingId: string | null
  activeElapsedSeconds: number
  audioTrackCount: number
  sourceSelected: boolean
  nativeSourceId?: string | null
  sourceLabel: string | null
  sourceWidth: number | null
  sourceHeight: number | null
  audioGain: number
  microphoneGain: number
  microphoneDevice: string
  microphoneInputs: { id: string; label: string; volume: number; muted: boolean }[]
  microphoneWarning?: string | null
  microphoneActive: boolean
  microphoneMonitoring: boolean
  bytesWritten: number
  activeCaptureMode: StudioCapturePreference | null
  captureError: string | null
  canSaveReplay: boolean
  mimeType: string | null
  reason: string
}

export type StudioSnapshot = {
  settings: StudioSettings
  system: StudioSystemInfo
  storage: StudioStorageInfo
  runtime: StudioRuntime
  recordings: StudioRecordingFile[]
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  schemaVersion: 1,
  highlightBeforeSeconds: DEFAULT_HIGHLIGHT_RANGE.before,
  highlightAfterSeconds: DEFAULT_HIGHLIGHT_RANGE.after,
  gameplayMode: false,
  onboardingComplete: false,
  onboardingStep: 0,
  foundation: null,
  performancePreference: null,
  capturePreference: null,
  replayDurationSeconds: 60,
  gameEventPreferences: {},
  recordingsDirectory: null,
  output: null,
  recordingBackend: 'auto',
  nativeAudio: 'none',
  nativeInputDevice: null,
  nativeOutputDevice: null,
  nativeRemux: false,
  rigInterfaceMode: 'simple',
  rigAdvancedLayout: 'dashboard',
  rigGraphHistorySeconds: 60,
  rigVisibleGraphs: ['cpu', 'memory'],
  rigGraphUpdateSeconds: 1,
  rigGraphOrder: ['cpu', 'memory', 'gpu', 'vram', 'encoder', 'temperature', 'disk', 'network'],
  rigGraphColors: { cpu: '#dc143c', memory: '#7ea7ff', gpu: '#ef4444', vram: '#a78bfa', encoder: '#f59e0b', temperature: '#fb7185', disk: '#38bdf8', network: '#34d399' },
  rigDashboardDensity: 'comfortable',
  rigDashboardOrder: ['processor', 'graphics', 'memory', 'storage', 'studio', 'configuration', 'thermals'],
  rigCardSizes: {},
  rigTemperatureUnit: 'celsius',
  rigShowGrid: true,
  rigShowTooltips: true,
  rigBackgroundMonitoring: false,
  rigGuard: guardDefaults,
  rigPerformanceTarget: 'uncapped',
  rigPerformanceDisplayId: null,
  rigAutoEvidenceCollection: true,
  rigPerformanceGoal: 'balanced',
  rigDismissedRecommendations: [],
  rigIntentionalRecommendations: [],
  rigGameProfiles: [],
  rigGameDiscovery: {automaticQuickScan:false,startupRefresh:false,liveNotifications:false,enabledLaunchers:['steam','epic'],libraryLocations:[],excludedDirectories:[],ignoredGameIds:[],maximumDirectories:3000,maximumDepth:5},
}

export const STUDIO_REPLAY_DURATIONS = [15, 30, 45, 60, 90, 120, 180, 300, 600] as const
