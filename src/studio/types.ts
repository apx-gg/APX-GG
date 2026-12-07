import type { APXGameEvent, GameEventPreferences } from './gameEvents.ts'

export type StudioFoundation = 'simple' | 'custom' | 'advanced'
export type StudioPerformancePreference = 'gameplay-first' | 'balanced' | 'quality-first'
export type StudioCapturePreference = 'full-session' | 'moments' | 'both'
export type StudioRecordingBackend = 'auto' | 'native' | 'chromium'
export type StudioNativeAudio = 'none' | 'system' | 'mic' | 'system+mic'
export type StudioAudioEndpoint = { id: string; name: string; direction: 'input' | 'output'; multimediaDefault: boolean; communicationsDefault: boolean }
export type StudioNativeTelemetry = {
  submitted: number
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
}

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
  appMemoryBytes?: number | null
  gpuAdapters?: { name: string; driver: string | null }[]
  volumes?: { mount: string; label: string | null; type: string; totalBytes: number; availableBytes: number }[]
  audioEndpoints?: Omit<StudioAudioEndpoint, 'id'>[]
  hardwareInventoryReadAt?: number | null
}

export type StudioEncoderVerification = {
  status: 'verified' | 'unconfirmed' | 'failed'
  testedAt: number
  frames: number | null
  wallMs: number | null
}

export type StudioRigSnapshot = Pick<StudioSnapshot, 'system' | 'storage' | 'settings'> & {
  nativeEncoder: StudioEncoderVerification | null
  canCalibrate: boolean
  workloads: string[]
  captureBusy: boolean
  nativeTelemetry: StudioNativeTelemetry | null
  configurationHistory: StudioConfigurationChange[]
}

export type StudioRigConfiguration = Pick<StudioSettings, 'performancePreference' | 'output' | 'gameplayMode'>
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
}

export const STUDIO_REPLAY_DURATIONS = [15, 30, 45, 60, 90, 120, 180, 300, 600] as const
