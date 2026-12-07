import type { StudioOutput, StudioPerformancePreference, StudioSystemInfo } from './types.ts'

export function recommendStudioOutput(system: StudioSystemInfo, preference: StudioPerformancePreference | null): StudioOutput {
  const display = system.displays.find((candidate) => candidate.primary) ?? system.displays[0]
  const displayShortEdge = display ? Math.min(display.width, display.height) * display.scaleFactor : 1080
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
