import { execFile, spawn } from 'node:child_process'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { offlineFrameCount, type OfflineExportPlan } from '../../src/studio/offlineExportPlan.ts'

const run = promisify(execFile)
const execOptions = { windowsHide: true, timeout: 15_000 }
type Encoder = 'libx264' | 'h264_nvenc' | 'h264_amf' | 'h264_qsv' | 'h264_videotoolbox'
type EditedAcceleration = { cudaDecode?: boolean; gpuResident?: boolean }

const cudaDevice = ['-init_hw_device', 'cuda=apx:0']
const cudaInput = ['-hwaccel', 'cuda', '-hwaccel_device', 'apx', '-hwaccel_output_format', 'cuda']

function encoderOptions(encoder: Encoder) {
  if (encoder === 'libx264') return ['-preset', 'veryfast']
  if (encoder === 'h264_videotoolbox') return ['-allow_sw', '0']
  return []
}

export async function chooseOfflineEncoder(ffmpeg: string, plan: OfflineExportPlan, signal: AbortSignal): Promise<Encoder> {
  const { stdout } = await run(ffmpeg, ['-hide_banner', '-encoders'], { ...execOptions, signal })
  const candidates: Encoder[] = process.platform === 'darwin'
    ? ['h264_videotoolbox', 'libx264'] : ['h264_nvenc', 'h264_amf', 'h264_qsv', 'libx264']
  for (const encoder of candidates) {
    signal.throwIfAborted()
    if (!stdout.includes(` ${encoder} `)) continue
    try {
      await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `color=black:s=${plan.width}x${plan.height}:r=${plan.frameRate}`,
        '-frames:v', '8', '-pix_fmt', 'yuv420p', '-c:v', encoder, ...encoderOptions(encoder),
        '-b:v', String(plan.bitrate), '-f', 'null', '-'], { ...execOptions, timeout: 4000, signal })
      return encoder
    } catch { signal.throwIfAborted() }
  }
  throw new Error('No H.264 encoder passed the offline export check.')
}

export async function probeEditedAcceleration(ffmpeg: string, encoder: Encoder, sources: readonly string[],
  plan: OfflineExportPlan, signal: AbortSignal): Promise<EditedAcceleration> {
  const result: EditedAcceleration = {}
  if (encoder === 'h264_nvenc') {
    try {
      for (const source of new Set(sources)) {
        await run(ffmpeg, ['-v', 'error', ...cudaDevice, ...cudaInput, '-i', source,
          '-an', '-frames:v', '4', '-vf', 'hwdownload,format=nv12', '-f', 'null', '-'],
        { ...execOptions, timeout: 5000, signal })
      }
      result.cudaDecode = true
    } catch { signal.throwIfAborted() }
    const overlapFrames = plan.segments.reduce((sum, clip) => sum + (clip.overlapFrames ?? 0), 0)
    if (result.cudaDecode && !plan.titles?.length && overlapFrames <= 180
      && plan.segments.every((clip) => clip.sourceWidth === plan.width && clip.sourceHeight === plan.height)) {
      try {
        if (overlapFrames) {
          const { stdout } = await run(ffmpeg, ['-hide_banner', '-h', 'filter=blend'], { ...execOptions, signal })
          if (!/all_opacity\s+<double>\s+\S*T/.test(stdout)) return result
        }
        await run(ffmpeg, ['-v', 'error', ...cudaDevice, '-filter_hw_device', 'apx', ...cudaInput,
          '-i', sources[0], '-an', '-frames:v', '4', '-vf', 'hwdownload,format=nv12,hwupload',
          '-c:v', 'h264_nvenc', '-f', 'null', '-'], { ...execOptions, timeout: 5000, signal })
        result.gpuResident = true
      } catch { signal.throwIfAborted() }
    }
  }
  return result
}

