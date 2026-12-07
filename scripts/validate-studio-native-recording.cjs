// Run with Electron from a visible Windows desktop.
const { app, BrowserWindow } = require('electron')
const { mkdirSync, mkdtempSync, writeFileSync, existsSync } = require('node:fs')
const { spawn, spawnSync, execFileSync } = require('node:child_process')
const path = require('node:path')
const os = require('node:os')

const worker = process.env.APX_STUDIO_NATIVE_RECORDING_WORKER
  || path.resolve('release/studio-capture-probe/StudioCaptureProbe.exe')
const probe = process.env.APX_STUDIO_FFPROBE
const decoder = process.env.APX_STUDIO_FFMPEG
const base = process.env.APX_NATIVE_TEST_DIR || os.tmpdir()
mkdirSync(base, { recursive: true })
const test = mkdtempSync(path.join(base, 'apx-native-reliability-'))
app.setPath('userData', path.join(test, 'profile'))
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
app.on('window-all-closed', () => {})

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function verify(file, tracks) {
  const info = JSON.parse(execFileSync(probe, [
    '-v', 'error', '-count_packets', '-show_streams', '-show_format', '-of', 'json', file,
  ], { encoding: 'utf8', timeout: 20000 }))
  const video = info.streams.filter((s) => s.codec_type === 'video')
  const audio = info.streams.filter((s) => s.codec_type === 'audio')
  const duration = Number(info.format.duration)
  if (video.length !== 1 || video[0].codec_name !== 'h264' || video[0].width !== 1920 || video[0].height !== 1080
    || audio.length !== tracks || duration < 6 || !(Number(video[0].nb_read_packets) >= 90)) {
    throw new Error(`Unexpected native recording streams: ${JSON.stringify(info.streams)}`)
  }
  for (const stream of audio) {
    if (stream.codec_name !== 'aac' || Math.abs(Number(stream.duration) - Number(video[0].duration)) > 0.08) {
      throw new Error(`Audio duration exceeds the allowed difference: ${JSON.stringify(stream)}`)
    }
  }
  execFileSync(decoder, ['-v', 'error', '-xerror', '-ss', '4', '-i', file, '-map', '0:v:0', '-frames:v', '20',
    '-enc_time_base', '1:1000', '-fps_mode', 'passthrough', '-f', 'null', '-'], { timeout: 20000 })
  function level(track) {
    const result = spawnSync(decoder, [
      '-v', 'info', '-i', file, '-map', `0:a:${track}`, '-af', 'volumedetect', '-f', 'null', '-',
    ], { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] })
    const peak = Number(result.stderr?.match(/max_volume: ([-\d.]+) dB/)?.[1])
    if (result.status !== 0 || !Number.isFinite(peak)) throw new Error('Audio level could not be measured.')
    return peak
  }
  const audioMode = process.env.APX_NATIVE_TEST_AUDIO || 'system'
  if (audioMode.includes('system')) {
    const peak = level(1)
    if (peak < -60) throw new Error('No measurable system audio was decoded.')
    console.log(`WASAPI system track peak: ${peak} dBFS`)
    const visual = execFileSync(decoder, ['-v', 'error', '-i', file, '-an', '-vf',
      'crop=24:24:(iw-ow)/2:ih*0.55-oh/2,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'],
    { encoding: 'utf8', timeout: 45000, maxBuffer: 16 * 1024 * 1024 })
    const videoCues = []
    let lit = false
    for (const match of visual.matchAll(/pts_time:\s*([\d.]+)[^\r\n]*\r?\n\s*lavfi\.signalstats\.YAVG=([\d.]+)/g)) {
      const next = Number(match[2]) > 210
      if (next && !lit) videoCues.push(Number(match[1]))
      lit = next
    }
    const measured = spawnSync(decoder, ['-v', 'info', '-i', file, '-map', '0:a:1', '-af',
      'silencedetect=noise=-55dB:d=0.15', '-f', 'null', '-'], { encoding: 'utf8', timeout: 45000 })
    const audioCues = [...(measured.stderr || '').matchAll(/silence_end: ([\d.]+)/g)].map((match) => Number(match[1]))
    const offsets = videoCues.map((cue) => Math.min(...audioCues.map((audioCue) => Math.abs(audioCue - cue))))
    if (measured.status !== 0 || offsets.length < 2 || offsets.some((offset) => offset > 0.15)) {
      throw new Error(`Audio/visual cue sync failed: video=${videoCues}, audio=${audioCues}`)
    }
    console.log(`A/V cue offsets: ${offsets.map((seconds) => Math.round(seconds * 1000)).join(', ')} ms`)
  }
  if (audioMode.includes('mic')) {
    const mic = tracks - 1
    console.log(`WASAPI microphone track peak: ${level(mic)} dBFS`)
    if (audioMode === 'system+mic') {
      const hash = (track) => execFileSync(decoder, ['-v', 'error', '-i', file, '-map', `0:a:${track}`, '-f', 'hash', '-'], { encoding: 'utf8', timeout: 20000 })
      if (hash(1) === hash(mic)) throw new Error('System and microphone tracks contain identical samples.')
    }
  }
  console.log(JSON.stringify({ file, duration, videoFrames: Number(video[0].nb_read_packets), audioSeconds: audio.map((s) => Number(s.duration)) }))
}

