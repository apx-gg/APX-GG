import { spawn } from 'node:child_process'
import { build } from 'esbuild'
import { mkdir, copyFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import electronPath from 'electron'
import { buildWindowStyle } from './build-window-style.mjs'

const host = '127.0.0.1'
const preferredPort = 5173
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
let vite
let desktop

async function availablePort(startPort) {
  for (let port = startPort; port < startPort + 50; port += 1) {
    const available = await new Promise((resolve) => {
      const server = createServer()
      server.once('error', () => resolve(false))
      server.listen(port, host, () => server.close(() => resolve(true)))
    })
    if (available) return port
  }
  throw new Error('Could not find an available Vite development port.')
}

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

  const port = await availablePort(preferredPort)
  const url = `http://${host}:${port}`
  vite = spawn(npm, ['run', 'dev', '--', '--host', host, '--port', String(port), '--bypass-lock'], { stdio: 'inherit', shell: process.platform === 'win32' })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (vite.exitCode !== null) throw new Error('Vite exited before the development server became ready.')
    try {
      const response = await fetch(url)
      if (response.ok) break
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  if (Date.now() >= deadline) throw new Error(`Vite did not become ready at ${url}.`)

  desktop = spawn(electronPath, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, APX_ELECTRON_DEV_SERVER_URL: url },
  })
  desktop.on('exit', (code) => { process.exitCode = code ?? 0; vite?.kill() })
  vite.on('exit', (code) => { if (desktop && desktop.exitCode === null) { process.exitCode = code ?? 1; desktop.kill() } })
} catch (error) {
  vite?.kill()
  desktop?.kill()
  console.error(error instanceof Error ? error.message : 'Desktop development launch failed.')
  process.exitCode = 1
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { vite?.kill(signal); desktop?.kill(signal) })
}
