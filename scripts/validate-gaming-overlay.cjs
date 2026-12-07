// Run after npm run build with Electron on a visible Windows desktop.
const assert = require('node:assert/strict')
const { app, BrowserWindow, desktopCapturer, ipcMain, screen } = require('electron')
const { buildSync } = require('esbuild')
const { createServer } = require('node:http')
const { copyFileSync, createReadStream, mkdtempSync, writeFileSync } = require('node:fs')
const { execFile, spawn } = require('node:child_process')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const run = promisify(execFile)

const directory = mkdtempSync(path.join(tmpdir(), 'apx-overlay-fixture-'))
app.setPath('userData', directory)
for (const module of ['OverlayManager', 'overlay-preload']) {
  buildSync({ entryPoints: [`electron/${module}.ts`], outfile: path.join(directory, `${module}.cjs`),
    bundle: true, platform: 'node', external: ['electron'] })
}
const { OverlayManager } = require(path.join(directory, 'OverlayManager.cjs'))
const server = createServer((request, response) => {
  const file = request.url === '/overlay.html' || /^\/assets\/[\w.-]+\.(?:js|css)$/.test(request.url) ? request.url.slice(1) : null
  if (!file) { response.end('<body style="background:#18181b">Gaming overlay fixture</body>'); return }
  response.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html')
  const reader = createReadStream(path.resolve('dist', file))
  reader.on('error', () => { response.statusCode = 404; response.end() })
  reader.pipe(response)
})

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(read) {
  for (let index = 0; index < 100; index++) {
    const result = await read()
    if (result) return result
    await sleep(50)
  }
  throw new Error('Timed out waiting for overlay state.')
}

async function measure(pid) {
  const before = app.getAppMetrics().find((entry) => entry.pid === pid)?.cpu.cumulativeCPUUsage
  const start = performance.now()
  await sleep(1500)
  const metrics = app.getAppMetrics()
  const renderer = metrics.find((entry) => entry.pid === pid)
  const used = renderer?.cpu.cumulativeCPUUsage
  const cpuCorePercent = typeof before === 'number' && typeof used === 'number'
    ? Math.max(0, used - before) * 100_000 / (performance.now() - start) : null
  const gpu = metrics.find((entry) => entry.type === 'GPU')
  const sharedGpu3DPercent = process.platform === 'win32' && Number.isSafeInteger(gpu?.pid)
    ? await run('powershell.exe', ['-NoProfile', '-Command',
      `$totals = Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine | Where-Object Name -like 'pid_${gpu.pid}_*engtype_3D*'; if ($totals) { ($totals | Measure-Object UtilizationPercentage -Sum).Sum }`],
      { windowsHide: true, timeout: 6000 }).then(({ stdout }) => stdout.trim() ? Number(stdout.trim()) : null).catch(() => null)
    : null
  return renderer ? { cpuCorePercent, rendererWorkingSetKiB: renderer.memory.workingSetSize, sharedGpu3DPercent } : null
}

async function verifyScreenExclusion(window) {
  const display = screen.getDisplayMatching(window.getBounds())
  const bounds = display.bounds
  const pixel = window.getBounds()
  const tag = 'rgb(241, 3, 239)'
  await window.webContents.executeJavaScript(`document.body.style.background = "${tag}"`)
  async function sample() {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 320, height: 180 } })
    const source = sources.find((entry) => entry.display_id === String(display.id))
    if (!source) return null
    const { width, height } = source.thumbnail.getSize()
    const x = Math.floor((pixel.x - bounds.x + pixel.width / 2) * width / bounds.width)
    const y = Math.floor((pixel.y - bounds.y + pixel.height * .8) * height / bounds.height)
    if (x < 0 || x >= width || y < 0 || y >= height) return null
    const bitmap = source.thumbnail.toBitmap()
    const offset = (y * width + x) * 4
    return bitmap[offset] > 190 && bitmap[offset + 1] < 55 && bitmap[offset + 2] > 190
  }
  window.setContentProtection(false)
  await sleep(350)
  const positiveControl = await sample()
  window.setContentProtection(true)
  await sleep(350)
  const protectedSample = await sample()
  await window.webContents.executeJavaScript('document.body.style.background = "transparent"')
  return positiveControl === true ? { positiveControl, protectedSample, excluded: protectedSample === false } : { positiveControl, protectedSample, excluded: null }
}

async function verifyAutomaticDnd(manager, game) {
  if (process.platform !== 'win32') return null
  copyFileSync('electron-dist/StyleMainWindow.exe', path.join(directory, 'StyleMainWindow.exe'))
  const source = path.join(directory, 'ForegroundFixture.cs')
  const executable = path.join(directory, 'cs2.exe')
  writeFileSync(source, 'using System.Windows.Forms; class Fixture { [System.STAThread] static void Main() { Application.Run(new Form { Text = "APX synthetic game detection fixture" }); } }')
  const compiler = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  await run(compiler, ['/nologo', '/target:winexe', '/r:System.Windows.Forms.dll', `/out:${executable}`, source], { windowsHide: true })
  game.setFullScreen(false)
  game.focus()
  await manager.updateSettings({ policy: { dnd: 'gaming', until: null, whileRecording: false, delivery: {} } })
  const fixture = spawn(executable, [], { stdio: 'ignore' })
  try {
    await until(() => !manager.offerSocial('message', 'game-foreground'))
    assert.equal(manager.shouldInterrupt('recording'), true)
    assert.equal(manager.shouldInterrupt('speaker'), true)
  } finally {
    fixture.kill()
  }
  game.focus()
  await until(() => manager.offerSocial('message', 'game-closed'))
  return true
}