export function offlineToolPaths() {
  const ffmpeg = process.env.APX_STUDIO_FFMPEG
  if (!ffmpeg || !path.isAbsolute(ffmpeg)) return null
  const probe = process.env.APX_STUDIO_FFPROBE
  const ffprobe = probe && path.isAbsolute(probe) ? probe : path.join(path.dirname(ffmpeg), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
  return { ffmpeg, ffprobe }
}

type Stream = {
  codec_type: string
  codec_name: string
  width: number
  height: number
  pix_fmt: string
  avg_frame_rate: string
  r_frame_rate: string
  sample_aspect_ratio: string
  field_order: string
  start_time: string
  duration: string
  color_range: string
  color_space: string
  color_transfer: string
  color_primaries: string
  nb_frames?: string
  channels?: number
  tags?: { rotate?: string }
  side_data_list?: unknown[]
}

export async function inspectOfflineSource(ffprobe: string, source: string, plan: OfflineExportPlan, signal: AbortSignal) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', source], { ...execOptions, signal })
  const { streams, format } = JSON.parse(stdout) as { streams: Stream[]; format: { duration?: string } }
  const video = streams.find((stream) => stream.codec_type === 'video')
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  const { width, height, frameRate } = plan
  if (streams.length !== 2 || !video || !audio || video.codec_name !== 'h264' || audio.codec_name !== 'aac'
    || (audio.channels !== 1 && audio.channels !== 2)
    || video.width !== width || video.height !== height || video.pix_fmt !== 'yuv420p'
    || video.avg_frame_rate !== `${frameRate}/1` || video.r_frame_rate !== `${frameRate}/1`
    || video.sample_aspect_ratio !== '1:1' || video.field_order !== 'progressive'
    || Number(video.start_time) !== 0 || !Number.isFinite(Number(audio.start_time))
    || Number(audio.start_time) < -0.024 || Number(audio.start_time) > 0
    || video.color_range !== 'tv' || video.color_space !== 'bt709' || video.color_transfer !== 'bt709'
    || video.color_primaries !== 'bt709' || video.tags?.rotate || video.side_data_list?.length) {
    throw new Error('Offline export requires matching progressive H.264/AAC clips with constant frame timing and SDR BT.709 color.')
  }
  const durations = [video.duration, audio.duration, format.duration].map(Number).filter((duration) => Number.isFinite(duration) && duration > 0)
  return { duration: Math.min(...durations), channels: audio.channels }
}

export async function inspectOfflineAudio(ffprobe: string, source: string, signal: AbortSignal) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', source], { ...execOptions, signal })
  const { streams, format } = JSON.parse(stdout) as { streams: Stream[]; format: { duration?: string } }
  const audio = streams.filter((stream) => stream.codec_type === 'audio')
  const offset = Number(audio[0]?.start_time ?? 0)
  if (audio.length !== 1 || (audio[0].channels !== 1 && audio[0].channels !== 2) || !Number.isFinite(offset) || offset < -0.024 || offset > 0.025) {
    throw new Error('Offline export requires an audio source with one track and normal start timing.')
  }
  const durations = [audio[0].duration, format.duration].map(Number).filter((duration) => Number.isFinite(duration) && duration > 0)
  return { duration: Math.min(...durations), channels: audio[0].channels }
}

function outputArguments(plan: OfflineExportPlan, encoder: Encoder, destination: string, gpuFrames = false) {
  const frames = offlineFrameCount(plan)
  const seconds = (frames / plan.frameRate).toFixed(9)
  // Reserve the front index before writing media, so finalization doesn't have
  // to move the entire encoded payload on slower destination drives.
  const indexReserve = 131_072 + frames * 64 + Math.ceil(frames * 48_000 / plan.frameRate / 1024) * 48
  return ['-map', '[v]', '-map', '[a]', '-t', seconds, '-r', String(plan.frameRate),
    '-c:v', encoder, ...encoderOptions(encoder), '-b:v', String(plan.bitrate), ...(gpuFrames ? [] : ['-pix_fmt', 'yuv420p']),
    '-color_range', 'tv', '-colorspace', 'bt709', '-color_trc', 'bt709', '-color_primaries', 'bt709',
    '-c:a', 'aac', '-b:a', '192k', '-moov_size', String(indexReserve), '-f', 'mp4', destination]
}

