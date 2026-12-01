import { app, protocol } from 'electron'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

protocol.registerSchemesAsPrivileged([{
  scheme: 'apx',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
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

export function registerAppProtocol() {
  app.whenReady().then(() => {
    protocol.handle('apx', async (request) => {
      const url = new URL(request.url)
      if (url.hostname !== 'app') return new Response('Not found', { status: 404 })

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
        return new Response(bytes, { headers: { 'content-type': mimeTypes[path.extname(resolvedPath)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' } })
      } catch {
        // BrowserRouter routes fall back to the packaged Vite entry point.
        if (path.extname(relativePath)) return new Response('Not found', { status: 404 })
        resolvedPath = path.join(root, 'index.html')
        try {
          const html = (await readFile(resolvedPath)).toString('utf8').replace('<head>', '<head><base href="apx://app/">')
          return new Response(html, { headers: { 'content-type': mimeTypes['.html'], 'x-content-type-options': 'nosniff' } })
        } catch {
          return new Response('APX renderer could not be loaded', { status: 500 })
        }
      }
    })
  })
}
