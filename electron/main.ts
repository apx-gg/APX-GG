import { app, BrowserWindow, ipcMain, Menu } from 'electron'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { OverlayManager } from './OverlayManager.js'
import { ScreenCaptureManager } from './capture/ScreenCaptureManager.js'
import { StudioManager } from './studio/StudioManager.js'
import { registerAppProtocol } from './protocol.js'
import { configurePermissions, isTrustedAppUrl } from './permissions.js'
import { installExternalLinkHandling } from './external-links.js'
import { createSplashHtml } from './splash.js'
import type { OverlayAction, OverlaySettingsPatch } from '../src/overlay/types.js'

const here = __dirname
const developmentUrl = process.env.APX_ELECTRON_DEV_SERVER_URL

if (!developmentUrl) registerAppProtocol()

let mainWindow: BrowserWindow | null = null
let splashWindow: BrowserWindow | null = null
const overlayManager = new OverlayManager(here, developmentUrl)
const screenCaptureManager = new ScreenCaptureManager(() => mainWindow, (url) => isTrustedAppUrl(url, developmentUrl))
const studioManager = new StudioManager(() => mainWindow)

function isMainRenderer(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  return event.sender === mainWindow?.webContents
    && event.senderFrame === event.sender.mainFrame
    && isTrustedAppUrl(event.senderFrame.url, developmentUrl)
}

function isOverlayRenderer(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) {
  const overlay = BrowserWindow.getAllWindows().find((window) => window.webContents === event.sender)
  if (!overlay || overlay === mainWindow) return false
  try {
    const url = new URL(event.senderFrame?.url ?? '')
    const expectedPath = developmentUrl ? '/overlay.html' : '/overlay.html'
    return event.senderFrame === event.sender.mainFrame
      && (url.protocol === 'apx:' && url.hostname === 'app' || Boolean(developmentUrl && url.origin === new URL(developmentUrl).origin))
      && url.pathname === expectedPath
  } catch {
    return false
  }
}

function registerOverlayIpc() {
  const requireMain = (event: Electron.IpcMainInvokeEvent) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
  }

  ipcMain.handle('overlay:get-settings', (event) => {
    requireMain(event)
    return overlayManager.getSettings()
  })
  ipcMain.handle('overlay:get-displays', (event) => {
    requireMain(event)
    return overlayManager.getDisplays()
  })
  ipcMain.handle('overlay:get-shortcut-status', (event) => {
    requireMain(event)
    return overlayManager.getShortcutStatuses()
  })
  ipcMain.handle('overlay:update-settings', async (event, value: unknown) => {
    requireMain(event)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid overlay settings')
    return overlayManager.updateSettings(value as OverlaySettingsPatch)
  })
  ipcMain.handle('overlay:set-visible', (event, visible: unknown) => {
    requireMain(event)
    if (typeof visible !== 'boolean') throw new TypeError('Invalid overlay visibility')
    overlayManager.setVisible(visible)
  })
  ipcMain.handle('overlay:set-interactive', (event, interactive: unknown) => {
    requireMain(event)
    if (typeof interactive !== 'boolean') throw new TypeError('Invalid overlay interaction state')
    overlayManager.setInteractive(interactive)
  })
  ipcMain.handle('overlay:get-snapshot', (event) => {
    if (!isOverlayRenderer(event)) throw new Error('Untrusted overlay IPC sender')
    return overlayManager.getSnapshot()
  })
  ipcMain.on('overlay:publish-voice', (event, value: unknown) => {
    if (!isMainRenderer(event)) return
    overlayManager.updateVoiceSnapshot(value)
  })
  ipcMain.on('overlay:request-action', (event, value: { action?: OverlayAction } | null) => {
    if (!isOverlayRenderer(event)) return
    if (value?.action === 'toggle-microphone' || value?.action === 'toggle-deafen' || value?.action === 'leave-voice') overlayManager.requestVoiceAction(value.action)
  })
  ipcMain.on('overlay:hide', (event) => {
    if (isOverlayRenderer(event)) overlayManager.hideFromOverlay()
  })
  ipcMain.on('overlay:exit-interactive', (event) => {
    if (isOverlayRenderer(event)) overlayManager.exitInteractive()
  })
}

