import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const require = createRequire(import.meta.url)
const electronPackage = dirname(require.resolve('electron/package.json'))
const electronBinary = join(electronPackage, 'dist', 'electron.exe')
const viteCli = join(root, 'node_modules', 'vite', 'bin', 'vite.js')

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close((error) => error ? reject(error) : resolve(address.port))
    })
  })
}

async function waitForVite(url, processHandle) {
  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null) throw new Error('Vite exited before the output verification page started.')
    try { if ((await fetch(url)).ok) return }
    catch { /* Wait for the local server to bind. */ }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error('Vite did not start in time for the output verification run.')
}

const port = await availablePort()
const testDirectory = await mkdtemp(join(tmpdir(), 'apx-studio-output-test-'))
const electronApp = join(testDirectory, 'electron-app')
await mkdir(electronApp)
const mainSource = `
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
app.setPath('userData', path.join(__dirname, 'profile'))
app.whenReady().then(() => {
  const window = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false, contextIsolation: false, nodeIntegration: true } })
  const fail = (error) => { console.error('APX_STUDIO_OUTPUT_ERROR=' + (error?.stack || error)); app.exit(1) }
  window.webContents.on('render-process-gone', (_event, details) => fail(new Error('Renderer terminated: ' + JSON.stringify(details))))
  window.loadURL(process.env.APX_STUDIO_OUTPUT_URL).catch(fail)
  const deadline = Date.now() + 30_000
  const timer = setInterval(async () => {
    if (Date.now() > deadline) { clearInterval(timer); fail(new Error('Synthetic output verification timed out.')); return }
    try {
      const result = await window.webContents.executeJavaScript('window.__STUDIO_OUTPUT_RESULT || null')
      if (!result) return
      clearInterval(timer)
      console.log('APX_STUDIO_OUTPUT_RESULT=' + JSON.stringify(result))
      app.exit(result.ok ? 0 : 1)
    } catch (error) { clearInterval(timer); fail(error) }
  }, 250)
})
app.on('window-all-closed', () => app.quit())
`
await writeFile(join(electronApp, 'package.json'), JSON.stringify({ name: 'apx-output-verification', version: '1.0.0', main: 'main.cjs' }))
await writeFile(join(electronApp, 'main.cjs'), mainSource)

const vite = spawn(process.execPath, [viteCli, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
let viteErrors = ''
vite.stderr.on('data', (data) => { viteErrors += data.toString() })
let electron
try {
  const url = `http://127.0.0.1:${port}/tests/studio-output-verification.html`
  await waitForVite(url, vite)
  electron = spawn(electronBinary, [electronApp], {
    cwd: root,
    windowsHide: true,
    env: { ...process.env, APX_STUDIO_OUTPUT_URL: url, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  electron.stdout.on('data', (data) => { output += data.toString() })
  electron.stderr.on('data', (data) => { output += data.toString() })
  const result = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Electron output verification timed out.\n${output}`)), 40_000)
    electron.once('error', (error) => { clearTimeout(timeout); reject(error) })
    electron.once('exit', async (code) => {
      clearTimeout(timeout)
      const line = output.split(/\r?\n/).find((entry) => entry.includes('APX_STUDIO_OUTPUT_RESULT='))
      if (!line) { reject(new Error(`No decoded output result was returned (exit ${code}).\n${output}\n${viteErrors}`)); return }
      try { resolve({ code, result: JSON.parse(line.slice(line.indexOf('APX_STUDIO_OUTPUT_RESULT=') + 'APX_STUDIO_OUTPUT_RESULT='.length)) }) }
      catch (error) { reject(new Error(`Could not parse the verification report. ${error}`)) }
    })
  })
  console.log(JSON.stringify(result, null, 2))
  if (result.code !== 0 || !result.result.ok) process.exitCode = 1
} finally {
  electron?.kill()
  vite.kill()
  await rm(testDirectory, { recursive: true, force: true })
}
