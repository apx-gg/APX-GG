import { autoUpdater, type UpdateInfo, type ProgressInfo } from 'electron-updater'
import { app, type BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { DEFAULT_UPDATE_PREFERENCES, isStableUpdateBuild, safeReleaseNotes, validateUpdatePreferences, type UpdatePhase, type UpdatePreferences, type UpdateStatus, type UpdateWorkload } from '../src/updates/types.js'

type WorkloadReader = () => UpdateWorkload[]
type GameReader = () => boolean
type BeforeInstall = () => Promise<void>

export class UpdateService {
  private readonly window: () => BrowserWindow | null
  private readonly workloads: WorkloadReader
  private readonly gameActive: GameReader
  private readonly beforeInstall: BeforeInstall
  private phase: UpdatePhase = 'idle'
  private latestVersion: string | null = null
  private releaseNotes = ''
  private percent: number | null = null
  private transferredBytes: number | null = null
  private totalBytes: number | null = null
  private error: string | null = null
  private preferences: UpdatePreferences = { ...DEFAULT_UPDATE_PREFERENCES }
  private supported = false
  private timer: NodeJS.Timeout | null = null
  private periodic: NodeJS.Timeout | null = null
  private deferredDownloadTimer: NodeJS.Timeout | null = null
  private checking: Promise<void> | null = null
  private downloading = false
  private updateInfo: UpdateInfo | null = null

  constructor(window: () => BrowserWindow | null, workloads: WorkloadReader, gameActive: GameReader, beforeInstall: BeforeInstall) {
    this.window = window
    this.workloads = workloads
    this.gameActive = gameActive
    this.beforeInstall = beforeInstall
  }

  async initialize() {
    await this.loadPreferences()
    let packagedChannel = 'disabled'
    if (app.isPackaged) {
      try {
        const metadata = JSON.parse(await readFile(path.join(app.getAppPath(), 'package.json'), 'utf8')) as { apxUpdateChannel?: unknown }
        if (metadata.apxUpdateChannel === 'stable') packagedChannel = 'stable'
      } catch { /* Invalid or missing app metadata keeps updates disabled. */ }
    }
    this.supported = isStableUpdateBuild({ packaged: app.isPackaged, channel: packagedChannel, version: app.getVersion(),
      platform: process.platform, architecture: process.arch })
    if (!this.supported) { this.phase = 'unsupported'; this.publish(); return }

    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowPrerelease = false
    autoUpdater.allowDowngrade = false
    autoUpdater.disableDifferentialDownload = false
    autoUpdater.on('checking-for-update', () => { this.phase = 'checking'; this.error = null; this.publish() })
    autoUpdater.on('update-not-available', () => { this.phase = 'up-to-date'; this.latestVersion = app.getVersion(); this.error = null; this.publish() })
    autoUpdater.on('update-available', (info) => { this.onAvailable(info) })
    autoUpdater.on('download-progress', (progress: ProgressInfo) => this.onProgress(progress))
    autoUpdater.on('update-downloaded', (info) => {
      this.phase = 'ready'
      this.latestVersion = info.version
      this.releaseNotes = safeReleaseNotes(info.releaseNotes)
      this.percent = 100
      this.error = null
      this.publish()
    })
    autoUpdater.on('error', (error) => this.onError(error))

    this.timer = setTimeout(() => { void this.checkForUpdates() }, 12_000)
    this.periodic = setInterval(() => { void this.checkForUpdates() }, 12 * 60 * 60 * 1000)
    this.deferredDownloadTimer = setInterval(() => { void this.resumeDeferredDownload() }, 60_000)
    this.publish()
  }

  getStatus(): UpdateStatus {
    return {
      supported: this.supported,
      phase: this.phase,
      currentVersion: app.getVersion(),
      latestVersion: this.latestVersion,
      releaseNotes: this.releaseNotes,
      percent: this.percent,
      transferredBytes: this.transferredBytes,
      totalBytes: this.totalBytes,
      error: this.error,
      channel: this.supported ? 'stable' : null,
      workloads: this.workloads(),
      gameActive: this.gameActive(),
      preferences: { ...this.preferences },
    }
  }

  async checkForUpdates() {
    if (!this.supported) return this.getStatus()
    if (this.checking) return this.checking.then(() => this.getStatus())
    this.checking = (async () => {
      this.phase = 'checking'; this.error = null; this.publish()
      try { await autoUpdater.checkForUpdates() }
      catch (error) { this.onError(error instanceof Error ? error : new Error('The update check failed.')) }
    })().finally(() => { this.checking = null })
    await this.checking
    return this.getStatus()
  }

  async setPreferences(input: unknown) {
    const next = validateUpdatePreferences(input)
    if (!next) throw new TypeError('Invalid update preferences.')
    const target = this.preferencesPath()
    const temporary = `${target}.${randomUUID()}.tmp`
    await mkdir(path.dirname(target), { recursive: true })
    try {
      await writeFile(temporary, `${JSON.stringify(next)}\n`, { flag: 'wx', mode: 0o600, flush: true })
      await rename(temporary, target)
    } catch (error) {
      await unlink(temporary).catch(() => undefined)
      throw error
    }
    this.preferences = next
    this.publish()
    if (next.autoDownload && this.updateInfo) void this.downloadAvailable()
    return this.getStatus()
  }

  async downloadAvailable() {
    if (!this.supported || !this.updateInfo || this.downloading || this.phase === 'ready' || this.phase === 'verifying') return this.getStatus()
    if (this.preferences.deferDownloadsDuringGaming && this.gameActive()) {
      this.phase = 'waiting-for-workloads'; this.publish(); return this.getStatus()
    }
    this.downloading = true
    this.phase = 'downloading'; this.percent = 0; this.transferredBytes = 0; this.totalBytes = null; this.error = null; this.publish()
    try { await autoUpdater.downloadUpdate() }
    catch (error) { this.onError(error instanceof Error ? error : new Error('The update download failed.')) }
    finally { this.downloading = false }
    return this.getStatus()
  }

  async install() {
    if (!this.supported || this.phase !== 'ready') throw new Error('A verified update is not ready to install.')
    const workloads = this.workloads()
    if (workloads.length) { this.publish(); return { installed: false as const, workloads } }
    await this.beforeInstall()
    this.phase = 'installing'; this.publish()
    await app.whenReady()
    autoUpdater.quitAndInstall(false, true)
    return { installed: true as const, workloads: [] as UpdateWorkload[] }
  }

  stop() {
    if (this.timer) clearTimeout(this.timer)
    if (this.periodic) clearInterval(this.periodic)
    if (this.deferredDownloadTimer) clearInterval(this.deferredDownloadTimer)
    this.timer = null; this.periodic = null; this.deferredDownloadTimer = null
  }

  private onAvailable(info: UpdateInfo) {
    this.updateInfo = info
    this.latestVersion = info.version
    this.releaseNotes = safeReleaseNotes(info.releaseNotes)
    this.percent = null; this.transferredBytes = null; this.totalBytes = null; this.error = null
    this.phase = 'available'; this.publish()
    if (this.preferences.autoDownload) void this.downloadAvailable()
  }

  private onProgress(progress: ProgressInfo) {
    this.percent = Number.isFinite(progress.percent) ? Math.max(0, Math.min(100, progress.percent)) : null
    this.phase = this.percent !== null && this.percent >= 100 ? 'verifying' : 'downloading'
    this.transferredBytes = Number.isFinite(progress.transferred) ? progress.transferred : null
    this.totalBytes = Number.isFinite(progress.total) ? progress.total : null
    this.publish()
  }

  private onError(error: Error) {
    const details = error.message.slice(0, 500)
    if (/ENOSPC|disk full|not enough space/i.test(details)) this.error = 'There is not enough free disk space to download the update. Free space, then retry.'
    else if (/signature|sha512|invalid update info|installer version mismatch/i.test(details)) this.error = 'APX rejected the update because its metadata or publisher verification did not match. Your installed version was left in place.'
    else if (/ENOTFOUND|ECONN|ETIMEDOUT|network|socket/i.test(details)) this.error = 'APX could not reach the signed release feed. Check your connection and retry.'
    else this.error = details
    this.phase = 'failed'
    this.publish()
  }

  private async resumeDeferredDownload() {
    if (this.phase === 'waiting-for-workloads' && (!this.preferences.deferDownloadsDuringGaming || !this.gameActive())) void this.downloadAvailable()
  }

  private publish() {
    const window = this.window()
    if (window && !window.isDestroyed()) window.webContents.send('updates:status', this.getStatus())
  }

  private preferencesPath() { return path.join(app.getPath('userData'), 'update-preferences.json') }

  private async loadPreferences() {
    try {
      const input = JSON.parse(await readFile(this.preferencesPath(), 'utf8')) as unknown
      this.preferences = validateUpdatePreferences(input) ?? { ...DEFAULT_UPDATE_PREFERENCES }
    } catch { this.preferences = { ...DEFAULT_UPDATE_PREFERENCES } }
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
  }
}
