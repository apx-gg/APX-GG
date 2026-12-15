import type { RigHardwareDetails } from './hardwareInventory.ts'
import type { StudioDisplay } from '../studio/types.ts'
import type { RigWindowsMetrics } from './windowsTelemetry.ts'

export type RigDiagnosticFinding = { title: string; supportingData: string; explanation: string; potentialImpact: string; confidence: 'low' | 'medium' | 'high'; nextStep: string }
export type RigDiagnosticSample = { at: number; cpuPercent: number | null; memoryUsedBytes: number | null; memoryTotalBytes: number | null;
  gpuPercent?: number | null; encoderPercent?: number | null; vramUsedBytes?: number | null; vramCapacityBytes?: number | null;
  gpuTemperatureC?: number | null; gpuTemperatureLimitC?: number | null; thermalThrottle?: boolean | null; powerThrottle?: boolean | null;
  cpuCorePercent?: number[]; diskActivePercent?: number | null }
export type RigDiagnosticVolume = { totalBytes: number; availableBytes: number }

export function deriveRigFindings(input: { samples: readonly RigDiagnosticSample[]; volumes: readonly RigDiagnosticVolume[]; cpuPercent: number | null; memoryTotalBytes: number | null; memoryAvailableBytes: number | null }): RigDiagnosticFinding[] {
  const findings: RigDiagnosticFinding[] = []
  const recent = input.samples.slice(-30).filter(sample => sample.cpuPercent != null)
  const highCpu = recent.filter(sample => sample.cpuPercent! >= 90)
  if (highCpu.length >= 20) findings.push({ title: 'Sustained high system CPU', supportingData: `${highCpu.length} of the latest ${recent.length} samples were at or above 90%.`,
    explanation: 'This is an observed CPU load pattern; it does not identify which process caused it or prove gaming latency.',
    potentialImpact: 'CPU-heavy workloads may compete for processor time.', confidence: 'medium', nextStep: 'Inspect the process list and repeat the observation during the workload.' })
  else if (input.cpuPercent != null) findings.push({ title: 'System CPU sample', supportingData: `Latest measured utilization: ${input.cpuPercent.toFixed(1)}%.`,
    explanation: 'A short sample is not enough to diagnose sustained saturation.', potentialImpact: 'No impact can be inferred from this reading alone.', confidence: 'low', nextStep: 'Review the one-minute history during the workload.' })

  const recentCore = input.samples.slice(-30).filter(sample => sample.cpuCorePercent?.length)
  const singleCorePressure = recentCore.filter(sample => Math.max(...sample.cpuCorePercent!) >= 95)
  if (singleCorePressure.length >= 20) findings.push({ title: 'One or more CPU cores are frequently saturated', supportingData: `${singleCorePressure.length} of ${recentCore.length} samples had at least one measured logical processor at or above 95%.`,
    explanation: 'Per-core load can reveal concentrated CPU work hidden by a lower whole-system average; it does not identify the cause.',
    potentialImpact: 'A game thread or background task may have limited processor headroom.', confidence: 'medium', nextStep: 'Compare per-core load with frame-time spikes and the game workload; review effective clocks when a supported provider is available.' })

  if (input.memoryTotalBytes && input.memoryAvailableBytes != null) {
    const availablePercent = input.memoryAvailableBytes / input.memoryTotalBytes * 100
    findings.push({ title: 'Available physical memory', supportingData: `${availablePercent.toFixed(1)}% reported available.`,
      explanation: 'Windows available memory includes reclaimable pages; this reading alone does not establish memory pressure.',
      potentialImpact: 'Low available memory can cause paging if the workload needs more memory.', confidence: 'low', nextStep: 'Review committed memory and paging activity in Windows if applications stall.' })
    if (availablePercent < 10) findings.push({ title: 'Low available system memory observed', supportingData: `${availablePercent.toFixed(1)}% of physical memory is reported available.`,
      explanation: 'This indicates limited immediately available memory, but does not establish paging or identify a process as the cause.',
      potentialImpact: 'Some workloads may experience additional memory pressure or paging.', confidence: 'medium', nextStep: 'Review commit, hard-fault and paging measurements during the same workload.' })
  }

  const recentGpu = input.samples.slice(-30).filter(sample => sample.gpuPercent != null && Number.isFinite(sample.gpuPercent))
  const saturatedGpu = recentGpu.filter(sample => sample.gpuPercent! >= 95)
  if (saturatedGpu.length >= 20) findings.push({ title: 'Sustained high GPU engine use', supportingData: `${saturatedGpu.length} of ${recentGpu.length} valid GPU samples were at or above 95%.`,
    explanation: 'This is a sustained utilization observation; it does not by itself prove a GPU bottleneck or exclude a frame-rate cap.',
    potentialImpact: 'The graphics adapter may have limited headroom for additional rendering work.', confidence: 'medium', nextStep: 'Compare frame times and GPU-engine use in the same repeatable game scene; inspect separate 3D, compute and encoder readings.' })

  const recentVram = input.samples.slice(-30).filter(sample => sample.vramUsedBytes != null && sample.vramCapacityBytes != null && sample.vramCapacityBytes > 0)
  const highVram = recentVram.filter(sample => sample.vramUsedBytes! / sample.vramCapacityBytes! >= 0.95)
  if (highVram.length >= 18) findings.push({ title: 'Dedicated VRAM is near reported capacity', supportingData: `${highVram.length} of ${recentVram.length} valid samples used at least 95% of reported dedicated memory.`,
    explanation: 'High allocation alone does not show that the game is paging or stuttering.', potentialImpact: 'Texture or render-target allocations may have less headroom.', confidence: 'medium', nextStep: 'Compare frame-time spikes and shared GPU memory use in the same scene before changing game settings.' })

  const gpuThermals = input.samples.slice(-30).filter(sample => sample.thermalThrottle != null || (sample.gpuTemperatureC != null && sample.gpuTemperatureLimitC != null && sample.gpuTemperatureLimitC > 0))
  const thermalThrottleCount = gpuThermals.filter(sample => sample.thermalThrottle === true).length
  if (thermalThrottleCount >= 3) findings.push({ title: 'GPU driver reports thermal slowdown', supportingData: `${thermalThrottleCount} of ${gpuThermals.length} valid samples reported an active thermal slowdown indicator.`,
    explanation: 'This is a driver-provided thermal indicator, not a diagnosis of the underlying cooling or workload cause.',
    potentialImpact: 'The GPU may reduce clocks while the reported condition is active.', confidence: 'high', nextStep: 'Compare temperature, clocks and the vendor control panel during the same period; inspect cooling and airflow without changing firmware settings.' })
  else {
    const nearReportedLimit = gpuThermals.filter(sample => sample.gpuTemperatureC != null && sample.gpuTemperatureLimitC != null
      && sample.gpuTemperatureLimitC > 0 && sample.gpuTemperatureC / sample.gpuTemperatureLimitC >= 0.95)
    if (nearReportedLimit.length >= 18) findings.push({ title: 'GPU temperature is near its reported driver limit', supportingData: `${nearReportedLimit.length} of ${gpuThermals.length} valid samples were within 5% of the reported temperature limit.`,
      explanation: 'Temperature proximity alone does not establish thermal throttling.', potentialImpact: 'Thermal headroom may be limited during the sampled workload.', confidence: 'medium', nextStep: 'Check whether the driver reports active thermal slowdown and compare sustained clocks under the same workload.' })
  }

  const powerSamples = input.samples.slice(-30).filter(sample => sample.powerThrottle != null)
  const powerThrottleCount = powerSamples.filter(sample => sample.powerThrottle === true).length
  if (powerThrottleCount >= 3) findings.push({ title: 'GPU driver reports a power cap', supportingData: `${powerThrottleCount} of ${powerSamples.length} valid samples reported the vendor software power-cap indicator.`,
    explanation: 'This reports an operating limit, not a confirmed performance fault; power management may be behaving as designed.',
    potentialImpact: 'The GPU may be operating within a power target during the sampled workload.', confidence: 'medium', nextStep: 'Compare clocks, board power, temperature and frame-time behavior; do not raise power limits without a validated manufacturer integration.' })

  const recentDisk = input.samples.slice(-30).filter(sample => sample.diskActivePercent != null && Number.isFinite(sample.diskActivePercent))
  const busyDisk = recentDisk.filter(sample => sample.diskActivePercent! >= 95)
  if (busyDisk.length >= 20) findings.push({ title: 'Sustained high physical-disk activity', supportingData: `${busyDisk.length} of ${recentDisk.length} valid samples reported at least 95% active time.`,
    explanation: 'High active time is an observation, not proof that storage caused frame-time degradation.', potentialImpact: 'Concurrent reads and writes may queue behind the active workload.', confidence: 'medium', nextStep: 'Compare disk activity and frame-time spikes with a repeated run; verify the game and capture destinations are on the measured drives.' })

  for (const volume of input.volumes.filter(item => item.totalBytes > 0 && item.availableBytes / item.totalBytes < 0.05)) {
    findings.push({ title: 'Storage volume has little free capacity', supportingData: `${(volume.availableBytes / volume.totalBytes * 100).toFixed(1)}% is available.`,
      explanation: 'This is a capacity observation, not a drive-health diagnosis.', potentialImpact: 'Recording or export may fail if the volume fills.', confidence: 'high', nextStep: 'Review the volume and choose another recording destination if needed.' })
  }
  return findings
}

