import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { registerAppProtocol } from './protocol.js'
import { configurePermissions, isTrustedAppUrl } from './permissions.js'
import { installExternalLinkHandling } from './external-links.js'
import { createSplashHtml } from './splash.js'

const here = __dirname
const developmentUrl = process.env.APX_ELECTRON_DEV_SERVER_URL

if (!developmentUrl) registerAppProtocol()

let mainWindow: BrowserWindow | null = null
let splashWindow: BrowserWindow | null = null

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

  if (developmentUrl) {
    const applicationUrl = `${developmentUrl.replace(/\/+$/, '')}/app`
    console.info(`[APX Desktop] Loading development renderer from ${applicationUrl}`)
    void mainWindow.loadURL(applicationUrl)
  } else {
    console.info('[APX Desktop] Loading packaged renderer.')
    void mainWindow.loadURL('apx://app/app')
  }

  mainWindow.on('closed', () => { mainWindow = null })
}

app.whenReady().then(async () => {
  await configurePermissions(developmentUrl)
  ipcMain.handle('desktop:get-info', (event) => {
    const frameUrl = event.senderFrame?.url ?? ''
    if (!isTrustedAppUrl(frameUrl, developmentUrl) || event.sender !== mainWindow?.webContents) {
      throw new Error('Untrusted desktop IPC sender')
    }
    return { version: app.getVersion(), platform: process.platform }
  })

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
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