app.whenReady().then(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`
  const manager = new OverlayManager(directory, url)
  ipcMain.handle('overlay:get-snapshot', () => manager.getSnapshot())
  const game = new BrowserWindow({ width: 800, height: 600, title: 'Synthetic foreground game' })
  const main = new BrowserWindow({ show: true })
  await game.loadURL(url)
  main.minimize()
  game.focus()
  await manager.initialize(main)
  await manager.updateSettings({ enabled: true, reducedMotion: true })
  const overlay = () => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().endsWith('/overlay.html'))
  assert.equal(overlay(), undefined)
  await manager.updateSettings({ shortcuts: { markHighlight: { accelerator: 'Control+Shift+F6' }, saveReplay: { accelerator: 'Control+Shift+F8' } } })
  assert.equal(manager.getShortcutStatuses().markHighlight.registered, true)
  await assert.rejects(manager.updateSettings({ shortcuts: { markHighlight: { accelerator: 'Shift+Ctrl+F8' } } }), /already assigned/)
  assert.equal(manager.getShortcutStatuses().markHighlight.registered, true)
  assert.equal(manager.getSettings().shortcuts.markHighlight.accelerator, 'Control+Shift+F6')
  await manager.updateSettings({ shortcuts: { markHighlight: { accelerator: 'Control+Shift+F7' }, saveReplay: { accelerator: 'Control+Shift+F11' } } })
  const participants = Array.from({ length: 5 }, (_, id) => ({ id: String(id), displayName: `Player ${id}`, speaking: true }))
  manager.updateVoiceSnapshot({ status: 'connected', participants })
  const window = await until(() => overlay()?.isVisible() ? overlay() : null).catch((error) => {
    console.error(JSON.stringify({ state: manager.getSnapshot(), windows: BrowserWindow.getAllWindows().map((entry) =>
      ({ url: entry.webContents.getURL(), visible: entry.isVisible(), loading: entry.webContents.isLoading() })) }))
    throw error
  })
  assert.equal(window.isFocused(), false)
  assert.equal(main.isMinimized(), true)
  assert.equal(window.isContentProtected(), true)
  await until(() => window.webContents.executeJavaScript('document.querySelectorAll(".overlay-participant").length === 4'))
  assert.match(await window.webContents.executeJavaScript('document.body.textContent'), /\+1 more/)
  const reduced = await window.webContents.executeJavaScript('Boolean(document.querySelector(".overlay-root--reduced"))')
  assert.equal(reduced, true)
  let globalHighlightDelivered = null
  if (process.platform === 'win32') {
    let marked = 0
    let replayed = 0
    manager.setHighlightHandler(() => { marked++ })
    manager.setReplayHandler(() => { replayed++ })
    game.focus()
    await until(() => game.isFocused())
    await run('powershell.exe', ['-NoProfile', '-Command',
      'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("^+{F7}"); [System.Windows.Forms.SendKeys]::SendWait("^+{F11}")'],
      { windowsHide: true, timeout: 5000 })
    globalHighlightDelivered = await until(() => marked === 1 && replayed === 1)
    assert.equal(game.isFocused(), true)
  }
  const active = await measure(window.webContents.getOSProcessId())
  game.setFullScreen(true)
  await until(() => game.isFullScreen())
  assert.equal(window.isVisible(), true)
  assert.equal(window.isFocused(), false)
  const capture = await verifyScreenExclusion(window)
  if (capture.positiveControl === true) assert.equal(capture.excluded, true)
  manager.updateVoiceSnapshot({ status: 'connected', participants: participants.map((person) => ({ ...person, speaking: false })) })
  assert.equal(window.isVisible(), true)
  await until(() => !window.isVisible())
  const hidden = await measure(window.webContents.getOSProcessId())
  await manager.updateSettings({ policy: { dnd: 'on', until: null, whileRecording: true, delivery: {} } })
  assert.equal(manager.offerSocial('message', 'fixture'), false)
  manager.emit({ key: 'fixture-info', category: 'highlight', severity: 'info', title: 'Fixture highlight' })
  assert.equal(window.isVisible(), false)
  manager.emit({ key: 'fixture-critical', category: 'safety', severity: 'critical', title: 'Fixture recording failure' })
  await until(() => window.isVisible())
  assert.equal(window.isFocused(), false)
  await until(() => !window.isVisible())
  assert.ok(manager.getEventHistory().some((event) => event.key === 'fixture-critical'))
  assert.ok(manager.getEventHistory().some((event) => event.key === 'fixture-info'))
  const automaticGamingDnd = await verifyAutomaticDnd(manager, game)
  await until(async () => { if (window.isDestroyed()) return true; await sleep(200); return false })
    .catch(async () => { await sleep(2500); assert.equal(window.isDestroyed(), true) })
  console.log(JSON.stringify({ active, hidden, capture, displays: screen.getAllDisplays().length, appWindowMinimized: main.isMinimized(),
    idleRendererReleased: window.isDestroyed(), automaticGamingDnd, globalHighlightDelivered, syntheticBorderless: true, focusStolen: false }))
  manager.shutdown()
  const restored = new OverlayManager(directory, url)
  await restored.initialize(main)
  assert.equal(restored.getShortcutStatuses().markHighlight.accelerator, 'Control+Shift+F7')
  assert.equal(restored.getShortcutStatuses().saveReplay.accelerator, 'Control+Shift+F11')
  assert.equal(restored.getShortcutStatuses().markHighlight.registered, true)
  assert.equal(restored.getShortcutStatuses().saveReplay.registered, true)
  restored.shutdown()
  console.log('Rebound highlight and replay shortcuts restored from persisted settings.')
  app.exit(0)
}).catch((error) => { console.error(error); app.exit(1) })
