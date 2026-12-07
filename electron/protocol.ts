import { app, protocol } from 'electron'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { serveStudioLocalMedia } from './studio/StudioLocalMedia.js'

protocol.registerSchemesAsPrivileged([{
  scheme: 'apx',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}])

const rendererRoot = () => path.join(app.getAppPath(), 'dist')
const mimeTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}
const appContentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' https: wss:",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "media-src 'self' data: blob: https:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self' https:",
  "frame-ancestors 'none'",
].join('; ')

function responseHeaders(contentType: string) {
  const headers: Record<string, string> = {
    'content-type': contentType,
    'x-content-type-options': 'nosniff',
  }
  if (contentType.startsWith('text/html')) headers['content-security-policy'] = appContentSecurityPolicy
  return headers
}

export function registerAppProtocol(developmentUrl?: string) {
  app.whenReady().then(() => {
    protocol.handle('apx', async (request) => {
      const url = new URL(request.url)
      if (url.hostname !== 'app') return new Response('Not found', { status: 404 })
      if (url.pathname.startsWith('/_studio_media/')) return serveStudioLocalMedia(request, url.pathname.slice('/_studio_media/'.length), developmentUrl)
      if (developmentUrl) return new Response('Not found', { status: 404 })

      let relativePath: string
      try {
        relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, '')
      } catch {
        return new Response('Bad request', { status: 400 })
      }

      const root = rendererRoot()
      const requestedPath = path.resolve(root, relativePath || 'index.html')
      if (requestedPath !== root && !requestedPath.startsWith(`${root}${path.sep}`)) {
        return new Response('Forbidden', { status: 403 })
      }

      let resolvedPath = requestedPath
      try {
        let bytes = await readFile(resolvedPath)
        if (path.extname(resolvedPath) === '.html') {
          bytes = Buffer.from(bytes.toString('utf8').replace('<head>', '<head><base href="apx://app/">'))
        }
        const contentType = mimeTypes[path.extname(resolvedPath)] ?? 'application/octet-stream'
        return new Response(bytes, { headers: responseHeaders(contentType) })
      } catch {
        // BrowserRouter routes fall back to the packaged Vite entry point.
        if (path.extname(relativePath)) return new Response('Not found', { status: 404 })
        resolvedPath = path.join(root, 'index.html')
        try {
          const html = (await readFile(resolvedPath)).toString('utf8').replace('<head>', '<head><base href="apx://app/">')
          return new Response(html, { headers: responseHeaders(mimeTypes['.html']) })
        } catch {
          return new Response('APX renderer could not be loaded', { status: 500 })
        }
      }
    })
  })
}
