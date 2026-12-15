export type CpuCounter = { idle: number; total: number }
export type CpuReading = { totalPercent: number | null; perCorePercent: number[] }

export function calculateCpuReading(previous: CpuCounter[] | null, current: CpuCounter[]): CpuReading {
  if (!previous || previous.length !== current.length || !current.length) return { totalPercent: null, perCorePercent: [] }
  const perCorePercent = current.map((now, index) => {
    const before = previous[index]
    const total = now.total - before.total
    const idle = now.idle - before.idle
    if (total <= 0 || idle < 0 || idle > total) return null
    return Math.min(100, Math.max(0, 100 * (1 - idle / total)))
  })
  const valid = perCorePercent.filter((value): value is number => value !== null)
  return { totalPercent: valid.length === perCorePercent.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null,
    perCorePercent: valid.length === perCorePercent.length ? perCorePercent as number[] : [] }
}

export type RigResourceSample = {
  logicalMHz?:Record<string,number>
  management?:import('./resources.ts').Report
  tree?:import("./receiptMetrics.ts").TreeReading
  commitPercent?:number|null;pageReads?:number|null;diskByVolume?:Record<string,number>
  cpuClockMHz?:number|null;windowsAt?:number;gpuAt?:number;nvidiaAt?:number;appCpu?:number|null;appMemory?:number|null
  at: number; cpuPercent: number | null; memoryUsedBytes: number | null; memoryTotalBytes: number | null
  gpuPercent?: number | null; vramUsedBytes?: number | null; vramTotalBytes?: number | null; encoderPercent?: number | null
  gpuMemoryClockMHz?:number|null;gpuFanPercent?:number|null;gpuLimitWatts?:number|null
  gpuThermalMarginC?:number|null
  gpuTemperatureC?: number | null; gpuTemperatureLimitC?: number | null; thermalThrottle?: boolean | null; powerThrottle?: boolean | null
  gpuClockMHz?: number | null; gpuPowerWatts?: number | null; cpuCorePercent?: number[]
  diskReadBytesPerSecond?: number | null; diskWriteBytesPerSecond?: number | null
  diskActivePercent?: number | null; networkReceiveBytesPerSecond?: number | null; networkSendBytesPerSecond?: number | null
}

export function appendBoundedSample<T>(history: readonly T[], next: T, limit = 60): T[] {
  const safeLimit = Math.max(1, Math.floor(limit))
  return [...history, next].slice(-safeLimit)
}
