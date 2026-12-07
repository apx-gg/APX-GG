import type { APXGameEvent, GameEventPreferences } from './gameEvents.ts'

export type StudioFoundation = 'simple' | 'custom' | 'advanced'
export type StudioPerformancePreference = 'gameplay-first' | 'balanced' | 'quality-first'
export type StudioCapturePreference = 'full-session' | 'moments' | 'both'

export const STUDIO_OUTPUT_HEIGHTS = [720, 1080, 1440, 2160] as const
export const STUDIO_OUTPUT_CODECS = ['auto', 'h264', 'vp8', 'vp9'] as const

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
  gameEventPreferences: GameEventPreferences
  recordingsDirectory: string | null
  output: StudioOutput | null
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
  id: string
  name: string
  extension: string
  sizeBytes: number
  modifiedAt: string
  status: 'ready' | 'recording' | 'buffering' | 'interrupted' | 'failed'
  durationSeconds: number | null
  highlights: number[]
  eventMarkers?: APXGameEvent[]
  hasAudio?: boolean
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
  displays: StudioDisplay[]
}

export type StudioStorageInfo = {
  directory: string | null
  label: string | null
  scope: 'folder' | 'browser-origin' | 'none'
  exists: boolean
  writable: boolean
  availableBytes: number | null
}

export type StudioRuntime = {
  engineAvailable: boolean
  captureMethod: 'desktop' | 'unavailable'
  recordingState: 'idle' | 'recording' | 'buffering' | 'paused' | 'stopping'
  activeRecordingId: string | null
  activeElapsedSeconds: number
  audioTrackCount: number
  sourceSelected: boolean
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
  onboardingComplete: false,
  onboardingStep: 0,
  foundation: null,
  performancePreference: null,
  capturePreference: null,
  replayDurationSeconds: 60,
  gameEventPreferences: {},
  recordingsDirectory: null,
  output: null,
}

export const STUDIO_REPLAY_DURATIONS = [15, 30, 45, 60, 90, 120, 180, 300, 600] as const