function residentVideoFilters(plan: OfflineExportPlan) {
  const { frameRate: fps } = plan
  const filters: string[] = []
  const spans: string[] = []
  const download = 'hwdownload,format=nv12,format=yuv420p'
  const upload = 'format=nv12,hwupload'
  for (const [index, section] of plan.segments.entries()) {
    const head = section.overlapFrames ?? 0
    const tail = plan.segments[index + 1]?.overlapFrames ?? 0
    const fadeInEnd = Math.max(head, section.fadeIn ?? 0)
    const fadeOutStart = Math.min(section.frames - tail, section.frames - (section.fadeOut ?? 0))
    const pieces = [
      { label: `head${index}`, start: 0, end: head, kind: 'head' },
      { label: `fadein${index}`, start: head, end: fadeInEnd, kind: 'in' },
      { label: `plain${index}`, start: fadeInEnd, end: fadeOutStart, kind: 'plain' },
      { label: `fadeout${index}`, start: fadeOutStart, end: section.frames - tail, kind: 'out' },
      { label: `tail${index}`, start: section.frames - tail, end: section.frames, kind: 'tail' },
    ].filter(({ start, end }) => end > start)
    const split = pieces.length === 1 ? '' : `,split=${pieces.length}`
    filters.push(`[${index}:v]fps=${fps}:start_time=0,setsar=1${split}${pieces.map(({ label }) => `[in${label}]`).join('')}`)
    for (const piece of pieces) {
      let chain = `[in${piece.label}]trim=start_frame=${piece.start}:end_frame=${piece.end},settb=1/${fps},setpts=N`
      if (piece.kind !== 'plain') chain += `,${download}`
      if (piece.kind === 'in' || piece.kind === 'out') {
        chain += `,fade=t=${piece.kind}:s=0:n=${piece.end - piece.start}:color=0x050506,${upload}`
      }
      filters.push(`${chain}[${piece.label}]`)
      if (piece.kind === 'head') {
        const blend = `apx${index}`
        if (head > 1) {
          const commands = Array.from({ length: head - 1 }, (_, offset) => {
            const frame = offset + 1
            // Update between frame timestamps to avoid rounding at the sendcmd boundary.
            return `${((frame - .5) / fps).toFixed(6)} blend@${blend} all_opacity ${(frame / head).toFixed(8)}`
          }).join(';')
          filters.push(`[${piece.label}]sendcmd=c='${commands}'[ramp${index}]`)
        } else filters.push(`[${piece.label}]null[ramp${index}]`)
        filters.push(`[ramp${index}][tail${index - 1}]blend@${blend}=all_mode=normal:all_opacity=0:shortest=1,${upload}[mix${index}]`)
        spans.push(`[mix${index}]`)
      } else if (piece.kind !== 'tail') spans.push(`[${piece.label}]`)
    }
  }
  filters.push(`${spans.join('')}concat=n=${spans.length}:v=1:a=0,settb=1/${fps},setpts=N[v]`)
  return filters
}

