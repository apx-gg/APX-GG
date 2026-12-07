import { app, dialog, type BrowserWindow } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { mkdtemp, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { publishNewFile } from './StudioExportFile.js'
import { offlineToolPaths } from './StudioOfflineRender.js'

const runTool = promisify(execFile)

async function finalizeMatroska(tools: NonNullable<ReturnType<typeof offlineToolPaths>>, input: string, destination: string) {
  const output = path.join(path.dirname(input), 'capture.mkv')
  const options = { windowsHide: true, timeout: 600_000 }
  const audioMode = process.env.APX_NATIVE_AUDIO
  const titles = audioMode === 'system+mic' ? ['Playback Mix', 'System Audio', 'Microphone']
    : audioMode === 'system' ? ['Playback Mix', 'System Audio'] : audioMode === 'mic' ? ['Playback Mix', 'Microphone'] : []
  const routing = titles.flatMap((title, track) => [
    `-metadata:s:a:${track}`, `title=${title}`, `-disposition:a:${track}`, track === 0 ? 'default' : '0',
  ])
  await runTool(tools.ffmpeg, ['-nostdin', '-v', 'error', '-n', '-i', input, '-map', '0', '-c', 'copy', ...routing, output], options)
  const { stdout } = await runTool(tools.ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration,size', '-of', 'json', output], options)
  const info = JSON.parse(stdout)
  if (info.streams?.[0]?.codec_name !== 'h264' || !(Number(info.format?.duration) > 0) || !(Number(info.format?.size) > 0)
    || info.streams.filter((stream: { codec_type: string; codec_name: string }) => stream.codec_type === 'audio' && stream.codec_name === 'aac').length !== titles.length) {
    throw new Error('Matroska verification failed.')
  }
  await runTool(tools.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-i', output, '-frames:v', '1', '-f', 'null', '-'], options)
  await publishNewFile(output, destination)
  await Promise.allSettled([unlink(input), unlink(output)])
  await rmdir(path.dirname(input)).catch(() => undefined)
}

type RecordingResult = { destination: string; counters: string; interrupted: boolean }
type RecordingSession = {
  stopFile: string
  completed: Promise<RecordingResult>
  exited: boolean
}

export class StudioNativeRecording {
  private session: RecordingSession | null = null
  private choosing = false
  private worker = process.platform === 'win32' && !app.isPackaged
    ? process.env.APX_STUDIO_NATIVE_RECORDING_WORKER
    : undefined

  available() {
    return Boolean(this.worker && path.isAbsolute(this.worker) && existsSync(this.worker))
  }

  async start(window: BrowserWindow) {
    const worker = this.worker
    if (!worker || !this.available()) throw new Error('The native recording preview is unavailable.')
    if (this.session || this.choosing) throw new Error('A native recording is already starting or active.')
    this.choosing = true
    try {
      const configured = offlineToolPaths()
      const tools = configured && existsSync(configured.ffmpeg) && existsSync(configured.ffprobe) ? configured : null
      const selection = await dialog.showSaveDialog(window, {
        title: 'Record this APX window with the configured native audio inputs',
        defaultPath: path.join(app.getPath('videos'), `APX-native-${Date.now()}.mp4`),
        filters: [{ name: 'H.264 MP4', extensions: ['mp4'] }, ...(tools ? [{ name: 'H.264 Matroska', extensions: ['mkv'] }] : [])],
      })
      if (selection.canceled || !selection.filePath) return false
      const destination = selection.filePath
      const extension = path.extname(destination).toLowerCase()
      if ((extension !== '.mp4' && !(tools && extension === '.mkv')) || existsSync(destination)) {
        throw new Error('Choose a new filename with a supported recording extension.')
      }
      if (window.isDestroyed() || !window.isVisible()) throw new Error('The APX window is unavailable.')
      const handle = window.getNativeWindowHandle().readBigUInt64LE().toString()
      const directory = await mkdtemp(path.join(app.getPath('userData'), 'native-capture-'))
      const stopFile = path.join(directory, 'stop')
      const input = extension === '.mkv'
        ? path.join(await mkdtemp(path.join(path.dirname(destination), '.apx-recording-')).catch(async (error) => {
          await rmdir(directory).catch(() => undefined)
          throw error
        }), 'capture.mp4')
        : destination
      const child = spawn(worker, ['--record-window', handle, input, stopFile, '3600'], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let session: RecordingSession
      const completed = new Promise<RecordingResult>((resolve, reject) => {
        let output = ''
        let errors = ''
        child.stdout.on('data', (chunk: Buffer) => { output = (output + chunk).slice(-4096) })
        child.stderr.on('data', (chunk: Buffer) => { errors = (errors + chunk).slice(-4096) })
        child.once('error', reject)
        child.once('close', (code) => {
          if (code === 0) {
            const counters = output.trim().split(/\r?\n/).at(-1) ?? ''
            resolve({ destination, counters, interrupted: counters.includes('source_closed=1') })
          }
          else reject(new Error(errors.trim() || 'The native recording worker exited before finalization.'))
        })
      }).then(async (result) => {
        session.exited = true
        if (extension === '.mkv' && tools) {
          try {
            await finalizeMatroska(tools, input, destination)
          } catch (error) {
            throw new Error(`Matroska finalization failed. The verified MP4 is at ${input}.`, { cause: error })
          }
        }
        return result
      }).finally(async () => {
        session.exited = true
        await unlink(stopFile).catch(() => undefined)
        await rmdir(directory).catch(() => undefined)
      })
      // Observe spontaneous source/worker failures even before the caller requests Stop.
      void completed.catch(() => undefined)
      session = { stopFile, completed, exited: false }
      this.session = session
      return true
    } finally {
      this.choosing = false
    }
  }

  requestStop() {
    if (this.session && !this.session.exited) writeFileSync(this.session.stopFile, '', { flag: 'a' })
  }

  async stop() {
    const session = this.session
    if (!session) return null
    try {
      this.requestStop()
      return await session.completed
    } finally {
      if (this.session === session) this.session = null
    }
  }
}
