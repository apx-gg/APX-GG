import { app, BrowserWindow, session } from 'electron'

export function isTrustedAppUrl(value: string, developmentUrl?: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'apx:' && url.hostname === 'app') return true
    return Boolean(developmentUrl && url.origin === new URL(developmentUrl).origin)
  } catch {
    return false
  }
}

export async function configurePermissions(developmentUrl?: string) {
  await app.whenReady()
  const defaultSession = session.defaultSession

  defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const isMainWindow = webContents === BrowserWindow.getAllWindows()[0]?.webContents
    const trusted = isMainWindow && isTrustedAppUrl(details.requestingUrl, developmentUrl)
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
    const microphoneOnly = permission === 'media'
      && mediaTypes.includes('audio')
      && !mediaTypes.includes('video')
    callback(Boolean(trusted && microphoneOnly))
  })

  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const isMainWindow = !webContents || webContents === BrowserWindow.getAllWindows()[0]?.webContents
    const trusted = isMainWindow && isTrustedAppUrl(requestingOrigin, developmentUrl)
    return Boolean(trusted && permission === 'media' && details.mediaType === 'audio')
  })
}
