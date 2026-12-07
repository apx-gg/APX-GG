import { app, desktopCapturer, dialog, type BrowserWindow } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { publishNewFile } from './StudioExportFile.js'
import { offlineToolPaths } from './StudioOfflineRender.js'
import { registerStudioLocalMedia } from './StudioLocalMedia.js'
import type { StudioNativeAudio, StudioNativeState, StudioRecordingFile } from '../../src/studio/types.js'

const runTool = promisify(execFile)

async function finalizeMatroska(tools: NonNullable<ReturnType<typeof offlineToolPaths>>, input: string, destination: string, audioMode = process.env.APX_NATIVE_AUDIO) {
  const output = path.join(path.dirname(input), 'capture.mkv')
  const options = { windowsHide: true, timeout: 600_000 }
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
  id: string
  started: number | null
  stopping: boolean
}

export class StudioNativeRecording {
  private session: RecordingSession | null = null
  private choosing = false
  private selection: { handle: string; id: string; label: string } | null = null
  private health: string | null = null
  private error: string | null = null
  private recordings: StudioRecordingFile[] = []
  private loaded?: Promise<void>
  private worker = process.platform === 'win32' && !app.isPackaged
    ? process.env.APX_STUDIO_NATIVE_RECORDING_WORKER
    : undefined

  available() {
    return Boolean(this.worker && path.isAbsolute(this.worker) && existsSync(this.worker))
  }

  async select(window: BrowserWindow) {
    if (!this.available() || this.session || this.choosing) throw new Error('Native source selection is unavailable.')
    const windows = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
    const sources = windows.flatMap((source) => {
      const handle = /^window:(\d+):/.exec(source.id)?.[1]
      return handle ? [{ handle, id: source.id, label: source.name }] : []
    })
    if (!sources.length) throw new Error('Open a window before choosing a native recording source.')
    for (let offset = 0; offset < sources.length; offset += 7) {
      const page = sources.slice(offset, offset + 7)
      const buttons = ['Cancel', ...page.map((source) => source.label)]
      const more = offset + page.length < sources.length
      if (more) buttons.push('More windows')
      const { response } = await dialog.showMessageBox(window, {
        title: 'Native recording source', message: 'Choose a window to record', buttons, cancelId: 0, defaultId: 0,
        noLink: true,
      })
      if (response === 0) return
      if (more && response === buttons.length - 1) continue
      this.selection = page[response - 1] ?? null
      this.error = null
      return
    }
  }

  release() {
    if (this.session || this.choosing) throw new Error('Stop the native recording first.')
    this.selection = null
  }

  private journal() { return path.join(app.getPath('userData'), 'studio-native-recordings') }

  async snapshot(): Promise<StudioNativeState> {
    this.loaded ??= this.loadRecordings()
    await this.loaded
    const session = this.session
    return {
      available: this.available() && Boolean(this.tools()), sourceLabel: this.selection?.label ?? null,
      phase: session ? session.stopping ? 'stopping' : session.started === null ? 'starting' : 'recording' : 'idle',
      id: session?.id ?? null, elapsed: session?.started == null ? 0 : Math.floor((performance.now() - session.started) / 1000),
      health: this.health, error: this.error, recordings: this.recordings,
    }
  }

  private tools() {
    const tools = offlineToolPaths()
    return tools && existsSync(tools.ffmpeg) && existsSync(tools.ffprobe) ? tools : null
  }

  private async loadRecordings() {
    const tools = this.tools()
    const journal = this.journal()
    const folders = await readdir(journal).catch(() => [])
    for (const id of folders.filter((name) => /^[a-f0-9-]{36}$/.test(name))) {
      const folder = path.join(journal, id)
      try {
        const recorded = await readFile(path.join(folder, 'record.json'), 'utf8').then((value) => JSON.parse(value) as StudioRecordingFile).catch(() => null)
        if (recorded) {
          this.recordings.push(recorded)
          continue
        }
        const pending = JSON.parse(await readFile(path.join(folder, 'pending.json'), 'utf8')) as { path: string }
        if (tools && existsSync(path.join(folder, 'stop.verified'))) {
          try {
            await this.registerRecording(folder, pending.path, true)
            continue
          } catch { /* Keep unfinished files available for manual recovery. */ }
        }
        this.error = 'An unfinished native recording was found. Studio preserved its staging files in the recording destination.'
      } catch { /* Ignore records that were never initialized. */ }
    }
  }

