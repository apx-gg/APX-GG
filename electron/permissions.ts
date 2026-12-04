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
    const microphoneOnly = permission === 'media'
      && mediaTypes.includes('audio')
      && !mediaTypes.includes('video')
    const screenVideoOnly = permission === 'display-capture'
      && mediaTypes.includes('video')
      && !mediaTypes.includes('audio')
    callback(Boolean(trusted && (microphoneOnly || screenVideoOnly)))
  })

  defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const isMainWindow = webContents !== null && webContents === getMainWindow()?.webContents
    const trusted = isMainWindow && isTrustedAppUrl(requestingOrigin, developmentUrl)
    const microphone = permission === 'media' && details.mediaType === 'audio'
    const screenCapture = permission === 'display-capture' && details.mediaType === 'video'
    return Boolean(trusted && (microphone || screenCapture))
  })
}
