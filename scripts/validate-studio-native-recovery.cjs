// Run with Electron from a visible Windows desktop.
const { app, BrowserWindow, dialog, globalShortcut } = require('electron')
const { execFileSync, spawn, spawnSync } = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } = require('node:fs')
const { join, resolve } = require('node:path')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const { buildSync } = require('esbuild')

const directory = mkdtempSync(join(process.env.APX_NATIVE_TEST_DIR || tmpdir(), 'apx-native-recovery-'))
app.setPath('userData', join(directory, 'profile'))
process.env.APX_STUDIO_NATIVE_RECORDING_WORKER ||= resolve('release/studio-capture-probe/StudioCaptureProbe.exe')
const bundle = join(directory, 'native.cjs')
buildSync({ entryPoints: ['electron/studio/StudioNativeRecording.ts'], outfile: bundle, bundle: true, platform: 'node', external: ['electron'] })
const { StudioNativeRecording } = require(bundle)

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
let recorder
async function waitFor(read, match) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const result = await read()
    if (match(result)) return result
    await sleep(100)
  }
  throw new Error('Timed out waiting for native recording state.')
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({ title: 'APX Fragment Recovery Fixture', width: 640, height: 480, webPreferences: { backgroundThrottling: false } })
  await window.loadURL('data:text/html,' + encodeURIComponent('<script>setInterval(() => document.body.style.background = "hsl(" + Date.now()/8%360 + " 60% 45%)", 20)</script>'))
  window.show()
  await sleep(500)
  const handle = window.getNativeWindowHandle().readBigUInt64LE().toString()
  const rejectedOutput = join(directory, 'rejected.mp4')
  mkdirSync(`${rejectedOutput}.partial.mp4`)
  const failure = spawnSync(process.env.APX_STUDIO_NATIVE_RECORDING_WORKER, [
    '--record-window', handle, rejectedOutput, join(directory, 'rejected-stop'), '5',
  ], { windowsHide: true, encoding: 'utf8', timeout: 15_000, env: { ...process.env, APX_NATIVE_AUDIO: 'none' } })
  assert.notEqual(failure.status, 0)
  assert.match(failure.stderr, /recording staging path is already in use/)
  assert.equal(existsSync(rejectedOutput), false)
  recorder = new StudioNativeRecording()
  const fixtureReplayKey = 'Control+Shift+F11'
  if (process.env.APX_NATIVE_TEST_REPLAY === '1') {
    assert.equal(globalShortcut.register(fixtureReplayKey, () => void recorder.saveReplay().catch(console.error)), true)
    recorder.managedReplayShortcut = () => globalShortcut.isRegistered(fixtureReplayKey)
  }
  assert.equal((await recorder.snapshot()).available, true)
  const chooseFixture = async (_window, options) => {
    const response = options.buttons.findIndex((name) => process.env.APX_NATIVE_TEST_DISPLAY === '1'
      ? name.startsWith('Display 1') : name.includes('APX Fragment Recovery Fixture'))
    if (response > 0) return { response }
    const next = options.buttons.indexOf('More sources')
    if (next > 0) return { response: next }
    throw new Error(`Capture source is missing: ${options.buttons.join(', ')}`)
  }
  dialog.showMessageBox = chooseFixture
  await recorder.select(window)
  const audio = process.env.APX_NATIVE_TEST_AUDIO || 'system'
  const endpoints = process.env.APX_NATIVE_TEST_AUDIO === 'system+mic' ? await recorder.audioEndpoints(true) : undefined
  const inputDevice = endpoints?.find((device) => device.direction === 'input' && /QuadCast/i.test(device.name))?.id ??
    endpoints?.find((device) => device.direction === 'input')?.id
  if (endpoints) {
    assert.ok(inputDevice, 'Windows device inventory did not include a microphone')
    await assert.rejects(recorder.start(window, { audio, directory, inputDevice: 'missing-test-endpoint' }), /selected microphone is unavailable/)
  }
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: join(directory, 'missing-folder', 'capture.mp4') })
  await assert.rejects(recorder.start(window, { audio: 'none', directory }), /could not access the recording folder/)
  assert.equal((await recorder.snapshot()).phase, 'idle')
  for (const remux of [false, true]) {
    const output = join(directory, remux ? 'remuxed.mp4' : 'interrupted.mp4')
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: output })
    await recorder.select(window)
    assert.equal(await recorder.start(window, { audio, directory, remux, inputDevice,
      replaySeconds: remux && process.env.APX_NATIVE_TEST_REPLAY === '1' ? 4 : undefined }), true)
    await waitFor(() => recorder.snapshot(), (state) => state.phase === 'recording')
    if (remux) {
      for (const [quality, width] of [['standard', 320], ['low', 160]]) {
        const frame = await waitFor(async () => {
          const { error } = await recorder.snapshot()
          if (error) throw new Error(error)
          return recorder.preview(quality)
        }, Boolean)
        assert.equal(frame.length, width * (width * 9 / 16) * 4)
        assert.ok(frame.some((byte, index) => index % 4 !== 3 && byte > 20))
      }
      const running = await recorder.snapshot()
      assert.ok(running.telemetry.submitted > 0)
      console.log('Active telemetry', running.telemetry)
      await recorder.pause(true)
      const paused = await recorder.snapshot()
      assert.equal(paused.phase, 'paused')
      await sleep(1250)
      assert.equal((await recorder.snapshot()).elapsed, paused.elapsed)
      await recorder.pause(false)
      const marker = await recorder.markHighlight()
      assert.ok(marker >= paused.elapsed && marker < paused.elapsed + 0.5)
      await sleep(2600)
      if (process.env.APX_NATIVE_TEST_REPLAY === '1') {
        await sleep(4800)
        await waitFor(() => recorder.snapshot(), (state) => {
          if (state.health?.startsWith('Replay unavailable')) throw new Error(state.health)
          return state.canSaveReplay
        })
        assert.equal((await recorder.snapshot()).replayShortcut, true)
        const file = await recorder.saveReplay()
        assert.equal((await recorder.snapshot()).phase, 'recording')
        const replayDuration = Number(execFileSync(process.env.APX_STUDIO_FFPROBE, [
          '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file,
        ], { encoding: 'utf8' }))
        assert.ok(replayDuration > 3.5 && replayDuration < 6.2, `Replay was ${replayDuration}s`)
        execFileSync(process.env.APX_STUDIO_FFMPEG, ['-v', 'error', '-xerror', '-i', file, '-map', '0:v:0', '-frames:v', '20', '-f', 'null', '-'])
        console.log('Saved native replay during capture', { file, replayDuration })
      }
      await recorder.stop()
    }
    else {
      await sleep(4500)
      await recorder.markHighlight()
      const running = execFileSync('powershell.exe', ['-NoProfile', '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name = 'StudioCaptureProbe.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"],
      { encoding: 'utf8' })
      const id = (await recorder.snapshot()).id
      const worker = [JSON.parse(running)].flat().find((process) => process.CommandLine.includes(id))
      assert.ok(worker, 'Expected a worker for this isolated recording')
      process.kill(worker.ProcessId, 'SIGKILL')
    }
    const state = await waitFor(() => recorder.snapshot(), (state) => state.phase === 'idle')
    const recording = state.recordings.find((item) => item.name === (remux ? 'remuxed' : 'interrupted'))
    assert.equal(recording?.status, remux ? 'ready' : 'interrupted', state.error)
    assert.ok(recording.durationSeconds > 2)
    if (remux) assert.equal(recording.highlights.length, 1)
    else assert.equal(recording.highlights.length, 1, 'Worker termination should preserve the journaled highlight')
    const tracks = JSON.parse(execFileSync(process.env.APX_STUDIO_FFPROBE, [
      '-v', 'error', '-show_entries', 'stream=codec_name,duration', '-of', 'json', output,
    ], { encoding: 'utf8' })).streams
    assert.deepEqual(tracks.map((track) => track.codec_name), ['h264', ...Array(audio === 'system+mic' ? 3 : 2).fill('aac')])
    if (remux) {
      const offset = Math.max(...tracks.slice(1).map((track) => Math.abs(Number(track.duration) - Number(tracks[0].duration))))
      assert.ok(offset <= 0.08, `Audio and video track durations differed by ${offset}s after pause/resume`)
      console.log('Maximum post-pause track length difference', offset)
    }
    assert.equal(readFileSync(output).includes(Buffer.from('moof')), !remux)
    execFileSync(process.env.APX_STUDIO_FFMPEG, ['-v', 'error', '-xerror', '-ss', '1', '-i', output,
      '-map', '0:v:0', '-frames:v', '20', '-f', 'null', '-'])
    console.log(JSON.stringify({ status: recording.status, duration: recording.durationSeconds, remux, output }))
  }
  assert.ok(!readdirSync(directory).some((name) => name.startsWith('.apx-native-')))
  const pendingId = randomUUID()
  const pendingFolder = join(app.getPath('userData'), 'studio-native-recordings', pendingId)
  const pendingOutput = join(directory, 'recovered-on-startup.mp4')
  mkdirSync(pendingFolder, { recursive: true })
  writeFileSync(join(pendingFolder, 'pending.json'), JSON.stringify({ path: pendingOutput, fragmented: true }))
  writeFileSync(join(pendingFolder, 'highlights'), '0.5\n20\n')
  const child = spawn(process.env.APX_STUDIO_NATIVE_RECORDING_WORKER, ['--record-window',
    handle, join(directory, `.apx-native-${pendingId}.mp4`),
    join(pendingFolder, 'stop'), '30'], { windowsHide: true, env: { ...process.env, APX_NATIVE_AUDIO: 'none' } })
  let output = ''
  child.stdout.on('data', (chunk) => { output = (output + chunk).slice(-4096) })
  child.stderr.pipe(process.stderr)
  const exited = new Promise((resolve, reject) => { child.once('close', resolve); child.once('error', reject) })
  try {
    writeFileSync(join(pendingFolder, 'worker.pid'), String(child.pid))
    await waitFor(() => output, (message) => message.includes('capture_state=recording'))
    await sleep(3200)
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  const reopened = new StudioNativeRecording()
  const recovered = await reopened.snapshot()
  assert.equal(recovered.recordings.length, process.env.APX_NATIVE_TEST_REPLAY === '1' ? 4 : 3, recovered.error)
  const recoveredClip = recovered.recordings.find((item) => item.name === 'recovered-on-startup')
  assert.equal(recoveredClip?.status, 'interrupted')
  assert.deepEqual(recoveredClip.highlights, [0.5])
  assert.deepEqual(recoveredClip.unavailableHighlights, [20])
  if (process.env.APX_NATIVE_TEST_REPLAY === '1') {
    const savedCapture = recovered.recordings.find((item) => item.name === 'remuxed')
    assert.ok(savedCapture.captureSessionId)
    assert.equal(recovered.recordings.filter((item) => item.replayOfSessionId === savedCapture.captureSessionId).length, 1)
  }
  console.log('Recovered a pending recording during startup', pendingOutput)
  globalShortcut.unregisterAll()
  app.exit(0)
}).catch(async (error) => {
  console.error(error)
  await recorder?.stop().catch(console.error)
  globalShortcut.unregisterAll()
  app.exit(1)
})