export function buildSanitizedRigReport(input: {
  generatedAt: string
  operatingSystem: string
  architecture: string | undefined
  cpuModel: string | null
  cpuManufacturer: string | null | undefined
  logicalCores: number | null
  physicalCores: number | null | undefined
  maxClockMHz: number | null | undefined
  memoryTotalBytes: number | null
  memoryAvailableBytes: number | null
  hardwareDetails: RigHardwareDetails | undefined
  gpuAdapters: { name: string; driver: string | null }[] | undefined
  displays: StudioDisplay[]
  volumes: readonly RigDiagnosticVolume[]
  samples: readonly RigDiagnosticSample[]
  findings: readonly RigDiagnosticFinding[]
  rigTelemetry?: RigWindowsMetrics & { sampledAt: number; windowsSampleIntervalMs: number | null; nvidiaSampleIntervalMs: number | null; windowsCollectorCpuPercent: number | null }
}) {
  const validCpu = input.samples.map(sample => sample.cpuPercent).filter((value): value is number => value != null && Number.isFinite(value))
  const drives = input.rigTelemetry?.drives.filter(drive => !/^_total$/i.test(drive.id)) ?? []
  const aggregateKnown = (values: readonly (number | null | undefined)[]) => values.some(value => value != null)
    ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null
  const maxKnown = (values: readonly (number | null | undefined)[]) => values.some(value => value != null)
    ? Math.max(...values.filter((value): value is number => value != null)) : null
  const unavailable = [
    ...(!input.rigTelemetry?.nvidiaAdapters.length && !input.rigTelemetry?.gpuCounters.length ? ['GPU utilization and memory'] : []),
    ...(!input.rigTelemetry?.nvidiaAdapters.length ? ['Dedicated VRAM capacity, GPU temperature, encoder/decoder detail and hardware throttle status'] : []),
    'CPU temperature, GPU hotspot/memory temperature, motherboard and fan RPM sensors',
    'Disk response time, queue depth and confirmed physical-volume mapping',
    ...(!input.rigTelemetry?.networks.length ? ['Network throughput'] : []),
    'Committed memory and paging',
  ]
  return {
    schemaVersion: 1, generatedAt: input.generatedAt,
    hardware: {
      operatingSystem: input.operatingSystem, architecture: input.architecture ?? null,
      processor: { model: input.cpuModel, manufacturer: input.cpuManufacturer ?? null, physicalCores: input.physicalCores ?? null,
        logicalCores: input.logicalCores, advertisedMaxClockMHz: input.maxClockMHz ?? null },
      graphics: (input.gpuAdapters ?? []).map(gpu => ({ model: gpu.name, driver: gpu.driver })),
      memory: { totalBytes: input.memoryTotalBytes, availableBytes: input.memoryAvailableBytes,
        modules: (input.hardwareDetails?.memoryModules ?? []).map(module => ({ capacityBytes: module.capacityBytes, type: module.type, configuredSpeedMHz: module.configuredSpeedMHz })) },
      motherboard: input.hardwareDetails?.motherboard ?? null,
      physicalDrives: (input.hardwareDetails?.physicalDrives ?? []).map(({ model, sizeBytes, mediaType, interfaceType, health, temperatureC }) => ({ model, sizeBytes, mediaType, interfaceType, health, temperatureC })),
      displays: input.displays.map(({ label, width, height, refreshRate, scaleFactor, primary }) => ({ label, width, height, refreshRate, scaleFactor, primary })),
      volumeCapacity: input.volumes.map(({ totalBytes, availableBytes }) => ({ totalBytes, availableBytes })),
    },
    telemetry: { cpuSampleCount: validCpu.length, cpuAveragePercent: validCpu.length ? validCpu.reduce((sum, value) => sum + value, 0) / validCpu.length : null,
      cpuMaximumPercent: validCpu.length ? Math.max(...validCpu) : null,
      systemMemoryUsedPercent: input.memoryTotalBytes && input.memoryAvailableBytes != null ? (input.memoryTotalBytes - input.memoryAvailableBytes) / input.memoryTotalBytes * 100 : null,
      gpu: (input.rigTelemetry?.nvidiaAdapters ?? []).map(adapter => ({ name: adapter.name, gpuIndex: adapter.gpuIndex, utilizationPercent: adapter.graphicsPercent,
        dedicatedMemoryUsedBytes: adapter.dedicatedUsedBytes, dedicatedMemoryCapacityBytes: adapter.dedicatedCapacityBytes,
        encoderPercent: adapter.encoderPercent, decoderPercent: adapter.decoderPercent, temperatureC: adapter.temperatureC,
        thermalThrottle: adapter.thermalThrottle, throttleReasons: adapter.throttleReasons, graphicsClockMHz: adapter.graphicsClockMHz, powerWatts: adapter.powerWatts })),
      windowsGpuEngines: (input.rigTelemetry?.gpuCounters ?? []).map(adapter => ({ physicalIndex: adapter.physicalIndex, dedicatedUsedBytes: adapter.dedicatedUsedBytes,
        sharedUsedBytes: adapter.sharedUsedBytes, engines: adapter.engines.map(engine => ({ type: engine.engineType, utilizationPercent: engine.utilizationPercent })) })),
      disk: { readBytesPerSecond: aggregateKnown(drives.map(drive => drive.readBytesPerSecond)), writeBytesPerSecond: aggregateKnown(drives.map(drive => drive.writeBytesPerSecond)),
        maximumActivePercent: maxKnown(drives.map(drive => drive.activePercent)) },
      network: { receiveBytesPerSecond: aggregateKnown(input.rigTelemetry?.networks.map(adapter => adapter.receiveBytesPerSecond) ?? []),
        sendBytesPerSecond: aggregateKnown(input.rigTelemetry?.networks.map(adapter => adapter.sendBytesPerSecond) ?? []), adapterCount: input.rigTelemetry?.networks.length ?? 0 },
      provider: { sampledAt: input.rigTelemetry?.sampledAt ?? null, windowsIntervalMs: input.rigTelemetry?.windowsSampleIntervalMs ?? null,
        nvidiaIntervalMs: input.rigTelemetry?.nvidiaSampleIntervalMs ?? null, windowsCollectorCpuPercent: input.rigTelemetry?.windowsCollectorCpuPercent ?? null },
      unavailable },
    findings: input.findings.map(finding => ({ ...finding })),
    privacy: 'Report excludes account identifiers, serial numbers, executable paths and absolute filesystem paths by default.',
  }
}
