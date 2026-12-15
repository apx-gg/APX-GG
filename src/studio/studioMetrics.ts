const mediaTicksPerSecond = 10_000_000

/** Derives an observed rate from consecutive native worker counters and the media clock. */
export function measuredCounterFps(previousCount: number, currentCount: number, previousTicks: number, currentTicks: number): number | null {
  const countDelta = currentCount - previousCount
  const tickDelta = currentTicks - previousTicks
  if (![previousCount, currentCount, previousTicks, currentTicks].every(Number.isFinite) || countDelta < 0 || tickDelta <= 0) return null
  return Math.round(countDelta / (tickDelta / mediaTicksPerSecond) * 10) / 10
}
