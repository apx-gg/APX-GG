export type UpdatePhase = 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'verifying'
  | 'ready' | 'waiting-for-workloads' | 'installing' | 'failed' | 'unsupported'

export type UpdatePreferences = {
  schemaVersion: 1
  autoDownload: boolean
  deferDownloadsDuringGaming: boolean
  notifications: boolean
}

export type UpdateWorkload = 'Studio recording' | 'Replay capture' | 'Recording finalization' | 'Voice call' | 'Studio export'

export type UpdateStatus = {
  supported: boolean
  phase: UpdatePhase
  currentVersion: string
  latestVersion: string | null
  releaseNotes: string
  percent: number | null
  transferredBytes: number | null
  totalBytes: number | null
  error: string | null
  channel: 'stable' | null
  workloads: UpdateWorkload[]
  gameActive: boolean
  preferences: UpdatePreferences
}

export const DEFAULT_UPDATE_PREFERENCES: UpdatePreferences = {
  schemaVersion: 1,
  autoDownload: true,
  deferDownloadsDuringGaming: true,
  notifications: true,
}

export function validateUpdatePreferences(input: unknown): UpdatePreferences | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const value = input as Record<string, unknown>
  if (Object.keys(value).length !== 4 || value.schemaVersion !== 1 || typeof value.autoDownload !== 'boolean'
    || typeof value.deferDownloadsDuringGaming !== 'boolean' || typeof value.notifications !== 'boolean') return null
  return { schemaVersion: 1, autoDownload: value.autoDownload, deferDownloadsDuringGaming: value.deferDownloadsDuringGaming,
    notifications: value.notifications }
}

export function safeReleaseNotes(value: unknown): string {
  if (typeof value === 'string') return value.slice(0, 12_000)
  if (Array.isArray(value)) return value.slice(0, 12).map((note) => {
    if (!note || typeof note !== 'object') return ''
    const text = (note as { note?: unknown }).note
    return typeof text === 'string' ? text : ''
  }).filter(Boolean).join('\n\n').slice(0, 12_000)
  return ''
}

export function isStableUpdateBuild(input: { packaged: boolean; channel: unknown; version: string; platform: string; architecture: string }) {
  return input.packaged && input.channel === 'stable' && /^\d+\.\d+\.\d+$/.test(input.version)
    && input.platform === 'win32' && input.architecture === 'x64'
}