function registerScreenCaptureIpc() {
  ipcMain.handle('capture:resolve-source-picker', async (event, value: unknown) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted screen capture sender')
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid screen source response')
    const response = value as { requestId?: unknown; sourceId?: unknown }
    if (typeof response.requestId !== 'string' || response.requestId.length > 64
      || !(response.sourceId === null || typeof response.sourceId === 'string' && response.sourceId.length <= 300)) {
      throw new TypeError('Invalid screen source response')
    }
    await screenCaptureManager.resolveRequest(response.requestId, response.sourceId)
  })
}

function registerStudioIpc() {
  const requireMain = (event: Electron.IpcMainInvokeEvent) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
  }
  ipcMain.handle('studio:get-snapshot', (event) => {
    requireMain(event)
    return studioManager.getSnapshot()
  })
  ipcMain.handle('studio:update-settings', (event, value: unknown) => {
    requireMain(event)
    return studioManager.updateSettings(value)
  })
  ipcMain.handle('studio:choose-recordings-directory', (event) => {
    requireMain(event)
    return studioManager.chooseRecordingsDirectory()
  })
  ipcMain.handle('studio:open-recordings-directory', (event) => {
    requireMain(event)
    return studioManager.openRecordingsDirectory()
  })
}

async function createSplash() {
  const logo = await readFile(path.join(here, 'apx-mark.png'))
  splashWindow = new BrowserWindow({
    width: 480,
    height: 460,
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    frame: false,
    show: true,
    center: true,
    backgroundColor: '#080808',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  splashWindow.setMenuBarVisibility(false)
  await splashWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(createSplashHtml(logo.toString('base64')))}`)
  splashWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  splashWindow.webContents.on('will-navigate', (event) => event.preventDefault())
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#080808',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow.setMenuBarVisibility(false)

  installExternalLinkHandling(mainWindow, developmentUrl)

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow) return
    console.info('[APX Desktop] Renderer is ready; showing the application window.')
    mainWindow.show()
    const splash = splashWindow
    splashWindow = null
    if (!splash || splash.isDestroyed()) return
    void splash.webContents.executeJavaScript(`new Promise((resolve) => {
      document.body.addEventListener('transitionend', (event) => {
        if (event.target === document.body) resolve();
      }, { once: true });
      document.body.classList.add('leaving');
    })`).then(() => {
      if (!splash.isDestroyed()) splash.close()
    }).catch(() => {
      if (!splash.isDestroyed()) splash.close()
    })
  })

  mainWindow.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
    if (isMainFrame && code !== -3) console.error(`[APX Desktop] Renderer failed to load (${code}): ${description} [${url}]`)
  })
  mainWindow.webContents.on('render-process-gone', () => screenCaptureManager.cancelPending())

  if (developmentUrl) {
    const applicationUrl = `${developmentUrl.replace(/\/+$/, '')}/app`
    console.info(`[APX Desktop] Loading development renderer from ${applicationUrl}`)
    void mainWindow.loadURL(applicationUrl)
  } else {
    console.info('[APX Desktop] Loading packaged renderer.')
    void mainWindow.loadURL('apx://app/app')
  }

  void overlayManager.initialize(mainWindow)
  mainWindow.on('closed', () => {
    screenCaptureManager.cancelPending()
    mainWindow = null
    overlayManager.shutdown()
  })
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  await configurePermissions(developmentUrl, () => mainWindow)
  screenCaptureManager.initialize()
  ipcMain.handle('desktop:get-info', (event) => {
    if (!isMainRenderer(event)) throw new Error('Untrusted desktop IPC sender')
    return { version: app.getVersion(), platform: process.platform }
  })
  registerOverlayIpc()
  registerScreenCaptureIpc()
  registerStudioIpc()

  await createSplash()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createSplash().then(createWindow)
    }
  })
})

app.on('before-quit', () => {
  if (splashWindow && !splashWindow.isDestroyed()) splashWindow.destroy()
  splashWindow = null
  overlayManager.shutdown()
  screenCaptureManager.shutdown()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
