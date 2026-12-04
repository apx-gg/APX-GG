import { app, BrowserWindow, globalShortcut, screen, type Display } from 'electron'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  DEFAULT_OVERLAY_SETTINGS,
  EMPTY_OVERLAY_VOICE_SNAPSHOT,
  normalizeOverlaySettings,
  type OverlayAction,
  type OverlayDisplay,
  type OverlaySettings,
  type OverlaySettingsPatch,
  type OverlayShortcutId,
  type OverlayShortcutStatus,
  type OverlayVoiceParticipant,
  type OverlayVoiceSnapshot,
} from '../src/overlay/types.js'

const BASE_WINDOW_WIDTH = 360
const BASE_WINDOW_HEIGHT = 320
const shortcutIds: OverlayShortcutId[] = ['toggleInteractive', 'toggleHud', 'muteMicrophone', 'toggleDeafen', 'emergencyClose']

export class OverlayManager {
  private mainWindow: BrowserWindow | null = null
  private overlayWindow: BrowserWindow | null = null
  private settings: OverlaySettings = structuredClone(DEFAULT_OVERLAY_SETTINGS)
  private voice: OverlayVoiceSnapshot = structuredClone(EMPTY_OVERLAY_VOICE_SNAPSHOT)
  private shortcutStatuses: OverlayShortcutStatus = this.emptyShortcutStatuses()
  private registeredAccelerators = new Set<string>()
  private interactive = false
  private visibleRequested = false
  private initialized = false
  private displayRefreshListener: (() => void) | null = null
  private readonly developmentUrl?: string
  private readonly preloadPath: string

  constructor(here: string, developmentUrl?: string) {
    this.developmentUrl = developmentUrl
    this.preloadPath = path.join(here, 'overlay-preload.cjs')
  }

  async initialize(mainWindow: BrowserWindow) {
    this.mainWindow = mainWindow
    try {
      const stored = JSON.parse(await readFile(this.settingsPath(), 'utf8')) as unknown
      this.settings = normalizeOverlaySettings(stored)
    } catch {
      this.settings = normalizeOverlaySettings(DEFAULT_OVERLAY_SETTINGS)
    }
    this.initialized = true
    this.listenForDisplayChanges()
    if (this.settings.enabled) {
      this.visibleRequested = true
      this.registerShortcuts()
      await this.createOverlayWindow()
    }
    this.publishShortcutStatuses()
  }

  getSettings() {
    return structuredClone(this.settings)
  }

  getShortcutStatuses() {
    return structuredClone(this.shortcutStatuses)
  }

