import { execFile, spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import { verifiedOfflineSource } from './StudioLocalMedia.js'
import { offlineToolPaths } from './StudioOfflineRender.js'
import type { StudioAudioStream } from '../../src/studio/editorTypes.js'

const cache = new Map<string, Promise<number[]>>()
const streamCache = new Map<string, Promise<StudioAudioStream[]>>()
let queue = Promise.resolve()
let waiting = 0
const run = promisify(execFile)

export async function inspectStudioAudioStreams(id: string) {
  const tools = offlineToolPaths()
  if (!tools) return null
  const source = await verifiedOfflineSource(id, true)
  const details = await stat(source)
  const key = JSON.stringify([id, details.size, details.mtimeMs])
  const cached = streamCache.get(key)
  if (cached) return cached
  if (waiting >= 12) return null
  waiting++
  const probe = queue.then(async () => {
    const { stdout } = await run(tools.ffprobe, ['-v', 'error', '-select_streams', 'a',
      '-show_entries', 'stream=codec_name,channels:stream_tags=title,handler_name', '-of', 'json', source],
    { windowsHide: true, timeout: 7000, maxBuffer: 128 * 1024 })
    const { streams } = JSON.parse(stdout) as { streams?: {
      codec_name?: string; channels?: number; tags?: { title?: string; handler_name?: string }
    }[] }
    return (streams ?? []).slice(0, 32).map((stream, index): StudioAudioStream => ({
      index, codec: stream.codec_name || 'Unknown', channels: stream.channels ?? null,
      label: (stream.tags?.title || stream.tags?.handler_name || `Audio stream ${index + 1}`).slice(0, 100),
    }))
  }).finally(() => { waiting-- })
  queue = probe.then(() => undefined, () => undefined)
  void probe.catch(() => { if (streamCache.get(key) === probe) streamCache.delete(key) })
  streamCache.set(key, probe)
  while (streamCache.size > 64) streamCache.delete(streamCache.keys().next().value!)
  return probe
}

export async function readStudioWaveform(id: string, start: number, length: number, buckets: number, stream: number,
  options: { waveformThreads: number; waveformQueueLimit: number } = { waveformThreads: 2, waveformQueueLimit: 12 }) {
  const tools = offlineToolPaths()
  if (!tools) return null
  const source = await verifiedOfflineSource(id, true)
  const details = await stat(source)
  const key = JSON.stringify([id, details.size, details.mtimeMs, stream, start, length, buckets])
  const saved = cache.get(key)
  if (saved) return saved
  if (waiting >= options.waveformQueueLimit) return null
  waiting++
  const run = queue.then(() => decode(tools.ffmpeg, source, start, length, buckets, stream, options.waveformThreads)).finally(() => { waiting-- })
  queue = run.then(() => undefined, () => undefined)
  cache.set(key, run)
  while (cache.size > 64) cache.delete(cache.keys().next().value!)
  void run.catch(() => { cache.delete(key) })
  return run
}

function decode(tool: string, source: string, start: number, length: number, buckets: number, stream: number, threads: number) {
  const rate = 4000
  const peaks = Array<number>(buckets).fill(0)
  return new Promise<number[]>((resolve, reject) => {
    const child = spawn(tool, ['-nostdin', '-v', 'error', '-threads', String(threads), '-filter_threads', String(threads), '-ss', String(start), '-i', source, '-t', String(length),
      '-map', `0:a:${stream}`, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const deadline = setTimeout(() => child.kill(), 90_000)
    let index = 0
    let tail: Buffer | undefined
    child.stdout.on('data', (bytes: Buffer) => {
      const chunk = tail ? Buffer.concat([tail, bytes]) : bytes
      const complete = chunk.length - chunk.length % 2
      for (let offset = 0; offset < complete; offset += 2) {
        const bucket = Math.min(buckets - 1, Math.floor(index++ / (rate * length) * buckets))
        peaks[bucket] = Math.max(peaks[bucket], Math.abs(chunk.readInt16LE(offset)) / 32768)
      }
      tail = complete < chunk.length ? chunk.subarray(complete) : undefined
    })
    child.once('error', (error) => { clearTimeout(deadline); reject(error) })
    child.once('close', (code) => {
      clearTimeout(deadline)
      if (code === 0 && index) resolve(peaks)
      else reject(new Error('The source audio could not be decoded.'))
    })
  })
}
