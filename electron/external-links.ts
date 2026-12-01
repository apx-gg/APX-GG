import { BrowserWindow, shell } from 'electron'
import { isTrustedAppUrl } from './permissions.js'

function openApprovedExternalUrl(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:') {
      void shell.openExternal(url.toString())
    }
  } catch {
    // Ignore malformed or unsupported navigation targets.
  }
}

export function installExternalLinkHandling(window: BrowserWindow, developmentUrl?: string) {
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (!isTrustedAppUrl(url, developmentUrl)) openApprovedExternalUrl(url)
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedAppUrl(url, developmentUrl)) {
      event.preventDefault()
      openApprovedExternalUrl(url)
    }
  })
}
