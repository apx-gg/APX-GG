export type AuditStatus = 'available' | 'not-configured' | 'inaccessible' | 'unsupported' | 'unavailable'
export type AuditField<T> = { status: AuditStatus; value: T | null; detail: string | null }
export type SystemAuditStartupEntry = { name: string; publisher: string | null; location: string | null; command: string | null; user: string | null; enabled: boolean | null }
export type SystemAuditPowerPlan = { trial?:import('./center.ts').Trial;guid: string; name: string; active: boolean }
export type SystemAuditGraphicsPreference = { application: string; preference: string }
export type SystemConfigurationSnapshot = {
  schemaVersion: 1
  scannedAt: number
  previousScanAt: number | null
  changedSections: string[]
  gameMode: AuditField<{ enabled: boolean | null; autoGameMode: boolean | null }>
  gpuScheduling: AuditField<'enabled' | 'disabled' | 'not-configured'>
  backgroundRecording: AuditField<{ enabled: boolean | null; gameDvrEnabled: boolean | null }>
  activePowerPlan: AuditField<SystemAuditPowerPlan>
  availablePowerPlans: AuditField<SystemAuditPowerPlan[]>
  graphicsPreferences: AuditField<SystemAuditGraphicsPreference[]>
  gpuDrivers: AuditField<{ name: string; driverVersion: string | null }[]>
  activeDisplays: AuditField<{ label: string; resolution: string; refreshRateHz: number | null; primary: boolean }[]>
  supportedDisplayModes: AuditField<string[]>
  startupApplications: AuditField<SystemAuditStartupEntry[]>
  virtualMemory: AuditField<{ automaticManaged: boolean | null; configuredPageFiles: number; currentUsageBytes: number | null; peakUsageBytes: number | null }>
  memoryPressurePercent: AuditField<number>
  backgroundResources: AuditField<{ apxCpuPercent: number | null; apxWorkingSetBytes: number | null; sampleIntervalMs: number | null }>
  storageContention: AuditField<{ readBytesPerSecond: number | null; writeBytesPerSecond: number | null; activePercent: number | null }>
  concurrentRecordingApplications: AuditField<string[]>
  pendingSystemRestart: AuditField<boolean>
  powerSource: AuditField<'ac' | 'battery' | 'unknown'>
}

type RawField = { status?: unknown; value?: unknown; detail?: unknown }
const statuses = new Set<AuditStatus>(['available', 'not-configured', 'inaccessible', 'unsupported', 'unavailable'])
function normalizeField<T>(input: unknown, validate: (value: unknown) => value is T): AuditField<T> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { status: 'unavailable', value: null, detail: 'No reading was returned.' }
  const field = input as RawField
  let status = statuses.has(field.status as AuditStatus) ? field.status as AuditStatus : 'unavailable'
  const value = validate(field.value) ? field.value : null
  if (status === 'available' && value === null) status = 'unavailable'
  return { status, value: status === 'available' ? value : null,
    detail: typeof field.detail === 'string' ? field.detail.slice(0, 400) : status === 'unavailable' ? 'No reading was returned or the response was malformed.' : null }
}
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean'
const isString = (value: unknown): value is string => typeof value === 'string'
const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every(isString)