  private async registerRecording(folder: string, destination: string, interrupted: boolean) {
    const tools = this.tools()
    if (!tools) throw new Error('Native recording verification tools are unavailable.')
    const { stdout } = await runTool(tools.ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', destination], { windowsHide: true, timeout: 30_000 })
    const info = JSON.parse(stdout)
    const durationSeconds = Number(info.format?.duration)
    const video = info.streams?.find((stream: { codec_type: string }) => stream.codec_type === 'video')
    if (!video || video.codec_name !== 'h264' || !(durationSeconds > 0)) throw new Error('Native recording verification failed.')
    await runTool(tools.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-i', destination, '-frames:v', '1', '-f', 'null', '-'], { windowsHide: true, timeout: 30_000 })
    const { id, mimeType } = await registerStudioLocalMedia(destination)
    const details = await stat(destination)
    const hasAudio = info.streams.some((stream: { codec_type: string }) => stream.codec_type === 'audio')
    const record: StudioRecordingFile = {
      backend: 'native',
      id, name: path.parse(destination).name, extension: path.extname(destination).slice(1).toUpperCase(),
      sizeBytes: details.size, modifiedAt: details.mtime.toISOString(), status: interrupted ? 'interrupted' : 'ready',
      durationSeconds, highlights: [], hasAudio, localFile: { mimeType, width: video.width, height: video.height, hasAudio },
    }
    await writeFile(path.join(folder, 'record.json'), JSON.stringify(record), { flag: 'wx' })
    this.recordings.push(record)
  }

  async start(window: BrowserWindow, configuration?: { audio: StudioNativeAudio; directory: string | null }) {
    const worker = this.worker
    if (!worker || !this.available()) throw new Error('The native recording preview is unavailable.')
    if (this.session || this.choosing) throw new Error('A native recording is already starting or active.')
    this.choosing = true
    try {
      const tools = this.tools()
      const chosen = this.selection
      if (configuration && (!chosen || !tools)) throw new Error('Select a native window and configure native recording verification tools.')
      if (configuration && chosen) {
        const windows = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
        if (!windows.some((entry) => entry.id === chosen.id)) {
          this.selection = null
          throw new Error('The selected window closed. Select it again or use Compatibility.')
        }
      }
      const selection = await dialog.showSaveDialog(window, {
        title: chosen && configuration ? `Record ${chosen.label}` : 'Record this APX window with the configured native audio inputs',
        defaultPath: path.join(configuration?.directory ?? app.getPath('videos'), `APX-native-${Date.now()}.mp4`),
        filters: [{ name: 'H.264 MP4', extensions: ['mp4'] }, ...(tools && !configuration ? [{ name: 'H.264 Matroska', extensions: ['mkv'] }] : [])],
      })
      if (selection.canceled || !selection.filePath) return false
      const destination = selection.filePath
      const extension = path.extname(destination).toLowerCase()
      if ((extension !== '.mp4' && !(tools && !configuration && extension === '.mkv')) || existsSync(destination)) {
        throw new Error('Choose a new filename with a supported recording extension.')
      }
      if (window.isDestroyed() || !window.isVisible()) throw new Error('The APX window is unavailable.')
      const handle = configuration && chosen ? chosen.handle : window.getNativeWindowHandle().readBigUInt64LE().toString()
      const id = randomUUID()
      const journal = path.join(this.journal(), id)
      if (configuration) {
        await mkdir(journal, { recursive: true })
        await writeFile(path.join(journal, 'pending.json'), JSON.stringify({ path: destination }), { flag: 'wx' })
      }
      const directory = configuration ? journal : await mkdtemp(path.join(app.getPath('userData'), 'native-capture-'))
      const stopFile = path.join(directory, 'stop')
      const input = extension === '.mkv'
        ? path.join(await mkdtemp(path.join(path.dirname(destination), '.apx-recording-')).catch(async (error) => {
          await rmdir(directory).catch(() => undefined)
          throw error
        }), 'capture.mp4')
        : destination
      const child = spawn(worker, ['--record-window', handle, input, stopFile, configuration ? '21610' : '3600'], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: configuration ? { ...process.env, APX_NATIVE_AUDIO: configuration.audio } : process.env,
      })
      let session: RecordingSession
      const completed = new Promise<RecordingResult>((resolve, reject) => {
        let output = ''
        let errors = ''
        child.stdout.on('data', (chunk: Buffer) => {
          output = (output + chunk).slice(-4096)
          const state = output.match(/(?:capture|audio)_state=[^\r\n]+/g)?.at(-1)
          if (state?.startsWith('capture_state=recording')) this.health = 'Recording with Windows Graphics Capture.'
          else if (state?.startsWith('capture_state=holding_minimized')) this.health = 'Window minimized. Recording is holding the last frame.'
          else if (state?.startsWith('capture_state=awaiting_restored_frame')) this.health = 'Window restored. Waiting for a new frame.'
          else if (state?.startsWith('capture_state=recovering_resize')) this.health = 'The recording source resized.'
          else if (state?.startsWith('audio_state=interrupted')) this.health = 'An audio input was interrupted. Studio is trying to reconnect it.'
          else if (state?.startsWith('audio_state=reconnected')) this.health = 'The audio input reconnected.'
          else if (state?.startsWith('capture_state=source_closed')) this.health = 'The recording window closed. Studio is finalizing the recording.'
          else if (state?.startsWith('capture_state=interrupted')) this.health = 'Capture was interrupted. Studio is finalizing the recording.'
          if (session.started === null && output.includes('capture_state=recording')) session.started = performance.now()
        })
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
            await finalizeMatroska(tools, input, destination, configuration?.audio)
          } catch (error) {
            throw new Error(`Matroska finalization failed. The verified MP4 is at ${input}.`, { cause: error })
          }
        }
        if (configuration) {
          await this.registerRecording(journal, destination, result.interrupted)
          if (result.interrupted) this.error = 'Native recording was interrupted. The verified portion is in Studio Library.'
          else this.health = 'Recording saved to Studio Library.'
        }
        return result
      }).finally(async () => {
        session.exited = true
        await unlink(stopFile).catch(() => undefined)
        if (!configuration) {
          await unlink(`${stopFile}.verified`).catch(() => undefined)
          await rmdir(directory).catch(() => undefined)
        }
      })
      // Observe spontaneous source/worker failures even before the caller requests Stop.
      void completed.catch(() => undefined)
      this.error = null
      this.health = null
      session = { stopFile, completed, exited: false, id, started: null, stopping: false }
      this.session = session
      if (configuration) void completed.catch((error: Error) => { this.error = error.message }).finally(() => {
        if (this.session === session) this.session = null
      })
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
      session.stopping = true
      this.requestStop()
      return await session.completed
    } finally {
      if (this.session === session) this.session = null
    }
  }
}
