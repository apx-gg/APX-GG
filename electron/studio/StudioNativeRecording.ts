import { app, desktopCapturer, dialog, globalShortcut, type BrowserWindow } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, open, readdir, readFile, rename, rm, rmdir, stat, statfs, truncate, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { publishNewFile } from './StudioExportFile.js'
import { offlineToolPaths } from './StudioOfflineRender.js'
import { registerStudioLocalMedia } from './StudioLocalMedia.js'
import { completeStudioMp4Length } from './StudioMp4Fragments.js'
import { StudioNativeReplay } from './StudioNativeReplay.js'
import type { OverlayEvent } from '../../src/overlay/events.js'
import type { StudioAudioEndpoint, StudioEncoderVerification, StudioNativeAudio, StudioNativeState, StudioNativeTelemetry, StudioRecordingFile, StudioSystemInfo } from '../../src/studio/types.js'
import { measuredCounterFps } from '../../src/studio/studioMetrics.js'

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
type PendingRecording = { path: string; fragmented?: boolean; remux?: boolean; replay?: boolean; replayOfSessionId?: string }
type CaptureSource = { kind: 'window' | 'display'; target: string; id: string; label: string }
type IdlePreview = { child: ReturnType<typeof spawn>; stopFile: string; closed: Promise<void>; stopping: boolean }

function capturePath(destination: string, id: string) {
  return path.join(path.dirname(destination), `.apx-native-${id}.mp4`)
}
type RecordingSession = {
  stopFile: string
  completed: Promise<RecordingResult>
  exited: boolean
  id: string
  started: boolean
  stopping: boolean
  paused: boolean
  mediaTicks: number
  marks: number[]
  telemetry: StudioNativeTelemetry
  command: boolean
  replay: StudioNativeReplay | null
  shortcut: boolean
  destination: string
}

const replayPath = (destination: string, id: string) => path.join(path.dirname(destination), `.apx-replay-${id}`)

async function removeReplayFiles(directory: string) {
  const files = await readdir(directory).catch(() => [])
  await Promise.allSettled(files.filter((name) => /^(?:segment-\d{8}\.mp4|replay\.csv(?:\.tmp)?|replay-[a-f0-9-]+\.ffconcat)$/.test(name))
    .map((name) => unlink(path.join(directory, name))))
  await rmdir(directory).catch(() => undefined)
}

async function writeRecordingJson(file: string, value: object) {
  const temporary = `${file}.next`
  await writeFile(temporary, JSON.stringify(value), { flush: true })
  await rename(temporary, file)
}

async function publicationReceipt(source: string) {
  const file = await open(source, 'r')
  try {
    const { size } = await file.stat()
    const count = Math.min(size, 64 * 1024)
    const head = Buffer.alloc(count)
    const tail = Buffer.alloc(count)
    await file.read(head, 0, count, 0)
    await file.read(tail, 0, count, size - count)
    return { size, fingerprint: createHash('sha256').update(head).update(tail).digest('hex') }
  } finally {
    await file.close()
  }
}

