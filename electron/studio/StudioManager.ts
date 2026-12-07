import { createHash } from 'node:crypto'
import { cpus, freemem, platform, release, totalmem } from 'node:os'
import { access, lstat, mkdir, readFile, readdir, rename, stat, statfs, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { app, dialog, screen, shell, type BrowserWindow } from 'electron'
import { DEFAULT_STUDIO_SETTINGS, STUDIO_OUTPUT_CODECS, STUDIO_OUTPUT_HEIGHTS, STUDIO_REPLAY_DURATIONS, type StudioCapturePreference, type StudioFoundation, type StudioOutput, type StudioPerformancePreference, type StudioRecordingFile, type StudioSettings, type StudioSnapshot } from '../../src/studio/types.js'
import { normalizeGameEventPreferences } from '../../src/studio/gameEvents.js'

const videoExtensions = new Set(['.mkv', '.mp4', '.mov', '.webm', '.m4v'])
const foundationValues = new Set<StudioFoundation>(['simple', 'custom', 'advanced'])
const performanceValues = new Set<StudioPerformancePreference>(['gameplay-first', 'balanced', 'quality-first'])
const captureValues = new Set<StudioCapturePreference>(['full-session', 'moments', 'both'])
const maxLibraryFiles = 500

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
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
    gameEventPreferences: normalizeGameEventPreferences(input.gameEventPreferences),
    recordingsDirectory: typeof input.recordingsDirectory === 'string' && input.recordingsDirectory.length <= 1024
      ? path.resolve(input.recordingsDirectory) : null,
    output: isStudioOutput(input.output) ? input.output : null,
    recordingBackend: input.recordingBackend === 'native' || input.recordingBackend === 'chromium' ? input.recordingBackend : 'auto',
    nativeAudio: input.nativeAudio === 'system' || input.nativeAudio === 'mic' || input.nativeAudio === 'system+mic' ? input.nativeAudio : 'none',
  }
}

export class StudioManager {
  private readonly getMainWindow: () => BrowserWindow | null
  private settings: StudioSettings = structuredClone(DEFAULT_STUDIO_SETTINGS)
  private loading: Promise<void> | undefined
  private settingsWrites: Promise<unknown> = Promise.resolve()

  constructor(getMainWindow: () => BrowserWindow | null) {
    this.getMainWindow = getMainWindow
  }

  async getSnapshot(): Promise<StudioSnapshot> {
    await this.loadSettings()
    const [storage, recordings] = await Promise.all([this.getStorageInfo(), this.listRecordings()])
    const displays = screen.getAllDisplays()
    const cpu = app.getAppMetrics().map((process) => process.cpu.percentCPUUsage).filter(Number.isFinite)
    return {
      settings: structuredClone(this.settings),
      system: {
        platform: platform(),
        operatingSystem: `${platform()} ${release()}`,
        cpuModel: cpus()[0]?.model.trim() || 'CPU model unavailable',
        logicalCores: cpus().length,
        memoryTotalBytes: totalmem(),
        memoryAvailableBytes: freemem(),
        hardwareVideoEncoding: app.getGPUFeatureStatus().video_encode === 'enabled',
        appCpuPercent: cpu.length ? cpu.reduce((total, percent) => total + percent, 0) : undefined,
        displays: displays.map((display, index) => ({
          id: String(display.id),
          label: `Display ${index + 1}${display.id === screen.getPrimaryDisplay().id ? ' · Primary' : ''}`,
          width: display.bounds.width,
          height: display.bounds.height,
          refreshRate: Math.max(0, Math.round(display.displayFrequency || 0)),
          scaleFactor: display.scaleFactor,
          primary: display.id === screen.getPrimaryDisplay().id,
        })),
      },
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
    const write = this.settingsWrites.then(() => this.applySettings(input))
    this.settingsWrites = write.catch(() => undefined)
    return write
  }

  private async applySettings(input: unknown): Promise<StudioSettings> {
    await this.loadSettings()
    const allowedKeys = new Set(['onboardingComplete', 'onboardingStep', 'foundation', 'performancePreference', 'capturePreference', 'replayDurationSeconds', 'gameEventPreferences', 'output', 'recordingBackend', 'nativeAudio'])
    if (!isRecord(input) || Object.keys(input).length > allowedKeys.size || Object.keys(input).some((key) => !allowedKeys.has(key))) {
      throw new TypeError('Invalid Studio settings update.')
    }
    const next = { ...this.settings }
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
    await this.persistSettings(next)
    this.settings = next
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
    const details = await stat(directory)
    if (!details.isDirectory()) throw new Error('Choose a folder for your Studio recordings.')
    await access(directory, 2)
    const next = { ...this.settings, recordingsDirectory: directory }
    await this.persistSettings(next)
    this.settings = next
    return structuredClone(next)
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
    this.loading ??= readFile(this.settingsPath(), 'utf8').then((contents) => {
      this.settings = normalizeSettings(JSON.parse(contents) as unknown)
    }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return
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
      await access(directory, 2)
      const filesystem = await statfs(directory)
      return { directory, label: path.basename(directory), scope: 'folder' as const, exists: true, writable: true, availableBytes: Number(filesystem.bavail) * Number(filesystem.bsize) }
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

  private async persistSettings(settings: StudioSettings) {
    const target = this.settingsPath()
    await mkdir(path.dirname(target), { recursive: true })
    const temporary = `${target}.tmp`
    await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    await rename(temporary, target)
  }
}