export function editedOfflineArguments(plan: OfflineExportPlan, sources: readonly string[], audioSources: readonly string[],
  titleSources: readonly string[], destination: string, encoder: Encoder = 'libx264', audioChannels: readonly number[] = [],
  acceleration: EditedAcceleration = {}) {
  const fps = plan.frameRate
  const seconds = (frames: number) => (frames / fps).toFixed(9)
  const audio = plan.audio ?? []
  const titles = plan.titles ?? []
  const videoInputsWithAudio = new Set<number>()
  const externalAudioInputs: string[][] = []
  const audioInputs = audio.map(({ assetId, startFrame, frames }, index) => {
    const matched = plan.segments.findIndex((segment, candidate) => !videoInputsWithAudio.has(candidate)
      && segment.assetId === assetId && segment.startFrame === startFrame && segment.frames === frames)
    if (matched >= 0) {
      videoInputsWithAudio.add(matched)
      return matched
    }
    const next = plan.segments.length + externalAudioInputs.length
    externalAudioInputs.push(['-vn', '-seek_timestamp', '1', '-ss', seconds(startFrame), '-t', seconds(frames + fps), '-i', audioSources[index]])
    return next
  })
  const inputs = plan.segments.flatMap(({ startFrame, frames }, index) => [
    '-threads', '2', ...(videoInputsWithAudio.has(index) ? [] : ['-an']), ...(acceleration.cudaDecode ? cudaInput : []),
    '-seek_timestamp', '1', '-ss', seconds(startFrame), '-t', seconds(frames + fps), '-i', sources[index],
  ])
  inputs.push(...externalAudioInputs.flat())
  inputs.push(...titleSources.flatMap((source) => ['-i', source]))
  const filters = acceleration.gpuResident ? residentVideoFilters(plan) : []
  const spans: string[] = []
  function fades(frames: number, fadeIn = 0, fadeOut = 0, options: string) {
    return (fadeIn ? `,fade=t=in:s=0:n=${fadeIn}:${options}` : '')
      + (fadeOut ? `,fade=t=out:s=${frames - fadeOut}:n=${fadeOut}:${options}` : '')
  }
  for (const [index, segment] of (acceleration.gpuResident ? [] : plan.segments).entries()) {
    const head = segment.overlapFrames ?? 0
    const tail = plan.segments[index + 1]?.overlapFrames ?? 0
    const factors = [plan.width / segment.sourceWidth!, plan.height / segment.sourceHeight!]
    const scale = segment.cover ? Math.max(...factors) : Math.min(...factors)
    const width = Math.max(2, Math.round(segment.sourceWidth! * scale / 2) * 2)
    const height = Math.max(2, Math.round(segment.sourceHeight! * scale / 2) * 2)
    const sections = [head > 0 ? `h${index}` : '', `m${index}`, tail > 0 ? `t${index}` : ''].filter(Boolean)
    const box = segment.cover ? `crop=${plan.width}:${plan.height}:(iw-ow)/2:(ih-oh)/2`
      : `pad=${plan.width}:${plan.height}:(ow-iw)/2:(oh-ih)/2:color=0x050506`
    const systemFrames = acceleration.cudaDecode ? 'hwdownload,format=nv12,format=yuv420p,' : ''
    const normalize = `[${index}:v]${systemFrames}fps=${fps}:start_time=0,scale=${width}:${height}:flags=bicubic,${box},setsar=1`
      + fades(segment.frames, segment.fadeIn, segment.fadeOut, 'color=0x050506')
    filters.push(sections.length === 1 ? `${normalize}[${sections[0]}]` : `${normalize},split=${sections.length}${sections.map((name) => `[${name}]`).join('')}`)
    const cut = (name: string, start: number, end: number) => filters.push(
      `[${name}]trim=start_frame=${start}:end_frame=${end},setpts=N/(${fps}*TB)[${name}cut]`)
    if (head) {
      cut(`h${index}`, 0, head)
      filters.push(`[t${index - 1}cut][h${index}cut]blend=all_expr='A*(1-T/${seconds(head)})+B*T/${seconds(head)}':shortest=1[b${index}]`)
      spans.push(`[b${index}]`)
    }
    cut(`m${index}`, head, segment.frames - tail)
    spans.push(`[m${index}cut]`)
    if (tail) cut(`t${index}`, segment.frames - tail, segment.frames)
  }
  const total = offlineFrameCount(plan)
  if (!acceleration.gpuResident) filters.push(`${spans.join('')}concat=n=${spans.length}:v=1:a=0,settb=1/${fps},setpts=N${titles.length ? '[base]' : '[v]'}`)
  for (const [index, title] of titles.entries()) {
    const previous = index === 0 ? 'base' : `title${index - 1}`
    const next = index === titles.length - 1 ? 'v' : `title${index}`
    const input = plan.segments.length + externalAudioInputs.length + index
    let overlay = `${input}:v`
    if (title.fadeIn || title.fadeOut) {
      overlay = `art${index}`
      filters.push(`[${input}:v]format=rgba,loop=loop=-1:size=1:start=0,fps=${fps},trim=end_frame=${title.frames},settb=1/${fps},setpts=N`
        + fades(title.frames, title.fadeIn, title.fadeOut, 'alpha=1') + `,setpts=PTS+${title.at}[${overlay}]`)
    }
    filters.push(`[${previous}][${overlay}]overlay=enable='gte(t,${seconds(title.at)})*lt(t,${seconds(title.at + title.frames)})'[${next}]`)
  }
  const samples = (frames: number) => frames * 48_000 / fps
  for (const [index, entry] of audio.entries()) {
    const input = audioInputs[index]
    const stereo = audioChannels[index] === 1 ? 'pan=stereo|c0=c0|c1=c0,' : ''
    const reset = `[${input}:a]${stereo}aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=end_sample=${samples(entry.frames)},asetpts=N/SR/TB`
    const fadeIn = entry.fadeIn ? `,afade=t=in:ss=0:ns=${samples(entry.fadeIn)}` : ''
    const fadeOut = entry.fadeOut ? `,afade=t=out:ss=${samples(entry.frames - entry.fadeOut)}:ns=${samples(entry.fadeOut)}` : ''
    const delay = entry.at ? `,adelay=${samples(entry.at)}S|${samples(entry.at)}S` : ''
    filters.push(`${reset},volume=${entry.gain}${fadeIn}${fadeOut}${delay},apad,atrim=end_sample=${samples(total)}[a${index}]`)
  }
  filters.push(audio.length ? `${audio.map((_, index) => `[a${index}]`).join('')}amix=inputs=${audio.length}:duration=longest:dropout_transition=0,volume=${audio.length}[a]`
    : `anullsrc=r=48000:cl=stereo,atrim=end_sample=${samples(total)}[a]`)
  return [...(acceleration.cudaDecode ? cudaDevice : []), ...(acceleration.gpuResident ? ['-filter_hw_device', 'apx'] : []),
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:3', ...inputs,
    '-filter_complex_threads', '2', '-filter_complex', filters.join(';'), ...outputArguments(plan, encoder, destination, acceleration.gpuResident)]
}

