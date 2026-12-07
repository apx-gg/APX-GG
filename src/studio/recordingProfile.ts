import type { StudioOutput, StudioPerformancePreference, StudioSettings, StudioSystemInfo } from './types.ts'

export function recommendStudioOutput(system: StudioSystemInfo, preference: StudioPerformancePreference | null,
  source?: { width: number; height: number }): StudioOutput {
  const display = system.displays.find((candidate) => candidate.primary) ?? system.displays[0]
  const displayShortEdge = source ? Math.min(source.width, source.height)
    : display ? Math.min(display.width, display.height) * display.scaleFactor : 1080
  const cores = system.logicalCores ?? 4
  const memoryGiB = (system.memoryTotalBytes ?? 8 * 1024 ** 3) / 1024 ** 3
  const hasHeadroom = cores >= 8 && memoryGiB >= 14 && system.hardwareVideoEncoding
  const qualityFirst = preference === 'quality-first'
  const lowHeadroom = cores < 6 || memoryGiB < 8
  const height = lowHeadroom || displayShortEdge < 1080 ? 720
    : hasHeadroom && qualityFirst && displayShortEdge >= 2160 && cores >= 12 && memoryGiB >= 28 ? 2160
      : hasHeadroom && qualityFirst && displayShortEdge >= 1440 ? 1440 : 1080
  const frameRate = !lowHeadroom && preference !== 'gameplay-first' && (display?.refreshRate || 60) >= 55
    && (hasHeadroom || (cores >= 8 && memoryGiB >= 14)) ? 60 : 30
  const bitrateMbps = height === 2160 ? 55 : height === 1440 ? 32 : height === 720 ? 8 : frameRate === 60 ? 22 : 12
  return { height, frameRate, bitrateMbps, codec: 'auto' }
}

export function studioMediaBudget(settings: StudioSettings, recommended: StudioOutput) {
  const native = settings.recordingBackend === 'native'
  const output = settings.output ?? recommended
  const videoMbps = native ? 8 : output.bitrateMbps
  const audioTracks = native ? settings.nativeAudio === 'system+mic' ? 3 : settings.nativeAudio === 'none' ? 0 : 2 : 1
  // Budget for the configured target, audio tracks and estimated container overhead.
  const bytesPerSecond = (videoMbps * 1e6 + audioTracks * 192_000) * 1.03 / 8
  return { videoMbps, bytesPerSecond, replayBytes: bytesPerSecond * settings.replayDurationSeconds }
}

export function studioBackgroundPolicy(manualGameplay: boolean, preference: StudioPerformancePreference | null,
  manualOutput: boolean, captureActive: boolean, foregroundGame: boolean) {
  const protectGameplay = manualGameplay || !manualOutput && preference === 'gameplay-first' && (captureActive || foregroundGame)
  return { protectGameplay, waveformThreads: protectGameplay ? 1 : 2, waveformQueueLimit: protectGameplay ? 4 : 12 }
}
