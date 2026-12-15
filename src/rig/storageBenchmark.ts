export const RIG_STORAGE_BENCHMARK_SIZES = [16, 32, 64, 128] as const
export const RIG_STORAGE_BENCHMARK_RESERVE_BYTES = 256 * 1024 ** 2

export function validateRigStorageBenchmark(availableBytes: number, requestedBytes: number, captureBusy: boolean): string | null {
  if (captureBusy) return 'Stop recording and replay capture before running a storage benchmark.'
  if (!RIG_STORAGE_BENCHMARK_SIZES.some(size => size * 1024 ** 2 === requestedBytes)) return 'Choose a supported benchmark size.'
  if (!Number.isFinite(availableBytes) || availableBytes < requestedBytes + RIG_STORAGE_BENCHMARK_RESERVE_BYTES) return 'The volume needs more free space for a temporary benchmark file.'
  return null
}

export function benchmarkMegabytesPerSecond(bytes: number, elapsedMilliseconds: number): number | null {
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(elapsedMilliseconds) || elapsedMilliseconds <= 0) return null
  return bytes / 1024 ** 2 / (elapsedMilliseconds / 1000)
}