export function offlineArguments(plan: OfflineExportPlan, sources: readonly string[], destination: string, encoder: Encoder = 'libx264',
  audioChannels: readonly number[] = []) {
  const fps = plan.frameRate
  const seconds = (frame: number) => (frame / fps).toFixed(9)
  const inputs = plan.segments.flatMap(({ startFrame, frames }, index) => [
    '-seek_timestamp', '1', '-ss', seconds(startFrame), '-t', seconds(frames + fps), '-i', sources[index],
  ])
  const filters = plan.segments.flatMap(({ frames }, index) => [
    `[${index}:v]fps=${fps}:start_time=0,trim=end_frame=${frames},setpts=N/(${fps}*TB)[v${index}]`,
    `[${index}:a]${audioChannels[index] === 1 ? 'pan=stereo|c0=c0|c1=c0,' : ''}aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,atrim=end_sample=${frames * 48_000 / fps},asetpts=N/SR/TB[a${index}]`,
  ])
  const tracks = plan.segments.map((_, index) => `[v${index}][a${index}]`).join('')
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:3', ...inputs,
    '-filter_complex', [...filters, `${tracks}concat=n=${plan.segments.length}:v=1:a=1[v][a]`].join(';'),
    ...outputArguments(plan, encoder, destination)]
}

export async function verifyOfflineMp4(ffprobe: string, destination: string, plan: OfflineExportPlan, signal: AbortSignal) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', destination], { ...execOptions, signal })
  const { streams, format } = JSON.parse(stdout) as { streams: Stream[]; format: { duration: string; format_name: string } }
  const video = streams.find((stream) => stream.codec_type === 'video')
  const audio = streams.find((stream) => stream.codec_type === 'audio')
  const frames = offlineFrameCount(plan)
  const duration = frames / plan.frameRate
  const validDuration = (value: string) => Number.isFinite(Number(value)) && Math.abs(Number(value) - duration) <= 1 / plan.frameRate + 0.001
  if (!format.format_name.split(',').includes('mp4') || !video || !audio || streams.length !== 2
    || video.codec_name !== 'h264' || audio.codec_name !== 'aac' || Number(video.nb_frames) !== frames
    || video.width !== plan.width || video.height !== plan.height || video.avg_frame_rate !== `${plan.frameRate}/1`
    || !validDuration(format.duration) || !validDuration(video.duration) || !validDuration(audio.duration)) {
    throw new Error(`The finalized MP4 failed verification. Expected ${frames} frames at ${plan.frameRate} fps and ${duration} s. Found ${video?.nb_frames ?? 'unknown'} frames, ${video?.avg_frame_rate ?? 'unknown'} fps, video ${video?.duration ?? 'unknown'} s, audio ${audio?.duration ?? 'unknown'} s and container ${format.duration ?? 'unknown'} s.`)
  }
}

export async function finalizeLegacyMp4(ffmpeg: string, ffprobe: string, input: string, output: string, signal: AbortSignal) {
  await renderOffline(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-progress', 'pipe:3',
    '-i', input, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
    '-movflags', '+faststart', '-f', 'mp4', output], signal, () => undefined)
  const { stdout } = await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', output], { ...execOptions, signal })
  const { streams, format } = JSON.parse(stdout) as { streams: Stream[]; format: { duration: string } }
  if (!streams.some((video) => video.codec_name === 'h264' && Number(video.nb_frames) > 0)
    || !streams.some((audio) => audio.codec_name === 'aac' && Number(audio.duration) > 0)
    || !Number.isFinite(Number(format.duration)) || Number(format.duration) <= 0) {
    throw new Error('The compatible MP4 failed its container check.')
  }
}

export async function renderOffline(ffmpeg: string, args: string[], signal: AbortSignal,
  progress: (frames: number, wallSeconds: number) => void) {
  signal.throwIfAborted()
  const started = performance.now()
  const child = spawn(ffmpeg, args, { windowsHide: true, signal, stdio: ['ignore', 'ignore', 'pipe', 'pipe'] })
  let diagnostics = ''
  child.stderr!.setEncoding('utf8').on('data', (chunk) => { diagnostics = (diagnostics + chunk).slice(-1500) })
  const stats = createInterface({ input: child.stdio[3] as NodeJS.ReadableStream })
  stats.on('line', (line) => {
    if (!line.startsWith('frame=')) return
    const frames = Number(line.slice(6))
    if (Number.isFinite(frames)) progress(frames, (performance.now() - started) / 1000)
  })
  const exited = new Promise<number | null>((resolve) => {
    child.once('error', (error) => { diagnostics ||= error.message })
    child.once('close', resolve)
  })
  try {
    const code = await exited
    signal.throwIfAborted()
    if (code !== 0) throw new Error(`Offline rendering failed. ${diagnostics.trim()}`)
  } finally {
    stats.close()
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await exited
  }
}
