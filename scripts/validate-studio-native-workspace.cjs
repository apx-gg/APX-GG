// Run with Electron from a visible Windows desktop.
const { app, BrowserWindow, dialog } = require('electron')
const { buildSync } = require('esbuild')
const { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const { tmpdir } = require('node:os')
const path = require('node:path')
const run = promisify(execFile)

async function until(read, name) {
  for (let count = 0; count < 100; count++) {
    const result = await read()
    if (result) return result
    await new Promise((done) => setTimeout(done, 100))
  }
  throw new Error('Timed out waiting for ' + name)
}

async function pressKeys(keys) {
  await run('powershell.exe', ['-NoProfile', '-Command',
    `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait("${keys}")`],
  { windowsHide: true, timeout: 5000 })
}

const directory = mkdtempSync(path.join(process.env.APX_NATIVE_TEST_DIR || tmpdir(), 'apx-native-workspace-'))
const captureDirectory = path.join(directory, 'recordings')
mkdirSync(captureDirectory)
app.setPath('userData', path.join(directory, 'profile'))
app.setPath('temp', directory)
app.commandLine.appendSwitch('use-fake-device-for-media-stream')
mkdirSync(app.getPath('userData'), { recursive: true })
writeFileSync(path.join(app.getPath('userData'), 'overlay-settings.json'), JSON.stringify({
  shortcuts: {
    toggleInteractive: { accelerator: 'Shift+F3' },
    markHighlight: { accelerator: 'Control+Shift+F12' },
    toggleHud: { enabled: false }, muteMicrophone: { enabled: false }, toggleDeafen: { enabled: false },
    emergencyClose: { enabled: false }, saveReplay: { enabled: false },
  },
}))
process.env.APX_STUDIO_NATIVE_RECORDING_WORKER ||= path.resolve('release/studio-capture-probe/StudioCaptureProbe.exe')
for (const entry of ['main', 'preload', 'overlay-preload', 'studio/StudioLocalMedia']) {
  buildSync({ entryPoints: [`electron/${entry}.ts`], outfile: path.join(directory, `${entry}.cjs`),
    bundle: true, platform: 'node', external: ['electron'] })
}
copyFileSync('src/assets/apx-mark.png', path.join(directory, 'apx-mark.png'))
if (existsSync('electron-dist/StyleMainWindow.exe')) copyFileSync('electron-dist/StyleMainWindow.exe', path.join(directory, 'StyleMainWindow.exe'))

const renderer = buildSync({
  stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
    import { useCallback, useEffect, useState } from 'react'
    import { createRoot } from 'react-dom/client'
    import { MemoryRouter, Routes, Route } from 'react-router-dom'
    import { AuthProvider } from './src/context/AuthContext'
    import { AppStateProvider } from './src/context/AppState'
    import { SettingsWorkspace } from './src/pages/SettingsWorkspace'
    import { StudioWorkspace } from './src/studio/StudioWorkspace'
    import { StudioVideoEditor } from './src/studio/StudioVideoEditor'
    import { desktopBridge } from './src/platform/desktop'

    let failure
    function Fixture() {
      const [snapshot, setSnapshot] = useState(null)
      const refresh = useCallback(() => desktopBridge.studio.getSnapshot().then(setSnapshot), [])
      useEffect(() => {
        void refresh()
        const timer = setInterval(refresh, 250)
        return () => clearInterval(timer)
      }, [refresh])
      return snapshot && <StudioWorkspace active snapshot={snapshot} gameId="cs2" playerId="smoke" saving={false}
        activeSeconds={snapshot.runtime.activeElapsedSeconds}
        onSave={async (patch) => { await desktopBridge.studio.updateSettings(patch); await refresh() }}
        onCapture={async (action) => {
          try { await action(); await refresh(); return true }
          catch (error) { failure = error; return false }
        }} onError={(error) => { failure = error }} />
    }

    const root = createRoot(document.getElementById('root'))
    root.render(<Fixture />)
    const button = (label) => [...document.querySelectorAll('button')].find((entry) =>
      entry.textContent.trim().toLowerCase() === label.toLowerCase() || entry.getAttribute('aria-label') === label)
    const click = (label) => {
      if (!button(label) || button(label).disabled) throw new Error(label + ' unavailable')
      button(label).click()
    }
    const waitFor = async (read, name) => {
      for (let count = 0; count < 100; count++) {
        if (failure) throw failure
        const result = await read()
        if (result) return result
        await new Promise((done) => setTimeout(done, 150))
      }
      throw new Error('Timed out waiting for ' + name)
    }
    const state = () => desktopBridge.studio.getSnapshot()
    window.testNativeWorkspace = async () => {
      await waitFor(() => button('Studio settings'), 'Studio')
      await window.apxDesktop.studio.checkCompatibilityStorage()
      const compatibility = await state()
      await desktopBridge.studio.selectSource('camera', 'chromium')
      const preview = desktopBridge.studio.getPreviewStream()
      if (!preview?.active) throw new Error('Compatibility fixture has no live camera preview')
      const input = { gameId: 'cs2', playerId: 'smoke' }
      await desktopBridge.studio.startRecording(input, compatibility.settings, compatibility.system)
      await new Promise((done) => setTimeout(done, 1200))
      await desktopBridge.studio.stopRecording('chromium')
      if (desktopBridge.studio.getPreviewStream() !== preview || !preview.active || !(await state()).runtime.sourceSelected) {
        throw new Error('Compatibility reset the selected source after recording')
      }
      await desktopBridge.studio.releaseSource('chromium')
      const overlay = await desktopBridge.overlay.updateSettings({ enabled: true, reducedMotion: true, voiceHudEnabled: false,
        shortcuts: { toggleInteractive: { accelerator: 'Shift+F3' }, markHighlight: { accelerator: 'Control+Shift+F12' } } })
      if (!overlay.shortcuts.toggleInteractive.registered || !overlay.shortcuts.markHighlight.registered) throw new Error('Overlay fixture shortcuts are unavailable')
      await desktopBridge.studio.updateSettings({ highlightBeforeSeconds: 5, highlightAfterSeconds: 3 })
      window.overlayStage = 'idle'
      await waitFor(() => window.overlayReady === 'idle', 'disabled overlay control while idle')
      if ((await state()).runtime.backend !== 'chromium') throw new Error('Automatic must use Compatibility')
      click('Studio settings')
      const engine = await waitFor(() => document.querySelector('option[value=native]'), 'engine option')
      if (engine.disabled) throw new Error('Native is unavailable')
      engine.parentElement.value = 'native'
      engine.parentElement.dispatchEvent(new Event('change', { bubbles: true }))
      await waitFor(async () => (await state()).runtime.backend === 'native', 'native backend')
      for (const foundation of ['Simple', 'Custom', 'Advanced']) {
        click(foundation)
        await waitFor(async () => (await state()).settings.foundation === foundation.toLowerCase(), foundation)
      }
      click('Close settings')
      const audio = await waitFor(() => document.querySelector('option[value="system+mic"]'), 'native audio inputs')
      audio.parentElement.value = 'system'
      audio.parentElement.dispatchEvent(new Event('change', { bubbles: true }))
      await waitFor(async () => (await state()).settings.nativeAudio === 'system', 'system audio enabled')
      const output = await waitFor(() => [...document.querySelectorAll('select')].find((node) =>
        node.closest('label')?.textContent.startsWith('System audio device') && node.options.length > 1), 'native playback endpoint selector')
      output.value = output.options[1].value
      output.dispatchEvent(new Event('change', { bubbles: true }))
      await waitFor(async () => (await state()).settings.nativeOutputDevice === output.options[1].value, 'saved playback device')
      click('Choose source')
      await waitFor(async () => (await state()).runtime.sourceSelected && !button('Start recording')?.disabled, 'source')
      await waitFor(() => {
        const canvas = document.querySelector('canvas[aria-label="Native live capture preview"]')
        return canvas?.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
          .some((value, index) => index < 3 && value > 10)
      }, 'live preview before recording')
      click('Choose recording folder')
      await waitFor(async () => (await state()).settings.recordingsDirectory, 'chosen capture folder')
      click('Start recording')
      await waitFor(async () => (await state()).runtime.recordingState === 'recording' && button('Pause'), 'recording')
      await waitFor(() => {
        const canvas = document.querySelector('canvas[aria-label="Native live capture preview"]')
        return canvas?.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data.some((value, index) => index < 3 && value > 10)
      }, 'painted native preview')
      click('Pause')
      await waitFor(() => button('Resume'), 'pause')
      window.overlayStage = 'paused'
      await waitFor(() => window.overlayReady === 'paused', 'disabled overlay control while paused')
      click('Resume')
      await waitFor(() => button('Pause'), 'resume')
      click('Mark Highlight')
      await waitFor(() => document.querySelector('[role=status]')?.textContent.includes('Highlight marked.') ||
        [...document.querySelectorAll('[role=status]')].some((node) => node.textContent.includes('Highlight marked.')), 'Studio highlight confirmation')
      window.overlayStage = 'recording'
      await waitFor(() => window.overlayReady === 'recording', 'click and hotkey highlight verification')
      click('Stop')
      const item = await waitFor(async () => (await state()).recordings.find((entry) => entry.backend === 'native' && entry.status === 'ready'), 'Library registration')
      const idlePixel = () => {
        const canvas = document.querySelector('canvas[aria-label="Native live capture preview"]')
        const pixel = canvas?.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data
        return pixel?.some((value, index) => index < 3 && value > 10) ? String(pixel) : null
      }
      const firstPixel = await waitFor(idlePixel, 'native preview after stopping')
      await waitFor(() => idlePixel() && idlePixel() !== firstPixel, 'live frames after recording stopped')
      if (item.highlights.length !== 3 || !item.hasAudio) throw new Error('The three highlight actions or audio were not saved: ' + JSON.stringify(item.highlights))
      const recap = await waitFor(() => document.querySelector('[aria-label="Recording recap"]'), 'verified recording recap')
      if (!recap.textContent.includes('Highlights3') || !recap.textContent.includes('Replays saved0') ||
          !recap.textContent.includes('Show saved file') || !recap.textContent.includes('Create montage')) throw new Error('Recording recap omitted verified session details')
      click('Create montage')
      await waitFor(() => document.querySelector('[aria-label="Project name"]')?.value === item.name + ' highlights' &&
        document.querySelectorAll('[data-clip-id]').length === 2, 'editable montage with linked audio')
      click('Library')
      const open = 'Open ' + item.name + ' in editor'
      await waitFor(() => button(open), 'Library item')
      click(open)
      await waitFor(() => button('Create project'), 'new project dialog')
      click('Create project')
      await waitFor(() => document.querySelector('.apx-editor-timeline'), 'Editor timeline')
      const asset = await waitFor(() => [...document.querySelectorAll('[aria-label="Media and highlights"] p[title]')]
        .find((entry) => entry.title === item.name), 'Editor media asset')
      asset.click()
      await waitFor(() => button('Highlights · 3'), 'Editor highlights')
      await waitFor(() => [...document.querySelectorAll('input[type=number]')].some((node) =>
          node.closest('label')?.textContent.startsWith('Seconds before') && node.value === '5') &&
        [...document.querySelectorAll('input[type=number]')].some((node) =>
          node.closest('label')?.textContent.startsWith('Seconds after') && node.value === '3'), 'device highlight clip defaults')
      const streamDetails = await waitFor(() => [...document.querySelectorAll('summary')]
        .find((node) => node.textContent === 'Source audio streams'), 'embedded audio inspection')
      streamDetails.click()
      const streamSelector = await waitFor(() => streamDetails.parentElement.querySelector('select'), 'audio stream picker')
      if (streamSelector.options.length !== 2) throw new Error('System capture should contain a mix and an isolated stream')
      streamSelector.value = '1'
      streamSelector.dispatchEvent(new Event('change', { bubbles: true }))
      await waitFor(() => streamDetails.parentElement.querySelector('[aria-label$="audio stream 2"]'), 'second native audio waveform')
      await waitFor(() => [...document.querySelectorAll('video')].some((video) => video.readyState >= 2), 'decoded Editor preview')
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
      await waitFor(() => document.querySelector('[aria-label="Seek to Sequence marker"]'), 'sequence marker')
      const peaks = await desktopBridge.studio.waveform(item.id, 0, item.durationSeconds, 48)
      if (!peaks || peaks.length !== 48) throw new Error('The recording waveform did not decode')
      const rig = await desktopBridge.studio.getRig()
      if (!rig.system.cpuModel || !rig.system.logicalCores || !rig.system.memoryTotalBytes) throw new Error('My Rig did not return device information')
      return { item, waveformBuckets: peaks.length, gpu: rig.system.gpuNames, cores: rig.system.logicalCores }
    }
    window.testSettingsWorkspace = async () => {
      root.render(<MemoryRouter initialEntries={['/settings/keybinds']}><AuthProvider><AppStateProvider>
        <Routes><Route path="/settings/:category" element={<SettingsWorkspace />} /></Routes>
      </AppStateProvider></AuthProvider></MemoryRouter>)
      await waitFor(() => document.querySelector('[aria-label="Bind Mark highlight"]'), 'Settings keybinds')
      if (document.body.textContent.includes('Overlay preview')) throw new Error('The Keybinds view included Overlay settings')
      const search = document.querySelector('[aria-label="Search settings"]')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'microphone')
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await waitFor(() => document.querySelector('nav a[data-settings-result][href$="field=recording-engine"]'), 'recording field search result')
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await waitFor(() => document.body.textContent.includes('Recording engine'), 'Recording settings')
      await waitFor(() => document.activeElement?.closest('[data-settings-highlight]')?.dataset.settingsTarget === 'recording-engine', 'focused recording field')
      if (document.body.textContent.includes('Global shortcuts')) throw new Error('Recording settings included Keybinds')
      return true
    }
    window.openOverlaySettings = async () => {
      await desktopBridge.overlay.updateSettings({ enabled: false })
      document.querySelector('nav a[href="/settings/overlay"]').click()
      await waitFor(() => button('Edit layout'), 'overlay layout settings')
    }
    window.startLayoutEdit = () => click('Edit layout')
    window.finishLayoutEdit = () => click('Finish editing layout')
    window.changeOverlayOpacity = async () => {
      const slider = await waitFor(() => [...document.querySelectorAll('input[type=range]')]
        .find((node) => node.closest('label').textContent.includes('HUD opacity')), 'opacity slider')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '0.55')
      slider.dispatchEvent(new Event('input', { bubbles: true }))
    }
    window.leaveOverlaySettings = () => document.querySelector('nav a[href="/settings/keybinds"]').click()
    window.testRig = async () => {
      document.querySelector('nav a[href="/settings/rig"]').click()
      await waitFor(() => button('Refresh hardware'), 'My Rig overview')
      const rig = await desktopBridge.studio.getRig(true)
      if (!rig.system.physicalCores || !rig.system.logicalCores || !rig.system.gpuAdapters?.length ||
          !rig.system.displays.some((display) => display.refreshRate > 0) || !rig.system.volumes?.length ||
          !rig.system.audioEndpoints?.length) throw new Error('Windows hardware inventory is incomplete')
      click('Configuration')
      await waitFor(() => button('Apply Balanced recommendation'), 'recommendation')
      const manual = { height: 720, frameRate: 30, bitrateMbps: 8, codec: 'auto' }
      await desktopBridge.studio.updateSettings({ performancePreference: 'gameplay-first', output: manual })
      await waitFor(() => document.body.textContent.includes('Manual 720p/30'), 'manual configuration history')
      click('Apply Balanced recommendation')
      await waitFor(async () => (await desktopBridge.studio.getRig()).configurationHistory[0]?.reason === 'recommendation', 'saved recommendation')
      await waitFor(() => !button('Restore previous configuration')?.disabled, 'restore configuration control')
      click('Restore previous configuration')
      await waitFor(async () => (await desktopBridge.studio.getRig()).settings.output?.bitrateMbps === manual.bitrateMbps, 'rollback')
      click('Capabilities')
      await waitFor(() => button('Run encoder calibration') && !button('Run encoder calibration').disabled, 'encoder calibration')
      click('Run encoder calibration')
      const verified = await waitFor(async () => (await desktopBridge.studio.getRig()).nativeEncoder, 'encoder test result')
      if (verified.status !== 'verified' || verified.frames !== 300) throw new Error('Hardware was not confirmed: ' + JSON.stringify(verified))
      await waitFor(() => document.body.textContent.includes('Hardware encoding verified'), 'capability status')
      click('Storage')
      await waitFor(() => button('Choose recording folder'), 'recording folder control')
      click('Choose recording folder')
      await waitFor(() => document.body.textContent.includes('Recording volume capacity'), 'measured volume capacity')
      const selected = await desktopBridge.studio.getRig()
      if (!selected.storage.exists || !selected.storage.writable || !selected.storage.totalBytes) throw new Error('Chosen directory was not validated')
      return { physicalCores: rig.system.physicalCores, logicalCores: rig.system.logicalCores,
        displays: rig.system.displays.length, refresh: rig.system.displays.map((display) => display.refreshRate),
        volumes: rig.system.volumes.length, audioEndpoints: rig.system.audioEndpoints.length, verified, totalBytes: selected.storage.totalBytes }
    }
    window.openSettingsCategory = async (id) => {
      document.querySelector('nav a[href="/settings/' + id + '"]').click()
      await waitFor(() => !document.querySelector('.apx-settings-category')?.textContent.includes('Reading this device'), id)
    }
    window.testDistinctWaveforms = async (id) => {
      const streams = await desktopBridge.studio.audioStreams(id)
      if (streams?.length !== 2 || streams[1].label !== 'Tone') throw new Error('Audio metadata did not identify both streams')
      const silence = await desktopBridge.studio.waveform(id, 0, 1, 48, 0)
      const tone = await desktopBridge.studio.waveform(id, 0, 1, 48, 1)
      if (silence?.length !== 48 || tone?.length !== 48 || silence.some((peak) => peak > 0.0001) || Math.max(...tone) < 0.05) {
        throw new Error('Decoded waveforms do not distinguish the silent and tone streams')
      }
      return { silentPeak: Math.max(...silence), tonePeak: Math.max(...tone) }
    }
    window.saveFixtureEditorView = async () => {
      const playhead = () => document.querySelector('.apx-editor-playhead')?.getAttribute('aria-label')
      const zoom = () => document.querySelector('[aria-label="Timeline zoom"]').value
      const before = zoom()
      click('Zoom timeline in')
      await waitFor(() => zoom() !== before, 'timeline zoom')
      const previousTime = playhead()
      click('Next frame')
      const time = await waitFor(() => playhead() !== previousTime && playhead(), 'next frame')
      const scroller = document.querySelector('.apx-editor-timeline-scroller')
      scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, bubbles: true, cancelable: true }))
      await new Promise((done) => setTimeout(done, 500))
      if (playhead() !== time) throw new Error('Timeline scrolling changed the playhead')
      return { zoom: zoom(), time, name: document.querySelector('[aria-label="Project name"]').value }
    }
    window.assertRelinked = (name) => waitFor(() => document.body.textContent.includes('Relinked ' + name + '.') &&
      document.body.textContent.includes('Saved locally'), 'saved media relink')
    window.restoreFixtureEditorView = async (expected) => {
      root.render(<StudioVideoEditor initialProject={null} recordings={[]} onBack={() => {}} getRecordingBlob={(id) => desktopBridge.studio.getRecordingBlob(id)} />)
      await waitFor(() => document.querySelector('[aria-label="Project name"]')?.value === expected.name, 'last project')
      await waitFor(() => document.querySelector('.apx-editor-playhead')?.getAttribute('aria-label') === expected.time &&
        document.querySelector('[aria-label="Timeline zoom"]')?.value === expected.zoom, 'saved editor viewport and playhead')
      await waitFor(() => [...document.querySelectorAll('video')].some((video) => video.readyState >= 2 && video.src.endsWith(expected.mediaId)), 'relinked media after reload')
      return true
    }
  ` }, bundle: true, write: false, jsx: 'automatic', loader: { '.jpg': 'dataurl' }, define: { 'import.meta.env': '{}' },
}).outputFiles[0].text

dialog.showMessageBox = async (_window, options) => {
  const response = options.buttons.findIndex((name) => name.includes('APX Native Workspace Fixture'))
  if (response > 0) return { response }
  const next = options.buttons.indexOf('More sources')
  if (next > 0) return { response: next }
  throw new Error(`Fixture window is missing from the native picker: ${options.buttons.join(', ')}`)
}
dialog.showSaveDialog = async () => { throw new Error('Recording prompted for a filename despite a configured folder') }
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [captureDirectory] })

const fixtureReady = app.whenReady().then(async () => {
  const fixture = new BrowserWindow({ title: 'APX Native Workspace Fixture', width: 720, height: 480, webPreferences: { backgroundThrottling: false } })
  await fixture.loadURL('data:text/html,' + encodeURIComponent('<title>APX Native Workspace Fixture</title><script>setInterval(() => document.body.style.background = "hsl(" + Date.now()/8%360 + " 75% 45%)", 20)</script>'))
  fixture.setTitle('APX Native Workspace Fixture')
  fixture.show()
})

const server = createServer((request, response) => {
  if (request.url === '/test.js') {
    response.setHeader('Content-Type', 'text/javascript')
    response.end(renderer)
  } else if (request.url === '/overlay.html' || /^\/assets\/[\w.-]+\.(?:js|css)$/.test(request.url)) {
    const name = request.url.slice(1)
    response.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html')
    response.end(require('node:fs').readFileSync(path.join('dist', name)))
  } else if (request.url === '/app.css') {
    response.setHeader('Content-Type', 'text/css')
    const css = require('node:fs').readdirSync('dist/assets').find((entry) => /^app-.*\.css$/.test(entry))
    response.end(css ? require('node:fs').readFileSync(path.join('dist/assets', css)) : '')
  } else response.end('<html data-apx-material="glass"><link rel="stylesheet" href="/app.css"><div id="root" style="height:100vh"></div><script src="/test.js"></script>')
})

async function verifyOverlay(window, url) {
  const waitStage = (stage) => until(() => window.webContents.executeJavaScript(`window.overlayStage === '${stage}'`), stage)
  const completeStage = (stage) => window.webContents.executeJavaScript(`window.overlayReady = '${stage}'`)
  await waitStage('idle')
  await pressKeys('+{F3}')
  const overlay = await until(() => BrowserWindow.getAllWindows().find((entry) => entry.webContents.getURL() === `${url}/overlay.html`), 'overlay window')
  const read = (source) => overlay.webContents.executeJavaScript(source)
  const buttonState = (disabled) => until(() => read(`document.querySelector('.overlay-highlight-button')?.disabled === ${disabled}`), 'overlay button availability')
  await buttonState(true)
  await completeStage('idle')
  await waitStage('paused')
  await buttonState(true)
  await completeStage('paused')
  await waitStage('recording')
  await buttonState(false)
  const toast = () => until(() => read(`document.querySelector('.overlay-event:has(.overlay-highlight-icon) strong')?.textContent === 'Highlight marked.'`), 'highlight icon and confirmation')
  await toast()
  const rememberToast = () => read(`void (window.previousHighlightToast = document.querySelector('.overlay-event:has(.overlay-highlight-icon)'))`)
  const newToast = () => until(() => read(`Boolean(document.querySelector('.overlay-event:has(.overlay-highlight-icon)') &&
    document.querySelector('.overlay-event:has(.overlay-highlight-icon)') !== window.previousHighlightToast)`), 'new highlight confirmation')
  await rememberToast()
  const point = await read(`(() => {
    const bounds = document.querySelector('.overlay-highlight-button').getBoundingClientRect()
    return { x: Math.round(bounds.x + bounds.width / 2), y: Math.round(bounds.y + bounds.height / 2) }
  })()`)
  overlay.focus()
  for (const type of ['mouseDown', 'mouseUp']) overlay.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, ...point })
  await newToast()
  const screenshot = path.join(directory, 'overlay-highlight.png')
  require('node:fs').writeFileSync(screenshot, (await overlay.webContents.capturePage()).toPNG())
  await rememberToast()
  await pressKeys('^+{F12}')
  await newToast()
  await pressKeys('+{F3}')
  await completeStage('recording')
  return screenshot
}

async function verifyLayoutPreview(window, url) {
  window.show()
  window.focus()
  const execute = (source) => window.webContents.executeJavaScript(source, true)
  const overlay = () => BrowserWindow.getAllWindows().find((entry) => entry.webContents.getURL() === `${url}/overlay.html`)
  const visible = () => Boolean(overlay()?.isVisible())
  await execute('window.openOverlaySettings()')
  await until(() => !visible(), 'inactive overlay before editing')
  await execute('window.startLayoutEdit()')
  const sample = await until(() => visible() && overlay().webContents.executeJavaScript('Boolean(document.querySelector(".overlay-layout-preview"))'), 'visible layout preview')
  if (!sample || overlay().isFocused()) throw new Error('Layout preview grabbed focus')
  await execute('window.changeOverlayOpacity()')
  await until(() => overlay().webContents.executeJavaScript(`document.querySelector('.overlay-root')?.style.getPropertyValue('--overlay-opacity') === '0.55'`), 'live opacity update')
  const screenshot = path.join(directory, 'overlay-layout-preview.png')
  require('node:fs').writeFileSync(screenshot, (await overlay().webContents.capturePage()).toPNG())
  await execute('window.finishLayoutEdit()')
  await until(() => !visible(), 'preview removal after Done')
  await execute('window.startLayoutEdit()')
  await until(visible, 'reopened preview')
  await execute('window.leaveOverlaySettings()')
  await until(() => !visible(), 'preview removal after navigation')
  return screenshot
}

async function verifyEditorRestore(window, item) {
  const execute = (source) => window.webContents.executeJavaScript(source, true)
  const view = await execute('window.saveFixtureEditorView()')
  const replacement = path.join(directory, 'moved-recording.mp4')
  copyFileSync(path.join(item.destinationFolder, item.name + '.mp4'), replacement)
  const debuggerSession = window.webContents.debugger
  debuggerSession.attach('1.3')
  try {
    const { root } = await debuggerSession.sendCommand('DOM.getDocument')
    const { nodeId } = await debuggerSession.sendCommand('DOM.querySelector', {
      nodeId: root.nodeId, selector: 'input[aria-label="Relink original file"]',
    })
    if (!nodeId) throw new Error('Could not find the relink file picker')
    await debuggerSession.sendCommand('DOM.setFileInputFiles', { nodeId, files: [replacement] })
    await execute(`window.assertRelinked(${JSON.stringify(item.name)})`)
  } finally { debuggerSession.detach() }
  const { registerStudioLocalMedia } = require(path.join(directory, 'studio', 'StudioLocalMedia.cjs'))
  view.mediaId = (await registerStudioLocalMedia(replacement)).id
  const loaded = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Editor reload did not finish')), 9000)
    window.webContents.once('did-finish-load', () => { clearTimeout(timer); resolve() })
  })
  window.reload()
  await loaded
  await until(() => execute('typeof window.restoreFixtureEditorView === "function"').catch((error) => {
    if (String(error).includes('Render frame was disposed')) return false
    throw error
  }), 'reloaded Editor fixture')
  return execute(`window.restoreFixtureEditorView(${JSON.stringify(view)})`)
}

setTimeout(() => { console.error('Studio workspace fixture exceeded 120 seconds.'); app.exit(2) }, 120_000).unref()
server.listen(0, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`
  process.env.APX_ELECTRON_DEV_SERVER_URL = url
  require(path.join(directory, 'main.cjs'))
  const timer = setInterval(async () => {
    const window = BrowserWindow.getAllWindows().find((entry) => entry.webContents.getURL() === `${url}/app` &&
      entry.isVisible() && !entry.webContents.isLoading())
    if (!window) return
    clearInterval(timer)
    try {
      await fixtureReady
      const [result, overlayScreenshot] = await Promise.all([
        window.webContents.executeJavaScript('window.testNativeWorkspace()', true), verifyOverlay(window, url),
      ])
      if (result.item.destinationFolder !== captureDirectory || !existsSync(path.join(captureDirectory, result.item.name + '.mp4'))) {
        throw new Error('Native did not write directly to the selected recording folder')
      }
      console.log('Native Capture saved to the selected recording folder without a filename prompt.')
      const editorRestoreVerified = await verifyEditorRestore(window, result.item)
      const distinctAudio = path.join(directory, 'distinct-audio.mp4')
      await run(process.env.APX_STUDIO_FFMPEG, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=48000',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-map', '0:a', '-map', '1:a',
        '-t', '1', '-metadata:s:a:1', 'handler_name=Tone', '-c:a', 'aac', distinctAudio], { windowsHide: true, timeout: 8000 })
      const { registerStudioLocalMedia } = require(path.join(directory, 'studio', 'StudioLocalMedia.cjs'))
      const { id: audioId } = await registerStudioLocalMedia(distinctAudio)
      const distinctWaveforms = await window.webContents.executeJavaScript(`window.testDistinctWaveforms(${JSON.stringify(audioId)})`, true)
      const screenshot = path.join(directory, 'studio-editor.png')
      require('node:fs').writeFileSync(screenshot, (await window.webContents.capturePage()).toPNG())
      const settingsVerified = await window.webContents.executeJavaScript('window.testSettingsWorkspace()', true)
      const settingsScreenshot = path.join(directory, 'settings-workspace.png')
      require('node:fs').writeFileSync(settingsScreenshot, (await window.webContents.capturePage()).toPNG())
      const layoutScreenshot = await verifyLayoutPreview(window, url)
      const rig = await window.webContents.executeJavaScript('window.testRig()', true)
      const configuration = JSON.parse(require('node:fs').readFileSync(path.join(directory, 'profile', 'studio-settings.json'), 'utf8'))
      if (configuration.output?.bitrateMbps !== 8 || configuration.configurationHistory?.[0]?.reason !== 'restore') {
        throw new Error('Configuration and history were not written to the device profile')
      }
      if (!configuration.nativeOutputDevice) throw new Error('The explicit audio endpoint was not saved locally')
      const settingsScreenshots = []
      for (const category of ['account', 'security', 'privacy', 'appearance', 'navigation', 'notifications', 'accessibility',
        'rig', 'performance', 'overlay', 'keybinds', 'recording', 'replay', 'storage', 'desktop']) {
        await window.webContents.executeJavaScript(`window.openSettingsCategory('${category}')`, true)
        await new Promise((done) => setTimeout(done, 220))
        const target = path.join(directory, `settings-${category}.png`)
        require('node:fs').writeFileSync(target, (await window.webContents.capturePage()).toPNG())
        settingsScreenshots.push(target)
      }
      console.log(JSON.stringify({ ...result, editorRestoreVerified, screenshot, overlayScreenshot, distinctWaveforms, settingsVerified, settingsScreenshot, layoutScreenshot, rig, settingsScreenshots }))
      app.exit(0)
    } catch (error) {
      console.error(error)
      app.exit(1)
    }
  }, 100)
})
