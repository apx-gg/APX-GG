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

export async function configurePermissions(developmentUrl?: string, getMainWindow: () => BrowserWindow | null = () => null) {
  await app.whenReady()
  const defaultSession = session.defaultSession

  defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const isMainWindow = webContents === getMainWindow()?.webContents
    const trusted = isMainWindow && isTrustedAppUrl(details.requestingUrl, developmentUrl)
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes ?? [] : []
    const individualDevice = permission === 'media' && mediaTypes.length === 1
      && (mediaTypes[0] === 'audio' || mediaTypes[0] === 'video')
    // The capture handler still requires a user gesture and an explicit source choice.
    const displayCapture = permission === 'display-capture' && mediaTypes.includes('video')
    callback(Boolean(trusted && (individualDevice || displayCapture)))
  })

  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const isMainWindow = webContents !== null && webContents === getMainWindow()?.webContents
    const trusted = isMainWindow && isTrustedAppUrl(requestingOrigin, developmentUrl)
    const captureDevice = permission === 'media' && (details.mediaType === 'audio' || details.mediaType === 'video')
    const screenCapture = permission === 'display-capture'
    return Boolean(trusted && (captureDevice || screenCapture))
  })
}
