import {deferred} from '../src/library/notifications.ts'
import { app, BrowserWindow, globalShortcut, Notification, screen, shell, type Display } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { interruptionSuppressed, OverlayEventQueue, OverlaySpeakers, overlayPlacement, recognizedGames, shortcutKey, type OverlayCategory, type OverlayEvent } from '../src/overlay/events.js'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  DEFAULT_OVERLAY_SETTINGS,
  EMPTY_OVERLAY_VOICE_SNAPSHOT,
  normalizeOverlaySettings,
  type OverlayAction,
  type OverlayDisplay,
  type OverlayLayoutDraft,
  type OverlayPreviewSample,
  type OverlaySettings,
  type OverlaySettingsPatch,
  type OverlayShortcutId,
  type OverlayShortcutStatus,
  type OverlayVoiceParticipant,
  type OverlayVoiceSnapshot,
} from '../src/overlay/types.js'

const BASE_WINDOW_WIDTH = 360
const BASE_WINDOW_HEIGHT = 320
const shortcutIds = Object.keys(DEFAULT_OVERLAY_SETTINGS.shortcuts) as OverlayShortcutId[]

export class OverlayManager {
  sessionQuiet='false'
  deferredCount=0
  onPolicyChange?:()=>void
  private mainWindow: BrowserWindow | null = null
  private overlayWindow: BrowserWindow | null = null
  private settings: OverlaySettings = structuredClone(DEFAULT_OVERLAY_SETTINGS)
  private voice: OverlayVoiceSnapshot = structuredClone(EMPTY_OVERLAY_VOICE_SNAPSHOT)
  private readonly voiceSources = new Map<string, OverlayVoiceSnapshot>()
  private shortcutStatuses: OverlayShortcutStatus = this.emptyShortcutStatuses()
  private registeredAccelerators = new Map<string, string>()
  private shortcutActions = new Map<string, OverlayShortcutId>()
  private shortcutWrites = Promise.resolve()
  private replay?: () => void
  private captureShortcut = false
  private interactive = false
  private visibleRequested = false
  private initialized = false
  private readonly events = new OverlayEventQueue()
  private readonly speakers = new OverlaySpeakers()
  private deadline?: ReturnType<typeof setTimeout>
  private idleRelease?: ReturnType<typeof setTimeout>
  private recording = false
  private canMarkHighlight = false
  private layoutPreview: OverlayPreviewSample | null = null
  private layoutDraft: Partial<OverlayLayoutDraft> = {}
  private highlightAt = -Infinity
  private recordAt = -Infinity
  private highlight?: () => void
  private record?: () => void
  private readonly notifications = new Set<Notification>()
  private foreground?: ChildProcess
  private game?: string
  private eventWrites = Promise.resolve()
  private displayRefreshListener: (() => void) | null = null
  private readonly developmentUrl?: string
  private readonly preloadPath: string

  constructor(here: string, developmentUrl?: string) {
    this.developmentUrl = developmentUrl
    this.preloadPath = path.join(here, 'overlay-preload.cjs')
  }

  async initialize(mainWindow: BrowserWindow) {
    this.mainWindow = mainWindow
    const [stored, history] = await Promise.all([
      readFile(this.settingsPath(), 'utf8').then(JSON.parse).catch(() => null),
      readFile(this.historyPath(), 'utf8').then(JSON.parse).catch(() => []),
    ])
    this.settings = normalizeOverlaySettings(stored)
    if (Array.isArray(history)) this.events.restore(history.filter((event) => event && typeof event.title === 'string' && typeof event.at === 'number'))
    this.initialized = true
    this.listenForDisplayChanges()
    this.visibleRequested = this.settings.enabled
    this.registerShortcuts()
    this.updateGameDetection()
    this.publishShortcutStatuses()
  }

  getSettings() {
    return structuredClone(this.settings)
  }

  getShortcutStatuses() {
    return structuredClone(this.shortcutStatuses)
  }

  setHighlightHandler(handler: () => void) { this.highlight = handler }
  setRecordingHandler(handler: () => void) { this.record = handler }
  setReplayHandler(handler: () => void) { this.replay = handler }
  setShortcutCapture(active: boolean) { this.captureShortcut = active }

