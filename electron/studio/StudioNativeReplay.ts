import { execFile, spawn } from 'node:child_process'
import { open, readFile, readdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { promisify } from 'node:util'

const runTool = promisify(execFile)
const segmentSeconds = 2
const segmentName = /^segment-\d{8}\.mp4$/
type Segment = { name: string; start: number; end: number }

export function nativeReplaySegments(csv: string, duration: number): Segment[] {
  const segments = csv.trim().split(/\r?\n/).flatMap((line): Segment[] => {
    const [name, from, to] = line.split(',')
    const start = Number(from)
    const end = Number(to)
    return segmentName.test(name) && Boolean(from) && Boolean(to) && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start
      ? [{ name, start, end }] : []
  })
  const latest = segments.at(-1)?.end ?? 0
  return segments.filter((segment) => segment.end > latest - duration)
}

/** Mirror the active encoded stream into a bounded, independently seekable segment ring. */
export class StudioNativeReplay {
  private segments: Segment[] = []
  private closing = false
  private saving?: Promise<{ destination: string; seconds: number; start: number }>
  private failure: string | null = null
  private readonly stopped: Promise<void>
  private readonly child: ReturnType<typeof spawn>
  private readonly feed: Promise<void>
  private readonly ffmpeg: string
  private readonly directory: string
  private readonly duration: number

  constructor(ffmpeg: string, directory: string, source: string, duration: number) {
    this.ffmpeg = ffmpeg
    this.directory = directory
    this.duration = duration
    this.child = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-analyzeduration', '250000', '-probesize', '262144',
      '-i', 'pipe:0', '-map', '0', '-c', 'copy', '-f', 'segment', '-segment_time', String(segmentSeconds),
      '-reset_timestamps', '1', '-segment_list_type', 'csv', '-segment_list_size', String(Math.ceil(duration / segmentSeconds) + 2),
      '-segment_list', 'replay.csv', 'segment-%08d.mp4'], { cwd: directory, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
    let errors = ''
    this.child.stderr?.on('data', (data: Buffer) => { errors = (errors + data).slice(-1024) })
    this.child.stdin?.on('error', () => undefined)
    this.child.on('error', (error) => { this.failure = error.message })
    this.stopped = new Promise((resolve) => this.child.once('close', (code) => {
      if (!this.closing && code !== 0) this.failure ??= errors.trim() || 'The replay segmenter exited.'
      resolve()
    }))
    this.feed = this.tail(source).catch((error: Error) => {
      if (!this.closing) this.failure ??= error.message
      this.child.stdin?.destroy()
      this.child.kill()
    })
  }

  get available() { return !this.closing && !this.failure && this.segments.length > 0 && !this.saving }
  get error() { return this.failure }

  private async refresh() {
    const list = await readFile(path.join(this.directory, 'replay.csv'), 'utf8').catch(() => null)
    if (!list) return
    const segments = nativeReplaySegments(list, this.duration)
    if (!segments.length) return
    this.segments = segments
    const oldest = segments[0].name
    const entries = await readdir(this.directory)
    if (this.saving) return
    await Promise.allSettled(entries.filter((name) => segmentName.test(name) && name < oldest)
      .map((name) => unlink(path.join(this.directory, name))))
  }

  private async tail(source: string) {
    let file: Awaited<ReturnType<typeof open>> | undefined
    const buffer = Buffer.alloc(128 * 1024)
    let position = 0
    let refreshed = 0
    try {
      while (!this.closing && !this.failure) {
        if (!file) {
          try { file = await open(source, 'r') } catch (error) {
            if (!['ENOENT', 'EPERM', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
            await wait(100)
            continue
          }
        }
        const { bytesRead } = await file.read(buffer, 0, buffer.length, position)
        if (bytesRead > 0) {
          const sink = this.child.stdin
          if (!sink || sink.destroyed) break
          await new Promise<void>((resolve, reject) => sink.write(buffer.subarray(0, bytesRead), (error) => error ? reject(error) : resolve()))
          position += bytesRead
        } else await wait(100)
        if (performance.now() - refreshed >= 500) {
          await this.refresh()
          refreshed = performance.now()
        }
      }
    } finally {
      await file?.close()
      this.child.stdin?.end()
    }
  }

  save(destination: string, id: string) {
    if (!this.available) throw new Error(this.failure || 'Wait for the first native replay segment to finish.')
    this.saving = this.saveSegments(destination, id).finally(() => { this.saving = undefined })
    return this.saving
  }

  private async saveSegments(destination: string, id: string) {
    const segments = [...this.segments]
    const manifest = path.join(this.directory, `replay-${id}.ffconcat`)
    try {
      await writeFile(manifest, `ffconcat version 1.0\n${segments.map(({ name }) => `file '${name}'\n`).join('')}`, { flag: 'wx' })
      await runTool(this.ffmpeg, ['-nostdin', '-v', 'error', '-xerror', '-n', '-f', 'concat', '-safe', '1', '-i', manifest,
        '-map', '0', '-c', 'copy', '-movflags', '+faststart', destination], { windowsHide: true, timeout: 120_000 })
      return { destination, start: segments[0].start, seconds: segments.at(-1)!.end - segments[0].start }
    } finally {
      await unlink(manifest).catch(() => undefined)
    }
  }

  async close() {
    if (this.closing) return
    this.closing = true
    this.child.stdin?.destroy()
    this.child.kill()
    await Promise.allSettled([this.feed, this.stopped, this.saving])
  }
}