async function waitForPreviousWorker(folder: string) {
  const pid = Number(await readFile(path.join(folder, 'worker.pid'), 'utf8').catch(() => '0'))
  if (!Number.isSafeInteger(pid) || pid <= 0) return
  for (let attempt = 0; attempt < 25; attempt++) {
    try { process.kill(pid, 0) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ESRCH') return
      throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('The previous recording worker is still finalizing.')
}

const replayShortcut = 'CommandOrControl+Shift+F10'
const captureHealth: Record<string, string> = {
  'capture_state=recording': 'Recording with Windows Graphics Capture.',
  'capture_state=paused': 'Recording paused.',
  'capture_state=resumed': 'Recording resumed.',
  'capture_state=holding_minimized': 'Window minimized. Recording is holding the last frame.',
  'capture_state=awaiting_restored_frame': 'Window restored. Waiting for a new frame.',
  'capture_state=recovering_resize': 'The recording source resized.',
  'capture_state=source_closed': 'The recording window closed. Studio is finalizing the recording.',
  'capture_state=display_disconnected': 'The display disconnected. Studio is finalizing the recording.',
  'capture_state=display_reconnecting': 'Display disconnected. Studio is waiting for the same monitor to reconnect.',
  'capture_state=display_reconnected': 'The recording display reconnected.',
  'capture_state=interrupted': 'Capture was interrupted. Studio is finalizing the recording.',
  'audio_state=interrupted': 'An audio input was interrupted. Studio is trying to reconnect it.',
  'audio_state=reconnected': 'The audio input reconnected.',
}

export class StudioNativeRecording {
  managedReplayShortcut?: () => boolean
  onEvent?: (event: OverlayEvent) => void
  onHighlightAvailabilityChanged?: () => void

  get canMarkHighlight() {
    const session = this.session
    return Boolean(session?.started && !session.paused && !session.stopping && !session.exited)
  }
  private session: RecordingSession | null = null
  private choosing = false
  private selection: CaptureSource | null = null
  private idlePreview?: Promise<IdlePreview>
  private idlePreviewTimer?: ReturnType<typeof setTimeout>
  private unavailablePreviewSource?: string
  private health: string | null = null
  private error: string | null = null
  private recordings: StudioRecordingFile[] = []
  private loaded?: Promise<void>
  private calibration?: AbortController
  private soundInventory?: { at: number; endpoints: Promise<StudioAudioEndpoint[] | undefined> }
  private verification?: { key: string; result: StudioEncoderVerification | null }
  private worker = process.platform === 'win32' && !app.isPackaged
    ? process.env.APX_STUDIO_NATIVE_RECORDING_WORKER
    : undefined

  available() {
    return Boolean(this.worker && path.isAbsolute(this.worker) && existsSync(this.worker))
  }

  get calibrationAvailable() { return this.available() && Boolean(this.tools()) }
  get calibrating() { return Boolean(this.calibration) }
  get activeCapture() { return Boolean(this.session && !this.session.exited) }
  get activeReplay() { return Boolean(this.session?.replay && !this.session.exited) }
  get isFinalizing() { return Boolean(this.session?.stopping && !this.session.exited) }
  get activeTelemetry() { return this.session?.telemetry ?? null }

  async audioEndpoints(force: boolean): Promise<StudioAudioEndpoint[] | undefined> {
    if (!this.available()) return undefined
    if (!force && this.soundInventory && Date.now() - this.soundInventory.at < 30_000) return this.soundInventory.endpoints
    const endpoints = runTool(this.worker!, ['--audio-endpoints'], { windowsHide: true, timeout: 3500, maxBuffer: 64 * 1024 })
      .then(({ stdout }) => stdout.split(/\r?\n/).flatMap((line) => {
        const [direction, media, comms, id, name] = line.split('\t')
        if (!id || !name || (direction !== 'input' && direction !== 'output')) return []
        return [{ id, name, direction, multimediaDefault: media === '1', communicationsDefault: comms === '1' }]
      }) as StudioAudioEndpoint[]).catch(() => undefined)
    this.soundInventory = { endpoints, at: Date.now() }
    return endpoints
  }

  private async verificationKey(system: StudioSystemInfo) {
    if (!this.worker) return null
    const file = await stat(this.worker).catch(() => null)
    if (!file) return null
    return createHash('sha256').update(JSON.stringify({
      app: app.getVersion(), os: system.operatingSystem, architecture: system.architecture,
      adapters: [...(system.gpuAdapters ?? [])].sort((a, b) => a.name.localeCompare(b.name)),
      worker: [file.size, file.mtimeMs],
    })).digest('hex')
  }

  private verificationPath() { return path.join(app.getPath('userData'), 'studio-encoder-verification.json') }

  async encoderVerification(system: StudioSystemInfo): Promise<StudioEncoderVerification | null> {
    const key = await this.verificationKey(system)
    if (!key) return null
    if (this.verification?.key === key) return this.verification.result
    const saved = await readFile(this.verificationPath(), 'utf8').then(JSON.parse).catch(() => null)
    const result = saved?.key === key && ['verified', 'unconfirmed', 'failed'].includes(saved.result?.status)
      ? saved.result as StudioEncoderVerification : null
    this.verification = { key, result }
    return result
  }

  cancelCalibration() { this.calibration?.abort() }

  async calibrateEncoder(system: StudioSystemInfo): Promise<StudioEncoderVerification> {
    const tools = this.tools()
    const worker = this.worker
    if (!worker || !this.calibrationAvailable || !tools) throw new Error('The Native encoder test is unavailable in this build.')
    if (this.settingsLocked || this.calibration) throw new Error('Wait for capture or calibration to finish.')
    const calibration = new AbortController()
    this.calibration = calibration
    const { signal } = calibration
    let directory: string | undefined
    try {
      const key = await this.verificationKey(system)
      if (!key) throw new Error('The Native recording worker is unavailable.')
      directory = await mkdtemp(path.join(app.getPath('temp'), 'apx-encoder-test-'))
      const filesystem = await statfs(directory)
      if (filesystem.bavail * filesystem.bsize < 128 * 1024 ** 2) throw new Error('Free at least 128 MiB on the temporary volume to calibrate.')
      const output = path.join(directory, 'test.mp4')
      const options = { windowsHide: true, timeout: 12_000, maxBuffer: 32 * 1024, signal }
      const testedAt = Date.now()
      let result: StudioEncoderVerification
      try {
        const { stdout } = await runTool(worker, ['--encode-test', output], options)
        const counters = /Frames submitted=(\d+);[^\r\n]*wall_ms=(\d+)/.exec(stdout)
        if (!counters) throw new Error('The worker did not report completed frames.')
        await runTool(tools.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-i', output, '-frames:v', '1', '-f', 'null', '-'], options)
        result = { status: /(?:^|\n)encoder_hardware=yes\r?(?:\n|$)/.test(stdout) ? 'verified' : 'unconfirmed',
          testedAt, frames: Number(counters[1]), wallMs: Number(counters[2]) }
      } catch {
        if (signal.aborted) throw new Error('Calibration was cancelled.')
        result = { status: 'failed', testedAt, frames: null, wallMs: null }
      }
      if (signal.aborted) throw new Error('Calibration was cancelled.')
      await writeRecordingJson(this.verificationPath(), { key, result })
      this.verification = { key, result }
      return result
    } finally {
      if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
        .catch((error) => console.warn('[APX Studio] Could not clean the calibration workspace.', error))
      this.calibration = undefined
    }
  }

  get settingsLocked() { return this.choosing || Boolean(this.session) }

  private async sources(): Promise<CaptureSource[]> {
    const worker = this.worker
    if (!worker) return []
    const { stdout } = await runTool(worker, ['--monitors'], { windowsHide: true, timeout: 5000 })
    const displays = stdout.trim().split(/\r?\n/).flatMap((line, index): CaptureSource[] => {
      const [name, handle, width, height, refresh] = line.split('\t')
      if (!name || ![handle, width, height, refresh].every((value) => /^\d+$/.test(value))) return []
      const target = `${handle}:${name}`
      const label = `Display ${index + 1} · ${width} × ${height}${Number(refresh) > 0 ? ` · ${refresh} Hz` : ''}`
      return [{ kind: 'display', id: target, target, label }]
    })
    const windows = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
    return [...displays, ...windows.flatMap((source): CaptureSource[] => {
      const target = /^window:(\d+):/.exec(source.id)?.[1]
      return target ? [{ kind: 'window', target, id: source.id, label: source.name }] : []
    })]
  }

  async select(window: BrowserWindow) {
    if (!this.available() || this.session || this.choosing) throw new Error('Native source selection is unavailable.')
    this.choosing = true
    try {
      await this.stopIdlePreview()
      await this.chooseSource(window)
    } finally {
      this.choosing = false
    }
  }

  private async chooseSource(window: BrowserWindow) {
    const sources = await this.sources()
    if (!sources.length) throw new Error('No active displays or visible windows were found.')
    for (let offset = 0; offset < sources.length; offset += 7) {
      const page = sources.slice(offset, offset + 7)
      const buttons = ['Cancel', ...page.map((source) => source.label)]
      const more = offset + page.length < sources.length
      if (more) buttons.push('More sources')
      const { response } = await dialog.showMessageBox(window, {
        title: 'Native recording source', message: 'Choose a display or window to record', buttons, cancelId: 0, defaultId: 0,
        noLink: true,
      })
      if (response === 0) return
      if (more && response === buttons.length - 1) continue
      this.selection = page[response - 1] ?? null
      this.unavailablePreviewSource = undefined
      this.error = null
      return
    }
  }

  release() {
    if (this.session || this.choosing) throw new Error('Stop the native recording first.')
    this.selection = null
    void this.stopIdlePreview()
  }

  async stopIdlePreview() {
    clearTimeout(this.idlePreviewTimer)
    const pending = this.idlePreview
    if (!pending) return
    const preview = await pending.catch(() => null)
    if (!preview) return
    if (!preview.stopping) {
      preview.stopping = true
      preview.child.kill()
    }
    await preview.closed
  }

  private async startIdlePreview(source: CaptureSource) {
    const worker = this.worker!
    const directory = await mkdtemp(path.join(app.getPath('temp'), 'apx-live-preview-'))
    const stopFile = path.join(directory, 'preview')
    const child = spawn(worker, [`--preview-${source.kind}`, source.target, stopFile], {
      windowsHide: true, stdio: 'ignore', env: { ...process.env, APX_NATIVE_OWNER_PID: String(process.pid) },
    })
    child.once('error', () => undefined)
    const closed = new Promise<void>((resolve) => {
      child.once('close', () => {
        if (!preview.stopping) this.unavailablePreviewSource = source.id
        void rm(directory, { recursive: true, force: true, maxRetries: 2 }).catch(() => undefined).then(resolve)
      })
    })
    const preview = { child, stopFile, closed, stopping: false }
    return preview
  }

  async preview(quality: 'low' | 'standard') {
    const session = this.session
    let stopFile = session?.stopFile
    if (session && (!session.started || session.paused || session.stopping || session.exited)) return null
    if (!session) {
      const source = this.selection
      if (!source || this.choosing || !this.available() || this.unavailablePreviewSource === source.id) return null
      if (!this.idlePreview) {
        const pending = this.startIdlePreview(source)
        this.idlePreview = pending
        void pending.then((preview) => preview.closed).catch(() => {
          this.unavailablePreviewSource = source.id
        }).finally(() => { if (this.idlePreview === pending) this.idlePreview = undefined })
      }
      clearTimeout(this.idlePreviewTimer)
      this.idlePreviewTimer = setTimeout(() => { void this.stopIdlePreview() }, 2000)
      const preview = await this.idlePreview.catch(() => null)
      if (!preview || preview.stopping || this.choosing || this.selection !== source) return null
      stopFile = preview.stopFile
    }
    try {
      await writeFile(`${stopFile}.preview-request`, quality === 'low' ? '1' : '22')
      const frame = await readFile(`${stopFile}.preview${quality === 'low' ? '.low' : ''}`)
      const width = quality === 'low' ? 320 : 640
      return frame.length === width * (width * 9 / 16) * 4 ? new Uint8Array(frame) : null
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return null
    }
  }

  private journal() { return path.join(app.getPath('userData'), 'studio-native-recordings') }

  async snapshot(includeRecordings = true): Promise<StudioNativeState> {
    this.loaded ??= this.loadRecordings()
    await this.loaded
    const session = this.session
    return {
      available: this.available() && Boolean(this.tools()), sourceLabel: this.selection?.label ?? null, sourceId: this.selection?.id ?? null,
      phase: session ? session.stopping || session.exited ? 'stopping' : !session.started ? 'starting' : session.paused ? 'paused' : 'recording' : 'idle',
      id: session?.id ?? null, elapsed: (session?.mediaTicks ?? 0) / 10_000_000,
      health: session?.replay?.error ? `Replay unavailable. ${session.replay.error}` : this.health,
      error: this.error, recordings: includeRecordings ? this.recordings : [], telemetry: session?.telemetry ?? null,
      canSaveReplay: Boolean(session?.replay?.available && !session.stopping && !session.exited),
      replayShortcut: session?.replay ? this.managedReplayShortcut?.() ?? session.shortcut : null,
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
    for (const id of folders.filter((name) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(name))) {
      const folder = path.join(journal, id)
      try {
        const recorded = await readFile(path.join(folder, 'record.json'), 'utf8').then((value) => JSON.parse(value) as StudioRecordingFile).catch(() => null)
        const pending = await readFile(path.join(folder, 'pending.json'), 'utf8').then((value) => JSON.parse(value) as PendingRecording).catch(() => null)
        const validDestination = pending && path.isAbsolute(pending.path) && path.extname(pending.path).toLowerCase() === '.mp4'
        if (recorded) {
          this.recordings.push(recorded)
          if (validDestination && pending.replay) await removeReplayFiles(replayPath(pending.path, id))
          continue
        }
        if (!validDestination) continue
        if (tools && (pending.fragmented || existsSync(path.join(folder, 'stop.verified')))) {
          try {
            await waitForPreviousWorker(folder)
            if (pending.fragmented) await this.publishRecording(folder, id, pending, true)
            else await this.registerRecording(folder, pending.path, true)
            if (pending.replay) await removeReplayFiles(replayPath(pending.path, id))
            continue
          } catch { /* Keep unfinished files available for manual recovery. */ }
        }
        this.error = 'An unfinished native recording was found. Studio preserved its staging files in the recording destination.'
      } catch { /* Ignore records that were never initialized. */ }
    }
  }

  private async publishRecording(folder: string, id: string, pending: PendingRecording, interrupted: boolean) {
    const tools = this.tools()
    if (!tools) throw new Error('Native recording verification tools are unavailable.')
    const input = capturePath(pending.path, id)
    const partial = `${input}.partial.mp4`
    const remuxed = `${input}.remux.mp4`
    const published = path.join(folder, 'published.json')
    const publication = await readFile(published, 'utf8').then((value) => JSON.parse(value) as { size: number; fingerprint: string }).catch(() => null)
    if (publication && existsSync(pending.path)) {
      const result = await publicationReceipt(pending.path)
      if (result.size === publication.size && result.fingerprint === publication.fingerprint) {
        await this.registerRecording(folder, pending.path, interrupted, undefined, pending.replayOfSessionId)
        await Promise.allSettled([unlink(input), unlink(partial), unlink(remuxed)])
        return
      }
    }
    let source = input
    if (!existsSync(input)) {
      const length = await completeStudioMp4Length(partial)
      if (!length) throw new Error('No complete video fragment was found.')
      // The worker has exited. Keep every complete fragment and discard only the incomplete tail.
      await truncate(partial, length)
      source = partial
      interrupted = true
    }
    if (pending.remux) {
      const disk = await statfs(path.dirname(source))
      const { size } = await stat(source)
      if (disk.bavail * disk.bsize >= size + 32 * 1024 * 1024) {
        await unlink(remuxed).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'ENOENT') throw error })
        try {
          await runTool(tools.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-n', '-i', source, '-map', '0', '-c', 'copy', '-movflags', '+faststart', remuxed],
            { windowsHide: true, timeout: 600_000 })
          await this.inspectRecording(remuxed)
          source = remuxed
        } catch {
          this.error = 'Standard MP4 remux failed. Studio is saving the fragmented MP4.'
        }
      } else this.error = 'There is insufficient space to remux. Studio is saving the fragmented MP4.'
    }
    const inspected = await this.inspectRecording(source)
    await writeRecordingJson(published, await publicationReceipt(source))
    await publishNewFile(source, pending.path)
    await this.registerRecording(folder, pending.path, interrupted, inspected, pending.replayOfSessionId)
    await Promise.allSettled([unlink(input), unlink(partial), unlink(remuxed)])
  }

  private async inspectRecording(destination: string) {
    const tools = this.tools()
    if (!tools) throw new Error('Native recording verification tools are unavailable.')
    const { stdout } = await runTool(tools.ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', destination], { windowsHide: true, timeout: 30_000 })
    const info = JSON.parse(stdout)
    const durationSeconds = Number(info.format?.duration)
    const video = info.streams?.find((stream: { codec_type: string }) => stream.codec_type === 'video')
    if (!video || video.codec_name !== 'h264' || !(durationSeconds > 0)) throw new Error('Native recording verification failed.')
    const videoSeconds = Number(video.duration) || durationSeconds
    const seek = Math.max(0, videoSeconds - 0.25)
    await runTool(tools.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-abort_on', 'empty_output', '-ss', String(seek),
      '-i', destination, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-'], { windowsHide: true, timeout: 30_000 })
    return { durationSeconds, video, hasAudio: info.streams.some((stream: { codec_type: string }) => stream.codec_type === 'audio') }
  }

  private async registerRecording(folder: string, destination: string, interrupted: boolean,
    inspected?: Awaited<ReturnType<StudioNativeRecording['inspectRecording']>>, replayOfSessionId?: string) {
    const { durationSeconds, video, hasAudio } = inspected ?? await this.inspectRecording(destination)
    const { id, mimeType } = await registerStudioLocalMedia(destination)
    const details = await stat(destination)
    const marks = await readFile(path.join(folder, 'highlights'), 'utf8').catch(() => '')
    const timestamps = marks.trim().split('\n').filter(Boolean).map(Number).filter((mark) => Number.isFinite(mark) && mark >= 0)
    const record: StudioRecordingFile = {
      backend: 'native',
      captureSessionId: path.basename(folder), replayOfSessionId, destinationFolder: path.dirname(destination),
      id, name: path.parse(destination).name, extension: path.extname(destination).slice(1).toUpperCase(),
      sizeBytes: details.size, modifiedAt: details.mtime.toISOString(), status: interrupted ? 'interrupted' : 'ready',
      durationSeconds, highlights: timestamps.filter((mark) => mark < durationSeconds),
      unavailableHighlights: interrupted ? timestamps.filter((mark) => mark >= durationSeconds) : undefined,
      hasAudio, localFile: { mimeType, width: video.width, height: video.height, hasAudio },
    }
    await writeRecordingJson(path.join(folder, 'record.json'), record)
    this.recordings.push(record)
  }

  async startForLaunch(window:BrowserWindow,config:NonNullable<Parameters<StudioNativeRecording['start']>[1]>,request:import('../LaunchCapture.ts').CaptureRequest,source:string){
    if(!request.valid()||source!==this.selection?.id||this.calibrating||this.settingsLocked)throw Error('Capture unavailable')
    let owned:RecordingSession|undefined
    await this.start(window,config,{...request,attach:session=>{owned=session}})
    const session=owned as RecordingSession|undefined
    if(!session)throw Error('No recording')
    return {id:session.id,completed:session.completed,stop:async()=>{
      if(this.session!==session||session.stopping||session.exited)return session.completed
      return this.stop()
    }}
  }

  async start(window: BrowserWindow, configuration?: {
    audio: StudioNativeAudio; directory: string | null; remux?: boolean; replaySeconds?: number; useConfiguredFolder?: boolean
    inputDevice?: string | null; outputDevice?: string | null
  },launch?:import('../LaunchCapture.ts').CaptureRequest & {attach:(session:RecordingSession)=>void}) {
    const worker = this.worker
    if (!worker || !this.available()) throw new Error('The native recording preview is unavailable.')
    if (this.session || this.choosing) throw new Error('A native recording is already starting or active.')
    this.cancelCalibration()
    this.choosing = true
    try {
      await this.stopIdlePreview()
      this.unavailablePreviewSource = undefined
      if (configuration) await this.snapshot()
      const tools = this.tools()
      const chosen = this.selection
      if (configuration && (configuration.inputDevice || configuration.outputDevice)) {
        const endpoints = await this.audioEndpoints(true)
        if (configuration.audio.includes('mic') && configuration.inputDevice &&
            !endpoints?.some((endpoint) => endpoint.id === configuration.inputDevice && endpoint.direction === 'input')) {
          throw new Error('The selected microphone is unavailable. Reconnect it or choose another microphone in Studio.')
        }
        if (configuration.audio.includes('system') && configuration.outputDevice &&
            !endpoints?.some((endpoint) => endpoint.id === configuration.outputDevice && endpoint.direction === 'output')) {
          throw new Error('The selected playback device is unavailable. Reconnect it or choose another system audio device in Studio.')
        }
      }
      if (configuration && (!chosen || !tools)) throw new Error('Select a native capture source and configure native recording verification tools.')
      if (configuration && chosen) {
        const sources = await this.sources()
        if (!sources.some((entry) => entry.kind === chosen.kind && entry.id === chosen.id)) {
          this.selection = null
          throw new Error('The selected source is unavailable. Choose a source again.')
        }
      }
      if (configuration?.useConfiguredFolder && !configuration.directory) throw new Error('Choose a default recording folder in Studio before using the recording shortcut.')
      const generatedName = `APX-native-${Date.now()}.mp4`
      const selection = configuration?.useConfiguredFolder && configuration.directory
        ? { canceled: false, filePath: path.join(configuration.directory, generatedName) }
        : await dialog.showSaveDialog(window, {
        title: chosen && configuration ? `Record ${chosen.label}` : 'Record this APX window with the configured native audio inputs',
        defaultPath: path.join(configuration?.directory ?? app.getPath('videos'), generatedName),
        filters: [{ name: 'H.264 MP4', extensions: ['mp4'] }, ...(tools && !configuration ? [{ name: 'H.264 Matroska', extensions: ['mkv'] }] : [])],
      })
      if (selection.canceled || !selection.filePath) return false
      const destination = selection.filePath
      const extension = path.extname(destination).toLowerCase()
      if ((extension !== '.mp4' && !(tools && !configuration && extension === '.mkv')) || existsSync(destination)) {
        throw new Error('Choose a new filename with a supported recording extension.')
      }
      if (window.isDestroyed() || (!configuration?.useConfiguredFolder && !window.isVisible())) throw new Error('The APX window is unavailable.')
      const target = configuration && chosen ? chosen.target : window.getNativeWindowHandle().readBigUInt64LE().toString()
      const id = randomUUID()
      const journal = path.join(this.journal(), id)
      const pending = { path: destination, fragmented: true, remux: configuration?.remux, replay: Boolean(configuration?.replaySeconds) }
      if (configuration) {
        const disk = await statfs(path.dirname(destination)).catch(() => {
          throw new Error('Studio could not access the recording folder. Choose an available destination.')
        })
        if (disk.bavail * disk.bsize < 128 * 1024 * 1024) throw new Error('The recording destination needs at least 128 MiB of free space.')
        await mkdir(journal, { recursive: true })
        await writeRecordingJson(path.join(journal, 'pending.json'), pending)
      }
      const directory = configuration ? journal : await mkdtemp(path.join(app.getPath('userData'), 'native-capture-'))
      const stopFile = path.join(directory, 'stop')
      const input = configuration ? capturePath(destination, id) : extension === '.mkv'
        ? path.join(await mkdtemp(path.join(path.dirname(destination), '.apx-recording-')).catch(async (error) => {
          await rmdir(directory).catch(() => undefined)
          throw error
        }), 'capture.mp4')
        : destination
      const replayDirectory = pending.replay && tools ? replayPath(destination, id) : null
      if (replayDirectory) await mkdir(replayDirectory)
      launch?.reserve(id,Boolean(replayDirectory))
      const child = spawn(worker, [configuration && chosen?.kind === 'display' ? '--record-display' : '--record-window',
        target, input, stopFile, configuration ? '21610' : '3600'], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, APX_NATIVE_OWNER_PID: String(process.pid), ...(configuration ? {
          APX_NATIVE_AUDIO: configuration.audio,
          APX_NATIVE_MIC_DEVICE: configuration.inputDevice ?? process.env.APX_NATIVE_MIC_DEVICE,
          APX_NATIVE_SYSTEM_DEVICE: configuration.outputDevice ?? process.env.APX_NATIVE_SYSTEM_DEVICE,
        } : {}) },
      })
      let session: RecordingSession
      const completed = new Promise<RecordingResult>((resolve, reject) => {
        let output = ''
        let lineBuffer = ''
        let errors = ''
        let sustainedPressure = 0
        let nextDiskCheck = 0
        let previousMetrics: { mediaTicks: number; submitted: number; encodedSamples: number } | null = null
        child.stdout.on('data', (chunk: Buffer) => {
          output = (output + chunk).slice(-4096)
          const lines = (lineBuffer + chunk).split(/\r?\n/)
          lineBuffer = lines.pop()?.slice(-4096) ?? ''
          for (const line of lines) {
            const state = line.split(';', 1)[0]
            if (state in captureHealth) this.health = captureHealth[state]
            if (state === 'capture_state=recording' && !session.started) {
              session.started = true
              launch?.started()
              this.onHighlightAvailabilityChanged?.()
              if (configuration) this.onEvent?.({ key: `${id}:start`, title: 'Recording started', category: 'recording', severity: 'info' })
            }
            if (state === 'capture_state=paused' || state === 'capture_state=resumed') {
              session.paused = state === 'capture_state=paused'
              this.onHighlightAvailabilityChanged?.()
              if (configuration) this.onEvent?.({ key: `${id}:${state}`, title: session.paused ? 'Recording paused' : 'Recording resumed', category: 'recording', severity: 'info' })
            }
            if (configuration && state === 'audio_state=interrupted') {
              const microphone = line.includes('input=microphone')
              this.onEvent?.({ key: microphone ? 'native-mic' : 'native-audio', title: microphone ? 'Microphone disconnected' : 'System audio interrupted',
                detail: 'Studio is trying to reconnect the selected input.', category: 'safety', severity: 'important' })
            }
            if (configuration && state === 'capture_state=interrupted' && /disk space|disk full|FAT32/i.test(line)) {
              this.onEvent?.({ key: 'native-storage', title: 'Recording storage is critically low',
                detail: 'Studio is saving available footage. Free space or choose a different drive.', category: 'safety', severity: 'critical' })
            }
            const clock = /(?:^|; )media_ticks=(\d+)/.exec(line)
            if (clock) session.mediaTicks = Number(clock[1])
            const metrics = /^media_ticks=\d+; submitted=(\d+); pool_drops=(\d+); rate_limited=(\d+); queue_bytes=(\d+); encoded_samples=(\d+)(?:; repeated=(\d+); output_bytes=(\d+))?/.exec(line)
            if (metrics) {
              const [, submitted, poolDrops, rateLimited, queueBytes, encodedSamples, repeatedFrames, outputBytes] = metrics.map((value) => Number(value ?? 0))
              const previous = previousMetrics
              const mediaTicks = session.mediaTicks
              const captureFps = previous ? measuredCounterFps(previous.submitted, submitted, previous.mediaTicks, mediaTicks) : null
              const encodedFps = previous ? measuredCounterFps(previous.encodedSamples, encodedSamples, previous.mediaTicks, mediaTicks) : null
              previousMetrics = { mediaTicks, submitted, encodedSamples }
              const dropping = poolDrops > session.telemetry.poolDrops
              sustainedPressure = dropping || queueBytes >= 24 * 1024 * 1024 ? sustainedPressure + 1 : 0
              if (configuration && sustainedPressure >= 8) this.onEvent?.({ key: 'native-pressure', category: 'performance', severity: 'important',
                title: dropping ? 'Sustained recording frame drops' : 'Recording encoder queue is backing up',
                detail: 'Close GPU-heavy apps or lower the game’s graphics settings.' })
              if (configuration && performance.now() >= nextDiskCheck) {
                nextDiskCheck = performance.now() + 10_000
                void statfs(path.dirname(destination)).then((disk) => {
                  if (this.session === session && !session.exited && disk.bavail * disk.bsize < 1024 ** 3) {
                    this.onEvent?.({ key: 'native-storage-low', category: 'safety', severity: 'important',
                      title: 'Low recording storage', detail: 'Free space on the recording drive.' })
                  }
                }).catch(() => undefined)
              }
              Object.assign(session.telemetry, { submitted, captureFps: captureFps ?? session.telemetry.captureFps,
                encodedFps: encodedFps ?? session.telemetry.encodedFps, poolDrops, rateLimited, queueBytes, encodedSamples, repeatedFrames, outputBytes })
            }
            const encoder = /^encoder_hardware=(yes|unknown); audio_tracks=(\d+)/.exec(line)
            if (encoder) {
              session.telemetry.hardware = encoder[1] === 'yes' ? 'confirmed' : 'unknown'
              session.telemetry.audioTracks = Number(encoder[2])
            }
            const highlight = /^highlight_ticks=(\d+)/.exec(line)
            if (line.startsWith('preview_state=unavailable')) this.error = line.replace('preview_state=unavailable; operation=', 'Native preview unavailable: ')
            if (highlight && configuration) {
              const seconds = Number(highlight[1]) / 10_000_000
              try {
                appendFileSync(path.join(journal, 'highlights'), `${seconds}\n`, { flush: true })
                session.marks.push(seconds)
              } catch {
                this.error = 'Studio could not save the highlight marker.'
              }
            }
          }
        })
        child.stderr.on('data', (chunk: Buffer) => { errors = (errors + chunk).slice(-4096) })
        child.once('error', reject)
        child.once('close', (code) => {
          if (code === 0) {
            const counters = output.trim().split(/\r?\n/).at(-1) ?? ''
            resolve({ destination, counters, interrupted: /(?:source_closed|interrupted)=1/.test(counters) })
          } else if (configuration && (existsSync(input) || existsSync(`${input}.partial.mp4`))) {
            resolve({ destination, counters: errors.trim(), interrupted: true })
          }
          else reject(new Error(errors.trim() || 'The native recording worker exited before finalization.'))
        })
      }).then(async (result) => {
        session.exited = true
        this.onHighlightAvailabilityChanged?.()
        await session.replay?.close()
        await unlink(path.join(journal, 'worker.pid')).catch(() => undefined)
        if (extension === '.mkv' && tools) {
          try {
            await finalizeMatroska(tools, input, destination, configuration?.audio)
          } catch (error) {
            throw new Error(`Matroska finalization failed. The verified MP4 is at ${input}.`, { cause: error })
          }
        }
        if (configuration) {
          try {
            await this.publishRecording(journal, id, pending, result.interrupted)
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error)
            throw new Error(`Native recording could not be recovered. Studio preserved any footage on the destination drive. ${reason}`)
          }
          if (result.interrupted) {
            this.error = 'Native recording was interrupted. The verified portion is in Studio Library.'
            this.onEvent?.({ key: `${id}:interrupted`, title: 'Recording ended unexpectedly', detail: 'Find the recovered footage in Studio Library.',
              category: 'safety', severity: 'critical' })
          } else {
            this.health = 'Recording saved to Studio Library.'
            this.onEvent?.({ key: `${id}:saved`, title: 'Recording saved', detail: 'Find it in Studio Library.', category: 'recording', severity: 'info' })
          }
        }
        return result
      }).finally(async () => {
        if (!session.exited) {
          session.exited = true
          this.onHighlightAvailabilityChanged?.()
        }
        if (session.shortcut) globalShortcut.unregister(replayShortcut)
        if (session.replay && replayDirectory) {
          await session.replay.close()
          await removeReplayFiles(replayDirectory)
        }
        await Promise.allSettled(['', '.pause', '.highlight', '.preview', '.preview.low', '.preview.next', '.preview-request'].map((suffix) => unlink(stopFile + suffix)))
        if (!configuration) {
          await unlink(`${stopFile}.verified`).catch(() => undefined)
          await rmdir(directory).catch(() => undefined)
        }
      })
      // Observe spontaneous source/worker failures even before the caller requests Stop.
      void completed.catch(() => undefined)
      this.error = null
      this.health = null
      const replay = replayDirectory && tools && configuration?.replaySeconds
        ? new StudioNativeReplay(tools.ffmpeg, replayDirectory, `${input}.partial.mp4`, configuration.replaySeconds) : null
      session = { stopFile, completed, exited: false, id, started: false, stopping: false, paused: false, mediaTicks: 0, marks: [], command: false,
        replay, shortcut: false, destination,
        telemetry: { submitted: 0, captureFps: null, encodedFps: null, repeatedFrames: 0, poolDrops: 0, rateLimited: 0,
          queueBytes: 0, outputBytes: 0, encodedSamples: 0, audioTracks: 0, hardware: 'unknown' } }
      this.session = session
      launch?.attach(session)
      if (replay && !this.managedReplayShortcut) {
        try {
          session.shortcut = globalShortcut.register(replayShortcut, () => {
            void this.saveReplay().catch((error: Error) => { this.error = error.message })
          })
        } catch { /* The Capture button remains available when Windows declines the shortcut. */ }
      }
      if (configuration && child.pid) {
        try {
          writeFileSync(path.join(journal, 'worker.pid'), String(child.pid), { flush: true })
        } catch {
          this.error = 'Studio could not persist the native recording worker state.'
        }
      }
      if (configuration) void completed.catch((error: Error) => {
        this.error = error.message
        this.onEvent?.({ key: `${id}:failed`, title: 'Recording failed', detail: error.message.slice(0, 170), category: 'safety', severity: 'critical' })
      }).finally(() => {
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

  private async command<T>(change: (session: RecordingSession) => Promise<unknown>, read: (session: RecordingSession) => T | undefined) {
    const session = this.session
    if (!session?.started || session.stopping || session.exited || session.command) {
      throw new Error('Native recording is unavailable for this action.')
    }
    session.command = true
    try {
      await change(session)
      for (let attempt = 0; attempt < 120 && !session.exited; attempt++) {
        const result = read(session)
        if (result !== undefined) return result
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      throw new Error(this.error || 'The native recording worker did not confirm the action.')
    } finally {
      session.command = false
    }
  }

  pause(paused: boolean) {
    return this.command((session) => {
      if (session.paused === paused) return Promise.resolve()
      const file = `${session.stopFile}.pause`
      return paused ? writeFile(file, '') : unlink(file)
    }, (session) => session.paused === paused ? true : undefined)
  }

  async markHighlight() {
    const index = this.session?.marks.length
    if (index === undefined || this.session?.paused) throw new Error('Resume recording before marking a highlight.')
    return this.command((session) => writeFile(`${session.stopFile}.highlight`, '', { flag: 'wx' }), (session) => session.marks[index])
  }

  async saveReplay() {
    const session = this.session
    if (!session?.replay || session.stopping || session.exited) throw new Error('Start native recording with replay enabled.')
    const directory = path.dirname(session.destination)
    const id = randomUUID()
    const destination = path.join(directory, `APX-replay-${Date.now()}-${id.slice(0, 8)}.mp4`)
    const temporary = capturePath(destination, id)
    const folder = path.join(this.journal(), id)
    let journaled = false
    try {
      const replay = await session.replay.save(temporary, id)
      await mkdir(folder, { recursive: true })
      const marks = session.marks.filter((mark) => mark >= replay.start && mark < replay.start + replay.seconds)
      await writeFile(path.join(folder, 'highlights'), marks.map((mark) => mark - replay.start).join('\n'))
      const pending = { path: destination, fragmented: true, replayOfSessionId: session.id }
      await writeRecordingJson(path.join(folder, 'pending.json'), pending)
      journaled = true
      await this.publishRecording(folder, id, pending, false)
      this.health = 'Replay saved to Studio Library.'
      this.onEvent?.({ key: `${id}:replay`, title: 'Replay saved', detail: 'Find it in Studio Library.', category: 'replay', severity: 'info' })
      return destination
    } finally {
      if (!journaled) await unlink(temporary).catch(() => undefined)
    }
  }

  async stop() {
    const session = this.session
    if (!session) return null
    try {
      session.stopping = true
      this.onHighlightAvailabilityChanged?.()
      this.requestStop()
      return await session.completed
    } finally {
      if (this.session === session) this.session = null
    }
  }
}
