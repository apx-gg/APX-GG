import type { APXGameEvent, GameEventPreferences } from './gameEvents.ts'

export type StudioFoundation = 'simple' | 'custom' | 'advanced'
export type StudioPerformancePreference = 'gameplay-first' | 'balanced' | 'quality-first'
export type StudioCapturePreference = 'full-session' | 'moments' | 'both'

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
}

export type StudioSystemInfo = {
  platform: string
  operatingSystem: string
  cpuModel: string | null
  logicalCores: number | null
  memoryTotalBytes: number | null
  memoryAvailableBytes: number | null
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
  captureMethod: 'native' | 'browser' | 'unavailable'
  recordingState: 'idle' | 'recording' | 'buffering' | 'paused' | 'stopping'
  activeRecordingId: string | null
  activeElapsedSeconds: number
  audioTrackCount: number
  sourceSelected: boolean
  sourceLabel: string | null
  sourceWidth: number | null
  sourceHeight: number | null
  audioGain: number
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
}

export const STUDIO_REPLAY_DURATIONS = [15, 30, 45, 60, 90, 120, 180, 300, 600] as const
