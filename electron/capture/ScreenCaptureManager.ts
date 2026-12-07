import { randomUUID } from 'node:crypto'
import { desktopCapturer, screen, session, type DesktopCapturerSource, type DisplayMediaRequestHandlerHandlerRequest } from 'electron'
import type { ScreenCaptureSource } from '../../src/live/types/screenShare.js'

type CaptureResponse = (streams: { video: DesktopCapturerSource; audio?: 'loopback' } | null) => void

type PendingCapture = {
  callback: CaptureResponse
  sources: Map<string, DesktopCapturerSource>
  timeout: NodeJS.Timeout
  systemAudioAvailable: boolean
}

export class ScreenCaptureManager {
  private readonly pending = new Map<string, PendingCapture>()
  private readonly getMainWindow: () => Electron.BrowserWindow | null
  private readonly isTrustedOrigin: (value: string) => boolean

  constructor(getMainWindow: () => Electron.BrowserWindow | null, isTrustedOrigin: (value: string) => boolean) {
    this.getMainWindow = getMainWindow
    this.isTrustedOrigin = isTrustedOrigin
  }

  initialize() {
    session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      void this.handleRequest(request, callback)
    })
  }

  async resolveRequest(requestId: string, sourceId: string | null, includeSystemAudio: boolean) {
    const pending = this.pending.get(requestId)
    if (!pending) throw new Error('This screen source selection has expired.')
    if (sourceId === null) {
      this.complete(requestId, null)
      return
    }
    const source = pending.sources.get(sourceId)
    if (!source) throw new Error('Choose one of the available APX screen sources.')
    this.complete(requestId, includeSystemAudio && pending.systemAudioAvailable
      ? { video: source, audio: 'loopback' }
      : { video: source })
  }

  cancelPending() {
    for (const requestId of this.pending.keys()) this.complete(requestId, null)
  }

  shutdown() {
    this.cancelPending()
    session.defaultSession.setDisplayMediaRequestHandler(null)
  }

  private async handleRequest(request: DisplayMediaRequestHandlerHandlerRequest, callback: CaptureResponse) {
    const window = this.getMainWindow()
    if (!window || window.isDestroyed() || !request.videoRequested || !request.userGesture
      || request.frame !== window.webContents.mainFrame || !this.isTrustedOrigin(request.securityOrigin)) {
      callback(null)
      return
    }

    // Only one capture picker can be pending. A second request is denied instead
    // of silently replacing the user's first selection.
    if (this.pending.size) {
      callback(null)
      return
    }

    try {
      const sources = await desktopCapturer.getSources({
        types: ['window', 'screen'],
        thumbnailSize: { width: 360, height: 203 },
        fetchWindowIcons: true,
      })
      if (window.isDestroyed() || this.getMainWindow()?.webContents !== window.webContents || !sources.length) {
        callback(null)
        return
      }

      const requestId = randomUUID()
      const boundedSources = sources.slice(0, 32)
      const sourceMap = new Map(boundedSources.map((source) => [source.id, source]))
      const displays = screen.getAllDisplays()
      const publicSources: ScreenCaptureSource[] = boundedSources.map((source) => {
        const isDisplay = source.id.startsWith('screen:')
        const display = isDisplay ? displays.find((candidate) => String(candidate.id) === source.display_id) : undefined
        const thumbnailDataUrl = source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL()
        const appIconDataUrl = !isDisplay && source.appIcon && !source.appIcon.isEmpty() ? source.appIcon.toDataURL() : undefined
        return {
          id: source.id,
          kind: isDisplay ? 'display' : 'application',
          title: source.name.slice(0, 100) || (isDisplay ? 'Display' : 'Application window'),
          thumbnailDataUrl,
          appIconDataUrl,
          resolution: display ? `${display.size.width} × ${display.size.height}` : undefined,
        }
      })

      const timeout = setTimeout(() => this.complete(requestId, null), 90_000)
      const systemAudioAvailable = request.audioRequested && process.platform === 'win32'
      this.pending.set(requestId, { callback, sources: sourceMap, timeout, systemAudioAvailable })
      window.webContents.send('capture:source-picker-request', { requestId, purpose: request.audioRequested ? 'studio' : 'share', systemAudioAvailable, sources: publicSources })
    } catch {
      callback(null)
    }
  }

  private complete(requestId: string, result: Parameters<CaptureResponse>[0]) {
    const pending = this.pending.get(requestId)
    if (!pending) return
    this.pending.delete(requestId)
    clearTimeout(pending.timeout)
    pending.callback(result)
  }
}