  setRecording(recording: boolean) { this.recording = recording }
  get isRecording() { return this.recording }
  get isVoiceActive() { return this.voice.status !== 'idle' }
  get foregroundGame() { return this.game }
  get isOverlayVisible() { return this.overlayWindow?.isVisible() ?? false }

  setHighlightAvailable(available: boolean) {
    if (this.canMarkHighlight === available) return
    this.canMarkHighlight = available
    this.broadcast()
  }

  setLayoutPreview(sample: OverlayPreviewSample | null) {
    if (this.layoutPreview === sample) return
    this.layoutPreview = sample
    if (!sample) this.layoutDraft = {}
    if (sample && this.interactive) this.setInteractive(false)
    void this.refresh()
  }

  updateLayoutPreview(patch: Partial<OverlayLayoutDraft>) {
    if (!this.layoutPreview) return
    const current = normalizeOverlaySettings({ ...this.settings, ...this.layoutDraft, ...patch })
    for (const key of ['opacity', 'scale', 'positionX', 'positionY'] as const) {
      if (typeof patch[key] === 'number' && Number.isFinite(patch[key])) this.layoutDraft[key] = current[key]
    }
    this.applyPlacement()
    this.broadcast()
  }

  private shouldShowOverlay() {
    return Boolean(this.layoutPreview) || this.settings.enabled && this.visibleRequested && this.hasContent()
  }

  requestHighlightFromOverlay() {
    if (this.settings.enabled && this.visibleRequested && this.interactive && this.canMarkHighlight) this.highlight?.()
  }

  getEventHistory() { return this.events.history() }

  offerSocial(category: 'message' | 'friend' | 'community' | 'team' | 'call', id: string) {
    const delivery = this.settings.policy.delivery[category]
    if (!delivery) return this.shouldInterrupt(category)
    const titles = { message: 'New direct message', friend: 'Friend request update', community: 'Community update',
      team: 'Team update', call: 'Incoming voice call' }
    this.emit({ key: `social:${id}`, title: titles[category], detail: 'Open APX for details.', category, severity: 'info' })
    return false
  }

  shouldInterrupt(category: OverlayCategory, severity?: OverlayEvent['severity']) {
    if(deferred(this.sessionQuiet,category,severity))return false
    return !interruptionSuppressed(this.settings.policy, category, { now: Date.now(), recording: this.recording,
      gaming: Boolean(this.game && !this.settings.policy.gamingExceptions?.includes(this.game)), severity })
  }

