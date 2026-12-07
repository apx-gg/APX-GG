import { spawn } from 'node:child_process'
import { build } from 'esbuild'
import { mkdir, copyFile } from 'node:fs/promises'
import electronPath from 'electron'
import { createServer } from 'vite'
import { buildWindowStyle } from './build-window-style.mjs'

const host = '127.0.0.1'
// Keep the development origin stable. Electron scopes sign-in and Studio data to it.
const port = 5175
const url = `http://${host}:${port}`
let server
let desktop
let stopping = false

process.once('SIGINT', stopDesktop)
process.once('SIGTERM', stopDesktop)

try {
  await mkdir('electron-dist', { recursive: true })
  buildWindowStyle()
  for (const [entryPoint, outfile] of [
    ['electron/main.ts', 'electron-dist/main.cjs'],
    ['electron/preload.ts', 'electron-dist/preload.cjs'],
    ['electron/overlay-preload.ts', 'electron-dist/overlay-preload.cjs'],
  ]) {
    await build({ entryPoints: [entryPoint], outfile, bundle: true, platform: 'node', format: 'cjs', external: ['electron'], sourcemap: true })
  }
  await copyFile('src/assets/apx-mark.png', 'electron-dist/apx-mark.png')

  server = await createServer({ server: { host, port, strictPort: true } })
  await server.listen()
  server.printUrls()

  if (!stopping) {
    desktop = spawn(electronPath, ['.'], {
      stdio: 'inherit',
      env: { ...process.env, APX_ELECTRON_DEV_SERVER_URL: url },
    })
    process.exitCode = await new Promise((resolve, reject) => {
      desktop.once('error', reject)
      desktop.once('exit', (status) => resolve(status ?? (stopping ? 0 : 1)))
    })
  }
} catch (error) {
  const message = error instanceof Error ? error.message : 'Desktop development launch failed.'
  console.error(error?.code === 'EADDRINUSE' || message === `Port ${port} is already in use`
    ? `APX Desktop uses ${url} to preserve your local session. Close the app or dev server already using that port.`
    : message)
  process.exitCode = 1
} finally {
  await server?.close()
}

function stopDesktop() {
  stopping = true
  desktop?.kill()
}