  getSnapshot() {
    const currentUserId = this.voice.currentUserId
    return {
      settings: this.getSettings(),
      voice: {
        ...this.voice,
        channelName: this.settings.streamerMode ? 'APX Voice' : this.voice.channelName,
        currentUserId: currentUserId ? 'self' : '',
        participants: this.voice.participants.map((participant, index) => {
          const isCurrentUser = participant.id === currentUserId
          return {
            ...participant,
            id: isCurrentUser ? 'self' : `participant-${index}`,
            displayName: this.settings.streamerMode ? isCurrentUser ? 'You' : 'Player' : participant.displayName,
            avatarUrl: this.settings.streamerMode ? undefined : participant.avatarUrl,
          }
        }),
      },
      interactive: this.interactive,
      visible: this.visibleRequested,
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

  async updateSettings(patch: OverlaySettingsPatch) {
    const merged = {
      ...this.settings,
      ...patch,
      shortcuts: {
        ...this.settings.shortcuts,
        ...(patch.shortcuts ?? {}),
      },
    }
    const next = normalizeOverlaySettings(merged)
    await this.persistSettings(next)
    this.settings = next

    if (!this.settings.enabled) {
      this.visibleRequested = false
      this.setInteractive(false)
      this.unregisterShortcuts()
      this.destroyOverlayWindow()
    } else {
      if (!this.settings.interactiveEnabled && this.interactive) this.setInteractive(false)
      this.registerShortcuts()
      await this.createOverlayWindow()
      this.visibleRequested = true
      this.showOverlay()
      this.applyPlacement()
    }
    this.broadcast()
    this.publishShortcutStatuses()
    return { settings: this.getSettings(), shortcuts: this.getShortcutStatuses() }
  }

  setVisible(visible: boolean) {
    if (!this.settings.enabled) return
    this.visibleRequested = visible
    if (visible) {
      void this.createOverlayWindow().then(() => this.showOverlay())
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
        if (this.visibleRequested) window.showInactive()
        else window.hide()
      }
      this.broadcast()
      return
    }
    if (!this.settings.enabled || !this.settings.interactiveEnabled || !window || window.isDestroyed()) return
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
    this.voice = {
      status: input.status === 'connected' || input.status === 'connecting' ? input.status : 'idle',
      channelName: safeText(input.channelName, '', 80),
      currentUserId: typeof input.currentUserId === 'string' ? input.currentUserId.slice(0, 128) : '',
      participants,
    }
    this.broadcast()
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
    if (!this.initialized || !this.settings.enabled) return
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
    window.setMenuBarVisibility(false)
    window.setIgnoreMouseEvents(true, { forward: true })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event, url) => {
      if (!this.isOverlayUrl(url)) event.preventDefault()
    })
    window.webContents.on('did-finish-load', () => this.broadcast())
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
      if (this.visibleRequested) this.showOverlay()
    } catch (cause) {
      console.error('[APX Overlay] The overlay renderer could not be loaded.', cause)
      if (!window.isDestroyed()) window.destroy()
      if (this.overlayWindow === window) this.overlayWindow = null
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
    if (!this.visibleRequested || !window || window.isDestroyed()) return
    this.applyPlacement()
    window.setIgnoreMouseEvents(!this.interactive, this.interactive ? undefined : { forward: true })
    if (this.interactive) window.show()
    else window.showInactive()
    this.broadcast()
  }

  private destroyOverlayWindow() {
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
    const width = Math.round(BASE_WINDOW_WIDTH * this.settings.scale)
    const height = Math.round(BASE_WINDOW_HEIGHT * this.settings.scale)
    const display = this.targetDisplay()
    const area = display.workArea
    const x = area.x + Math.round(Math.max(0, area.width - width) * this.settings.positionX)
    const y = area.y + Math.round(Math.max(0, area.height - height) * this.settings.positionY)
    window.setBounds({ x, y, width, height })
    window.webContents.setZoomFactor(this.settings.scale)
  }

  private saveMovedPosition() {
    if (!this.interactive || !this.overlayWindow || this.overlayWindow.isDestroyed()) return
    const bounds = this.overlayWindow.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const area = display.workArea
    const maxX = Math.max(1, area.width - bounds.width)
    const maxY = Math.max(1, area.height - bounds.height)
    const positionX = Math.min(1, Math.max(0, (bounds.x - area.x) / maxX))
    const positionY = Math.min(1, Math.max(0, (bounds.y - area.y) / maxY))
    this.settings = { ...this.settings, positionX, positionY, monitorId: String(display.id) }
    void this.persistSettings(this.settings).catch((cause) => console.error('[APX Overlay] Could not save overlay position.', cause))
    this.broadcast()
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
    this.unregisterShortcuts()
    const statuses = this.emptyShortcutStatuses()
    for (const id of shortcutIds) {
      const setting = this.settings.shortcuts[id]
      statuses[id] = { enabled: setting.enabled, accelerator: setting.accelerator, registered: false }
      if (!this.settings.enabled || !setting.enabled || !setting.accelerator.trim()) continue
      try {
        const registered = globalShortcut.register(setting.accelerator.trim(), () => this.handleShortcut(id))
        statuses[id].registered = registered
        if (registered) this.registeredAccelerators.add(setting.accelerator.trim())
      } catch (cause) {
        console.warn(`[APX Overlay] Shortcut ${id} could not be registered.`, cause)
      }
    }
    this.shortcutStatuses = statuses
    this.publishShortcutStatuses()
  }

  private unregisterShortcuts() {
    for (const accelerator of this.registeredAccelerators) globalShortcut.unregister(accelerator)
    this.registeredAccelerators.clear()
  }

  private handleShortcut(id: OverlayShortcutId) {
    if (id === 'emergencyClose') {
      this.visibleRequested = false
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