app.whenReady().then(async () => {
  if (!probe || !decoder || !existsSync(worker)) throw new Error('Set the native worker and FFmpeg/FFprobe paths.')
  const audio = process.env.APX_NATIVE_TEST_AUDIO || 'system'
  const audioTracks = audio === 'system+mic' ? 3 : audio === 'none' ? 0 : 2
  if (process.env.APX_NATIVE_TEST_VERIFY_FILE) {
    await verify(process.env.APX_NATIVE_TEST_VERIFY_FILE, audioTracks)
    app.exit(0)
    return
  }
  const win = new BrowserWindow({ width: 960, height: 540, webPreferences: { backgroundThrottling: false } })
  const html = `<body style="background:#234;color:white"><h1>APX native reliability fixture</h1>
    <div id="cue" hidden style="position:fixed;inset:45%;background:white"></div>
    <script>
    let paint = setInterval(() => document.body.style.background = 'hsl(' + Date.now()/7%360 + ' 70% 30%)', 16)
    window.freeze = () => clearInterval(paint)
    window.resumePaint = () => { paint = setInterval(() => document.body.style.background = 'hsl(' + Date.now()/7%360 + ' 70% 30%)', 16) }
    const ctx = new AudioContext()
    const gain = ctx.createGain()
    gain.gain.value = 0
    gain.connect(ctx.destination)
    const tone = ctx.createOscillator()
    tone.frequency.value = 733
    tone.connect(gain)
    tone.start()
    window.beep = () => {
      const cue = document.getElementById('cue')
      cue.hidden = false
      gain.gain.value = .045
      setTimeout(() => { cue.hidden = true; gain.gain.value = 0 }, 500)
    }
    </script>`
  await win.loadURL('data:text/html,' + encodeURIComponent(html))
  win.show()
  await wait(600)
  const handle = win.getNativeWindowHandle().readBigUInt64LE().toString()
  const file = path.join(test, 'resizing.mp4')
  const stop = path.join(test, 'stop')
  const extra = Number(process.env.APX_NATIVE_TEST_EXTRA_MS || 0)
  if (!Number.isInteger(extra) || extra < 0 || extra > 3_500_000) throw new Error('Enter a valid extra recording interval.')
  const closeSource = process.env.APX_NATIVE_TEST_CLOSE === '1'
  const child = spawn(worker, ['--record-window', handle, file, stop, String(20 + Math.ceil(extra / 1000))], {
    windowsHide: true, env: { ...process.env, APX_NATIVE_AUDIO: audio },
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk
    if (!extra || !String(chunk).startsWith('media_ticks=')) process.stdout.write(chunk)
  })
  child.stderr.pipe(process.stderr)
  const completed = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`Worker exited with ${code}`)))
  })
  void completed.catch(() => undefined)
  const hold = (ms) => Promise.race([wait(ms), completed.then(() => { throw new Error('Capture ended before the fixture completed.') })])
  try {
    for (let attempt = 0; attempt < 100 && !output.includes('capture_state=recording'); attempt++) {
      await Promise.race([completed, wait(100)])
    }
    if (!output.includes('capture_state=recording')) throw new Error('The worker did not submit its first frame.')
    await wait(1400)
    await win.webContents.executeJavaScript('window.beep(); window.freeze()')
    await wait(2400)
    win.setSize(1152, 720)
    await wait(250)
    win.setSize(768, 600)
    await win.webContents.executeJavaScript('window.resumePaint()')
    await wait(400)
    win.minimize()
    await wait(1000)
    win.restore()
    await win.webContents.executeJavaScript('window.beep()')
    await wait(1100)
    if (extra) {
      await hold(extra / 2)
      await win.webContents.executeJavaScript('window.beep()')
      await hold(extra / 2)
      await win.webContents.executeJavaScript('window.beep()')
      await hold(700)
    }
    if (closeSource) win.destroy()
  } finally {
    if (!closeSource || !win.isDestroyed()) writeFileSync(stop, '')
    await completed
  }
  if (!/held_frames=[1-9]\d*/.test(output) || !/resizes=[1-9]\d*/.test(output)
    || !output.includes('capture_state=holding_minimized')) throw new Error('Expected resize, hold and minimize evidence.')
  if (closeSource && !output.includes('source_closed=1')) throw new Error('The worker did not report the terminated source.')
  await verify(file, audioTracks)
  app.exit(0)
}).catch((error) => {
  console.error(error)
  app.exit(1)
})