  private updateGameDetection() {
    if (this.settings.policy.dnd !== 'gaming' || process.platform !== 'win32') {
      this.foreground?.kill()
      this.foreground = undefined
      this.game = undefined
      return
    }
    if (this.foreground) return
    const child = spawn(path.join(path.dirname(this.preloadPath), 'StyleMainWindow.exe'), ['--foreground', String(process.pid)],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    this.foreground = child
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (this.foreground === child) this.game = recognizedGames[line.trim().toLowerCase()]
    })
    const stopped = () => {
      if (this.foreground !== child) return
      this.foreground = undefined
      this.game = undefined
    }
    child.once('error', stopped)
    child.once('close', stopped)
  }

  emit(event: OverlayEvent) {
    const delivery = this.settings.policy.delivery[event.category]
    const suppressed = !this.shouldInterrupt(event.category, event.severity)
    const overlay = !suppressed && this.settings.enabled && this.visibleRequested && delivery !== 'desktop'
    if (!this.events.add(event, Date.now(), this.settings.durationMs, overlay)) return
    if(deferred(this.sessionQuiet,event.category,event.severity))this.deferredCount++
    if (event.severity !== 'info' || !['message', 'friend', 'team', 'community', 'call'].includes(event.category)) this.persistHistory()
    if (!suppressed && !overlay && (delivery === 'desktop' || event.severity === 'critical' ||
      event.category === 'highlight' && delivery === undefined || event.category === 'export' && delivery === undefined)) this.desktopNotice(event)
    if (!suppressed && event.category === 'highlight' && event.severity === 'info' && this.settings.highlightSound) {
      try { shell.beep() } catch { /* A sound failure does not change the saved marker. */ }
    }
    if (overlay) void this.refresh()
  }

  private historyPath() { return path.join(app.getPath('userData'), 'overlay-history.json') }

  private persistHistory() {
    const critical = this.events.history().filter((event) => event.severity !== 'info')
    this.eventWrites = this.eventWrites.then(async () => {
      const target = this.historyPath()
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(`${target}.tmp`, JSON.stringify(critical), { flush: true })
      await rename(`${target}.tmp`, target)
    }).catch((error) => console.warn('[APX Overlay] Could not save warning history.', error))
  }

  private desktopNotice(event: OverlayEvent) {
    if (!Notification.isSupported()) {
      this.mainWindow?.webContents.send('overlay:critical', event)
      return
    }
    const notice = new Notification({ title: event.title, body: event.detail ?? '', silent: true })
    this.notifications.add(notice)
    const dispose = () => { this.notifications.delete(notice) }
    notice.once('close', dispose)
    notice.once('click', dispose)
    notice.once('failed', () => {
      dispose()
      this.mainWindow?.webContents.send('overlay:critical', event)
    })
    try { notice.show() } catch {
      dispose()
      this.mainWindow?.webContents.send('overlay:critical', event)
    }
  }

  private hasContent() {
    const voice = this.settings.voiceHudEnabled && this.settings.voiceHudMode !== 'hidden' &&
      this.settings.policy.delivery.speaker !== 'history' &&
      this.voice.status === 'connected' && !this.voice.participants.find((person) => person.id === this.voice.currentUserId)?.deafened &&
      (this.settings.voiceHudMode === 'compact' ? this.speakers.visible(Date.now()).length : this.voice.participants.length) > 0
    return this.interactive || voice || this.events.active(Date.now()).length > 0
  }

  private async refresh() {
    clearTimeout(this.deadline)
    const now = Date.now()
    const next = Math.min(this.events.nextExpiry(now), this.speakers.nextChange(now))
    if (Number.isFinite(next)) this.deadline = setTimeout(() => { void this.refresh() }, Math.max(1, next - now))
    if (!this.shouldShowOverlay()) {
      this.overlayWindow?.hide()
      this.broadcast()
      if (this.overlayWindow && !this.idleRelease) {
        this.idleRelease = setTimeout(() => {
          this.idleRelease = undefined
          if (!this.shouldShowOverlay()) this.destroyOverlayWindow()
        }, 15_000)
      }
      return
    }
    clearTimeout(this.idleRelease)
    this.idleRelease = undefined
    await this.createOverlayWindow()
    this.showOverlay()
  }

  getSnapshot() {
    const currentUserId = this.voice.currentUserId
    const smooth = new Set(this.speakers.visible(Date.now()))
    return {
      settings: { ...this.getSettings(), ...this.layoutDraft },
      voice: {
        ...this.voice,
        sourceId: undefined,
        channelName: this.settings.streamerMode ? 'APX Voice' : this.voice.channelName,
        currentUserId: currentUserId ? 'self' : '',
        participants: this.voice.participants.map((participant, index) => {
          const isCurrentUser = participant.id === currentUserId
          return {
            ...participant,
            speaking: smooth.has(participant.id),
            id: isCurrentUser ? 'self' : `participant-${index}`,
            displayName: this.settings.streamerMode ? isCurrentUser ? 'You' : 'Player' : participant.displayName,
            avatarUrl: this.settings.streamerMode ? undefined : participant.avatarUrl,
          }
        }),
      },
      interactive: this.interactive,
      canMarkHighlight: this.canMarkHighlight,
      layoutPreview: this.layoutPreview,
      visible: this.shouldShowOverlay(),
      events: this.events.active(Date.now()),
    }
  }

  getDisplays(): OverlayDisplay[] {
    return screen.getAllDisplays().map((display, index) => ({
      id: String(display.id),
      label: `Display ${index + 1}${display.id === screen.getPrimaryDisplay().id ? ' · Primary' : ''}`,
      primary: display.id === screen.getPrimaryDisplay().id,
      scaleFactor: display.scaleFactor,
      width: display.workArea.width,
      height: display.workArea.height,
    }))
  }

  updateSettings(patch: OverlaySettingsPatch) {
    const update = this.shortcutWrites.then(() => this.applySettings(patch))
    this.shortcutWrites = update.then(() => undefined, () => undefined)
    return update
  }

  private async applySettings(patch: OverlaySettingsPatch) {
    const wasEnabled = this.settings.enabled
    const merged = {
      ...this.settings,
      ...patch,
      shortcuts: {
        ...this.settings.shortcuts,
        ...(patch.shortcuts ?? {}),
      },
    }
    const next = normalizeOverlaySettings(merged)
    const shortcutUpdate = this.prepareShortcuts(next, patch.shortcuts)
    try { await this.persistSettings(next) }
    catch (error) { shortcutUpdate.rollback(); throw error }
    this.settings = next
    if(patch.policy)this.onPolicyChange?.()
    for (const key of ['opacity', 'scale', 'positionX', 'positionY'] as const) {
      if (patch[key] === this.layoutDraft[key]) delete this.layoutDraft[key]
    }
    shortcutUpdate.commit()
    this.events.retainVisible((event) => this.shouldInterrupt(event.category, event.severity) && this.settings.policy.delivery[event.category] !== 'desktop')

    if (!this.settings.enabled) {
      this.visibleRequested = false
      this.setInteractive(false)
      if (!this.layoutPreview) this.destroyOverlayWindow()
    } else {
      if (!this.settings.interactiveEnabled && this.interactive) this.setInteractive(false)
      if (!wasEnabled) this.visibleRequested = true
      this.applyPlacement()
    }
    this.updateGameDetection()
    await this.refresh()
    this.broadcast()
    this.publishShortcutStatuses()
    return { settings: this.getSettings(), shortcuts: this.getShortcutStatuses() }
  }

  setVisible(visible: boolean) {
    if (!this.settings.enabled) return
    this.visibleRequested = visible
    if (visible) {
      void this.refresh()
    } else {
      this.setInteractive(false)
      this.overlayWindow?.hide()
    }
  }

  setInteractive(enabled: boolean) {
    const window = this.overlayWindow
    if (!enabled) {
      this.interactive = false
      if (window && !window.isDestroyed()) {
        window.setFocusable(false)
        window.setIgnoreMouseEvents(true, { forward: true })
        window.blur()
        void this.refresh()
      }
      this.broadcast()
      return
    }
    if (this.layoutPreview || !this.settings.enabled || !this.settings.interactiveEnabled) return
    if (!window || window.isDestroyed()) {
      void this.createOverlayWindow().then(() => { if (this.overlayWindow) this.setInteractive(true) })
      return
    }
    this.interactive = enabled
    window.setFocusable(true)
    window.setIgnoreMouseEvents(false)
    if (enabled) {
      this.visibleRequested = true
      window.show()
      window.focus()
    }
    this.broadcast()
  }

  updateVoiceSnapshot(value: unknown) {
    const input = value && typeof value === 'object' ? value as Partial<OverlayVoiceSnapshot> : {}
    const participants = Array.isArray(input.participants) ? input.participants.slice(0, 32).flatMap((item) => {
      if (!item || typeof item !== 'object') return []
      const participant = item as Partial<OverlayVoiceParticipant>
      if (typeof participant.id !== 'string' || participant.id.length > 128) return []
      return [{
        id: participant.id,
        displayName: safeText(participant.displayName, 'Player', 64),
        avatarUrl: safeAvatar(participant.avatarUrl),
        speaking: participant.speaking === true,
        muted: participant.muted === true,
        deafened: participant.deafened === true,
      }]
    }) : []
    const source = safeText(input.sourceId, 'voice', 128) || 'voice'
    const snapshot: OverlayVoiceSnapshot = {
      sourceId: source,
      status: input.status === 'connected' || input.status === 'connecting' ? input.status : 'idle',
      channelName: safeText(input.channelName, '', 80),
      currentUserId: typeof input.currentUserId === 'string' ? input.currentUserId.slice(0, 128) : '',
      participants,
    }
    this.voiceSources.delete(source)
    if (snapshot.status !== 'idle') this.voiceSources.set(source, snapshot)
    const active = [...this.voiceSources.values()]
    const next = active.findLast((entry) => entry.status === 'connected') ?? active.at(-1) ?? EMPTY_OVERLAY_VOICE_SNAPSHOT
    if (next.sourceId !== this.voice.sourceId) this.speakers.update([], [], Date.now())
    this.voice = next
    const visible = this.voice.participants
    const eligible = this.voice.status === 'connected' && !visible.find((person) => person.id === this.voice.currentUserId)?.deafened
    this.speakers.update(eligible ? visible.map((person) => person.id) : [],
      visible.filter((person) => person.speaking && !person.muted).map((person) => person.id), Date.now())
    void this.refresh()
  }

  requestVoiceAction(action: OverlayAction) {
    if (action !== 'toggle-microphone' && action !== 'toggle-deafen' && action !== 'leave-voice') return
    if (this.voice.status !== 'connected' || !this.settings.enabled || !this.mainWindow || this.mainWindow.isDestroyed()) return
    this.mainWindow.webContents.send('overlay:action', { action })
  }

  exitInteractive() {
    this.setInteractive(false)
  }

  hideFromOverlay() {
    this.setVisible(false)
  }

  shutdown() {
    this.layoutPreview = null
    this.layoutDraft = {}
    clearTimeout(this.deadline)
    this.speakers.update([], [], Date.now())
    this.voiceSources.clear()
    this.voice = EMPTY_OVERLAY_VOICE_SNAPSHOT
    this.foreground?.kill()
    this.foreground = undefined
    this.game = undefined
    this.unregisterShortcuts()
    this.destroyOverlayWindow()
    if (this.displayRefreshListener) {
      screen.removeListener('display-added', this.displayRefreshListener)
      screen.removeListener('display-removed', this.displayRefreshListener)
      screen.removeListener('display-metrics-changed', this.displayRefreshListener)
      this.displayRefreshListener = null
    }
    this.mainWindow = null
    this.initialized = false
  }

  private settingsPath() {
    return path.join(app.getPath('userData'), 'overlay-settings.json')
  }

  private async persistSettings(settings: OverlaySettings) {
    const target = this.settingsPath()
    await mkdir(path.dirname(target), { recursive: true })
    const temporary = `${target}.tmp`
    await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    await rename(temporary, target)
  }

  private async createOverlayWindow() {
    if (!this.initialized || (!this.settings.enabled && !this.layoutPreview)) return
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) return

    const window = new BrowserWindow({
      width: Math.round(BASE_WINDOW_WIDTH * this.settings.scale),
      height: Math.round(BASE_WINDOW_HEIGHT * this.settings.scale),
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      show: false,
      focusable: false,
      alwaysOnTop: true,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    })
    this.overlayWindow = window
    if (process.platform === 'win32' || process.platform === 'darwin') window.setContentProtection(true)
    window.setMenuBarVisibility(false)
    window.setIgnoreMouseEvents(true, { forward: true })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event, url) => {
      if (!this.isOverlayUrl(url)) event.preventDefault()
    })
    window.webContents.on('did-finish-load', () => {
      this.broadcast()
      this.showOverlay()
    })
    window.on('ready-to-show', () => this.showOverlay())
    window.webContents.on('did-stop-loading', () => this.showOverlay())
    window.webContents.on('render-process-gone', () => {
      if (this.overlayWindow !== window) return
      for (const event of this.events.active(Date.now(), false)) {
        if (event.severity === 'critical') this.desktopNotice(event)
      }
      this.destroyOverlayWindow()
    })
    window.on('moved', () => this.saveMovedPosition())
    window.on('closed', () => {
      if (this.overlayWindow === window) this.overlayWindow = null
      this.interactive = false
    })

    const overlayUrl = this.developmentUrl
      ? `${this.developmentUrl.replace(/\/+$/, '')}/overlay.html`
      : 'apx://app/overlay.html'
    try {
      await window.loadURL(overlayUrl)
      this.applyPlacement()
      this.showOverlay()
    } catch (cause) {
      console.error('[APX Overlay] The overlay renderer could not be loaded.', cause)
      if (!window.isDestroyed()) window.destroy()
      if (this.overlayWindow === window) this.overlayWindow = null
      for (const event of this.events.active(Date.now(), false)) {
        if (event.severity === 'critical') this.desktopNotice(event)
      }
    }
  }

  private isOverlayUrl(value: string) {
    try {
      const url = new URL(value)
      if (url.protocol === 'apx:' && url.hostname === 'app') return url.pathname === '/overlay.html'
      if (!this.developmentUrl) return false
      return url.origin === new URL(this.developmentUrl).origin && url.pathname === '/overlay.html'
    } catch {
      return false
    }
  }

  private showOverlay() {
    const window = this.overlayWindow
    if (!this.shouldShowOverlay() || !window || window.isDestroyed() || !window.webContents.getURL()) return
    this.applyPlacement()
    if (this.interactive) window.show()
    else if (!window.isVisible()) window.showInactive()
    this.broadcast()
  }

  private destroyOverlayWindow() {
    clearTimeout(this.idleRelease)
    this.idleRelease = undefined
    const window = this.overlayWindow
    this.overlayWindow = null
    this.interactive = false
    if (window && !window.isDestroyed()) window.destroy()
  }

  private targetDisplay(): Display {
    const displays = screen.getAllDisplays()
    return this.settings.monitorId === 'primary'
      ? screen.getPrimaryDisplay()
      : displays.find((display) => String(display.id) === this.settings.monitorId) ?? screen.getPrimaryDisplay()
  }

  private applyPlacement() {
    const window = this.overlayWindow
    if (!window || window.isDestroyed()) return
    const layout = { ...this.settings, ...this.layoutDraft }
    const width = Math.round(BASE_WINDOW_WIDTH * layout.scale)
    const height = Math.round(BASE_WINDOW_HEIGHT * layout.scale)
    const display = this.targetDisplay()
    const area = display.workArea
    const first = this.events.active(Date.now())[0]
    const sample = this.layoutPreview
    const corner = sample ? sample === 'speaker' || sample === 'speakers' ? null
      : sample === 'storage' || sample === 'failure' ? layout.warningCorner : layout.notificationCorner
      : this.interactive || !first ? null : first.severity === 'info' ? layout.notificationCorner : layout.warningCorner
    const x = corner ? Number(corner.endsWith('right')) : layout.positionX
    const y = corner ? Number(corner.startsWith('bottom')) : layout.positionY
    const next = overlayPlacement(area, { width, height }, x, y)
    const current = window.getBounds()
    if (next.x !== current.x || next.y !== current.y || next.width !== current.width || next.height !== current.height) window.setBounds(next)
    if (window.webContents.getZoomFactor() !== layout.scale) window.webContents.setZoomFactor(layout.scale)
  }

  private saveMovedPosition() {
    if (!this.interactive || !this.overlayWindow || this.overlayWindow.isDestroyed()) return
    const bounds = this.overlayWindow.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const area = display.workArea
    const expected = overlayPlacement(area, bounds, this.settings.positionX, this.settings.positionY)
    if (display.id === this.targetDisplay().id && bounds.x === expected.x && bounds.y === expected.y) return
    const maxX = Math.max(1, area.width - bounds.width)
    const maxY = Math.max(1, area.height - bounds.height)
    const positionX = Math.min(1, Math.max(0, (bounds.x - area.x) / maxX))
    const positionY = Math.min(1, Math.max(0, (bounds.y - area.y) / maxY))
    void this.updateSettings({ positionX, positionY, monitorId: String(display.id) })
      .catch((cause) => console.error('[APX Overlay] Could not save overlay position.', cause))
  }

  private listenForDisplayChanges() {
    const refresh = () => {
      const available = screen.getAllDisplays().some((display) => String(display.id) === this.settings.monitorId)
      if (!available && this.settings.monitorId !== 'primary') {
        this.settings = { ...this.settings, monitorId: 'primary' }
        void this.persistSettings(this.settings).catch((cause) => console.error('[APX Overlay] Could not save display settings.', cause))
      }
      this.applyPlacement()
      this.broadcast()
    }
    this.displayRefreshListener = refresh
    screen.on('display-added', refresh)
    screen.on('display-removed', refresh)
    screen.on('display-metrics-changed', refresh)
  }

  private registerShortcuts() {
    this.prepareShortcuts(this.settings).commit()
  }

  private prepareShortcuts(settings: OverlaySettings, changed?: OverlaySettingsPatch['shortcuts']) {
    const statuses = this.emptyShortcutStatuses()
    const claimed = new Map<string, OverlayShortcutId>()
    const added = new Map<string, string>()
    const mac = process.platform === 'darwin'
    const rollback = () => { for (const accelerator of added.values()) globalShortcut.unregister(accelerator) }
    const bindings = new Map<string, OverlayShortcutId>()
    for (const id of shortcutIds) {
      const setting = settings.shortcuts[id]
      statuses[id] = { enabled: setting.enabled, accelerator: setting.accelerator, registered: false }
      if (!setting.enabled || !setting.accelerator.trim()) continue
      const key = shortcutKey(setting.accelerator, mac)
      const previous = claimed.get(key)
      if (previous) {
        if (changed?.[id] || changed?.[previous]) { rollback(); throw new Error(`${setting.accelerator} is already assigned to another APX action.`) }
        continue
      }
      claimed.set(key, id)
      const eligible = settings.enabled || id === 'markHighlight' || id === 'toggleRecording' || id === 'saveReplay'
      if (!eligible && !changed?.[id]) continue
      try {
        const accelerator = setting.accelerator.trim()
        if (!this.registeredAccelerators.has(key)) {
          if (!globalShortcut.register(accelerator, () => {
            if (this.captureShortcut && this.mainWindow?.isFocused()) {
              this.mainWindow.webContents.send('overlay:captured-shortcut', accelerator)
              return
            }
            const action = this.shortcutActions.get(key)
            if (action) this.handleShortcut(action)
          })) throw new Error('Registration failed')
          added.set(key, accelerator)
        }
        if (eligible) bindings.set(key, id)
        statuses[id].registered = eligible
      } catch (cause) {
        if (changed?.[id]) { rollback(); throw new Error(`${setting.accelerator} could not be registered. It may be reserved or in use by another app.`) }
        console.warn(`[APX Overlay] Shortcut ${id} could not be registered.`, cause)
      }
    }
    return { rollback, commit: () => {
      for (const [key, accelerator] of [...this.registeredAccelerators, ...added]) {
        if (bindings.has(key)) this.registeredAccelerators.set(key, accelerator)
        else { globalShortcut.unregister(accelerator); this.registeredAccelerators.delete(key) }
      }
      this.shortcutActions = bindings
      this.shortcutStatuses = statuses
      this.publishShortcutStatuses()
    } }
  }

  private unregisterShortcuts() {
    this.captureShortcut = false
    for (const accelerator of this.registeredAccelerators.values()) globalShortcut.unregister(accelerator)
    this.registeredAccelerators.clear()
    this.shortcutActions.clear()
  }

  private handleShortcut(id: OverlayShortcutId) {
    if (id === 'saveReplay') { this.replay?.(); return }
    if (id === 'toggleRecording') {
      const now = performance.now()
      const elapsed = now - this.recordAt
      this.recordAt = now
      if (elapsed >= 600) this.record?.()
      return
    }
    if (id === 'markHighlight') {
      const now = performance.now()
      const elapsed = now - this.highlightAt
      this.highlightAt = now
      if (elapsed >= 350) this.highlight?.()
      return
    }
    if (id === 'emergencyClose') {
      this.visibleRequested = false
      this.setLayoutPreview(null)
      this.setInteractive(false)
      this.overlayWindow?.hide()
      return
    }
    if (id === 'toggleInteractive') {
      if (!this.settings.interactiveEnabled) return
      if (!this.overlayWindow || this.overlayWindow.isDestroyed()) void this.createOverlayWindow().then(() => this.setInteractive(true))
      else this.setInteractive(!this.interactive)
      return
    }
    if (id === 'toggleHud') {
      this.setVisible(!this.visibleRequested)
      return
    }
    this.requestVoiceAction(id === 'muteMicrophone' ? 'toggle-microphone' : 'toggle-deafen')
  }

  private broadcast() {
    const window = this.overlayWindow
    if (!window || window.isDestroyed() || window.webContents.isLoading()) return
    window.webContents.send('overlay:snapshot', this.getSnapshot())
  }

  private publishShortcutStatuses() {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) return
    this.mainWindow.webContents.send('overlay:shortcut-status', this.getShortcutStatuses())
  }

  private emptyShortcutStatuses(): OverlayShortcutStatus {
    return Object.fromEntries(shortcutIds.map((id) => [id, {
      enabled: DEFAULT_OVERLAY_SETTINGS.shortcuts[id].enabled,
      accelerator: DEFAULT_OVERLAY_SETTINGS.shortcuts[id].accelerator,
      registered: false,
    }])) as OverlayShortcutStatus
  }
}

function safeText(value: unknown, fallback: string, maxLength: number) {
  if (typeof value !== 'string') return fallback
  const clean = Array.from(value).filter((character) => {
    const code = character.charCodeAt(0)
    return code > 31 && code !== 127
  }).join('')
  return clean.trim().slice(0, maxLength)
}

function safeAvatar(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'data:' && value.startsWith('data:image/') ? value : undefined
  } catch {
    return undefined
  }
}