export function normalizeSystemConfigurationSnapshot(input: unknown, scannedAt = Date.now(), previous: SystemConfigurationSnapshot | null = null): SystemConfigurationSnapshot {
  const raw = isRecord(input) ? input : {}
  const boolField = (value: unknown): value is { enabled: boolean | null; autoGameMode: boolean | null } => isRecord(value) &&
    (value.enabled == null || isBoolean(value.enabled)) && (value.autoGameMode == null || isBoolean(value.autoGameMode))
  const recordingField = (value: unknown): value is { enabled: boolean | null; gameDvrEnabled: boolean | null } => isRecord(value) &&
    (value.enabled == null || isBoolean(value.enabled)) && (value.gameDvrEnabled == null || isBoolean(value.gameDvrEnabled))
  const plan = (value: unknown): value is SystemAuditPowerPlan => isRecord(value) && isString(value.guid) && isString(value.name) && isBoolean(value.active)
  const plans = (value: unknown): value is SystemAuditPowerPlan[] => Array.isArray(value) && value.every(plan)
  const graphics = (value: unknown): value is SystemAuditGraphicsPreference[] => Array.isArray(value) && value.every(item => isRecord(item) && isString(item.application) && isString(item.preference))
  const drivers = (value: unknown): value is { name: string; driverVersion: string | null }[] => Array.isArray(value) && value.every(item => isRecord(item) && isString(item.name) && (item.driverVersion == null || isString(item.driverVersion)))
  const displays = (value: unknown): value is { label: string; resolution: string; refreshRateHz: number | null; primary: boolean }[] => Array.isArray(value) && value.every(item => isRecord(item) &&
    isString(item.label) && isString(item.resolution) && (item.refreshRateHz == null || typeof item.refreshRateHz === 'number' && Number.isFinite(item.refreshRateHz)) && isBoolean(item.primary))
  const startups = (value: unknown): value is SystemAuditStartupEntry[] => Array.isArray(value) && value.every(item => isRecord(item) && isString(item.name) &&
    (item.publisher == null || isString(item.publisher)) && (item.location == null || isString(item.location)) && (item.command == null || isString(item.command)) &&
    (item.user == null || isString(item.user)) && (item.enabled == null || isBoolean(item.enabled)))
  const virtualMemory = (value: unknown): value is NonNullable<SystemConfigurationSnapshot['virtualMemory']['value']> => isRecord(value) &&
    (value.automaticManaged == null || isBoolean(value.automaticManaged)) && typeof value.configuredPageFiles === 'number' && Number.isInteger(value.configuredPageFiles) && value.configuredPageFiles >= 0 &&
    (value.currentUsageBytes == null || typeof value.currentUsageBytes === 'number' && Number.isFinite(value.currentUsageBytes)) && (value.peakUsageBytes == null || typeof value.peakUsageBytes === 'number' && Number.isFinite(value.peakUsageBytes))
  const resources = (value: unknown): value is NonNullable<SystemConfigurationSnapshot['backgroundResources']['value']> => isRecord(value) &&
    (value.apxCpuPercent == null || typeof value.apxCpuPercent === 'number' && Number.isFinite(value.apxCpuPercent)) && (value.apxWorkingSetBytes == null || typeof value.apxWorkingSetBytes === 'number' && Number.isFinite(value.apxWorkingSetBytes)) &&
    (value.sampleIntervalMs == null || typeof value.sampleIntervalMs === 'number' && Number.isFinite(value.sampleIntervalMs))
  const storage = (value: unknown): value is NonNullable<SystemConfigurationSnapshot['storageContention']['value']> => isRecord(value) &&
    ['readBytesPerSecond', 'writeBytesPerSecond', 'activePercent'].every(key => value[key] == null || typeof value[key] === 'number' && Number.isFinite(value[key]))
  const snapshot = {
    schemaVersion: 1 as const, scannedAt: Number.isFinite(scannedAt) ? scannedAt : Date.now(), previousScanAt: previous?.scannedAt ?? null, changedSections: [] as string[],
    gameMode: normalizeField(raw.gameMode, boolField),
    gpuScheduling: normalizeField(raw.gpuScheduling, (value): value is 'enabled' | 'disabled' | 'not-configured' => value === 'enabled' || value === 'disabled' || value === 'not-configured'),
    backgroundRecording: normalizeField(raw.backgroundRecording, recordingField),
    activePowerPlan: normalizeField(raw.activePowerPlan, plan), availablePowerPlans: normalizeField(raw.availablePowerPlans, plans),
    graphicsPreferences: normalizeField(raw.graphicsPreferences, graphics), gpuDrivers: normalizeField(raw.gpuDrivers, drivers),
    activeDisplays: normalizeField(raw.activeDisplays, displays), supportedDisplayModes: normalizeField(raw.supportedDisplayModes, isStringArray),
    startupApplications: normalizeField(raw.startupApplications, startups), virtualMemory: normalizeField(raw.virtualMemory, virtualMemory),
    memoryPressurePercent: normalizeField(raw.memoryPressurePercent, (value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100),
    backgroundResources: normalizeField(raw.backgroundResources, resources), storageContention: normalizeField(raw.storageContention, storage),
    concurrentRecordingApplications: normalizeField(raw.concurrentRecordingApplications, isStringArray),
    pendingSystemRestart: normalizeField(raw.pendingSystemRestart, isBoolean),
    powerSource: normalizeField(raw.powerSource, (value): value is 'ac' | 'battery' | 'unknown' => value === 'ac' || value === 'battery' || value === 'unknown'),
  }
  if (previous) {
    const compare = ['gameMode', 'gpuScheduling', 'backgroundRecording', 'activePowerPlan', 'availablePowerPlans', 'graphicsPreferences', 'gpuDrivers',
      'activeDisplays', 'supportedDisplayModes', 'startupApplications', 'virtualMemory'] as const
    snapshot.changedSections = compare.filter(key => JSON.stringify(previous[key]) !== JSON.stringify(snapshot[key]))
  }
  return snapshot
}
