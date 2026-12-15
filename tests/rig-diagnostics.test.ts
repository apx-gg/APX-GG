import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSanitizedRigReport, deriveRigFindings } from '../src/rig/diagnostics.ts'
import { EMPTY_HARDWARE_DETAILS } from '../src/rig/hardwareInventory.ts'

test('diagnostics report only sustained CPU patterns and low-capacity observations', () => {
  const samples = Array.from({ length: 30 }, (_, index) => ({ at: index * 1000, cpuPercent: index < 22 ? 95 : 30, memoryUsedBytes: null, memoryTotalBytes: null }))
  const findings = deriveRigFindings({ samples, volumes: [{ totalBytes: 100, availableBytes: 4 }], cpuPercent: 30, memoryTotalBytes: null, memoryAvailableBytes: null })
  assert.ok(findings.some(finding => finding.title === 'Sustained high system CPU' && finding.confidence === 'medium'))
  assert.ok(findings.some(finding => finding.title === 'Storage volume has little free capacity'))
  assert.ok(findings[0].explanation.includes('does not identify which process'))
})

test('hardware bottleneck diagnostics require sustained measured telemetry and distinguish observations from causes', () => {
  const samples = Array.from({ length: 30 }, (_, at) => ({ at, cpuPercent: 55, memoryUsedBytes: null, memoryTotalBytes: null,
    cpuCorePercent: [98, 50, 40], gpuPercent: 97, vramUsedBytes: 950, vramCapacityBytes: 1000,
    gpuTemperatureC: 86, gpuTemperatureLimitC: 90, thermalThrottle: false, powerThrottle: true, diskActivePercent: 98 }))
  const findings = deriveRigFindings({ samples, volumes: [], cpuPercent: 55, memoryTotalBytes: null, memoryAvailableBytes: null })
  for (const title of ['One or more CPU cores are frequently saturated', 'Sustained high GPU engine use', 'Dedicated VRAM is near reported capacity',
    'GPU temperature is near its reported driver limit', 'GPU driver reports a power cap', 'Sustained high physical-disk activity']) {
    assert.ok(findings.some(finding => finding.title === title), `expected ${title}`)
  }
  assert.ok(findings.every(finding => finding.explanation.length > 0 && finding.nextStep.length > 0 && finding.confidence))
  assert.ok(findings.find(finding => finding.title === 'Sustained high GPU engine use')?.explanation.includes('does not by itself prove'))
})

test('temperature alone does not claim thermal throttling and a driver flag must persist across samples', () => {
  const samples = Array.from({ length: 30 }, (_, at) => ({ at, cpuPercent: null, memoryUsedBytes: null, memoryTotalBytes: null,
    gpuTemperatureC: 80, gpuTemperatureLimitC: 90, thermalThrottle: false }))
  assert.ok(!deriveRigFindings({ samples, volumes: [], cpuPercent: null, memoryTotalBytes: null, memoryAvailableBytes: null })
    .some(finding => finding.title.includes('thermal slowdown')))
  samples[0]!.thermalThrottle = true
  assert.ok(!deriveRigFindings({ samples, volumes: [], cpuPercent: null, memoryTotalBytes: null, memoryAvailableBytes: null })
    .some(finding => finding.title.includes('thermal slowdown')))
  for (let index = 1; index < 4; index++) samples[index]!.thermalThrottle = true
  assert.ok(deriveRigFindings({ samples, volumes: [], cpuPercent: null, memoryTotalBytes: null, memoryAvailableBytes: null })
    .some(finding => finding.title === 'GPU driver reports thermal slowdown'))
})

test('diagnostic report is sanitized and preserves missing measurements as unavailable', () => {
  const report = buildSanitizedRigReport({ generatedAt: '2026-12-10T00:00:00.000Z', operatingSystem: 'Windows', architecture: 'x64', cpuModel: 'Test CPU',
    cpuManufacturer: 'Vendor', logicalCores: 8, physicalCores: 4, maxClockMHz: 3000, memoryTotalBytes: 100, memoryAvailableBytes: 50,
    hardwareDetails: { ...structuredClone(EMPTY_HARDWARE_DETAILS), physicalDrives: [{ model: 'Drive', sizeBytes: 100, mediaType: 'ssd', interfaceType: 'NVMe', health: null, temperatureC: null }] },
    gpuAdapters: [{ name: 'GPU', driver: '1.0' }], displays: [], volumes: [], samples: [{ at: 1, cpuPercent: 50, memoryUsedBytes: 50, memoryTotalBytes: 100 }], findings: [] })
  const json = JSON.stringify(report)
  assert.equal(report.telemetry.cpuAveragePercent, 50)
  assert.ok((report.telemetry.unavailable as string[]).includes('GPU utilization and memory'))
  assert.ok(!json.includes('C:\\Users'))
  assert.ok(!json.includes('SerialNumber'))
  assert.ok(!json.includes('accountId'))
})

test('diagnostic report includes measured Rig GPU, disk, network and provider samples', () => {
  const report = buildSanitizedRigReport({ generatedAt: '2026-12-12T00:00:00.000Z', operatingSystem: 'Windows', architecture: 'x64', cpuModel: 'Test CPU',
    cpuManufacturer: 'Vendor', logicalCores: 8, physicalCores: 4, maxClockMHz: 3000, memoryTotalBytes: 100, memoryAvailableBytes: 50,
    hardwareDetails: structuredClone(EMPTY_HARDWARE_DETAILS), gpuAdapters: [{ name: 'Test GPU', driver: '1.0' }], displays: [], volumes: [],
    samples: [{ at: 1, cpuPercent: 50, memoryUsedBytes: 50, memoryTotalBytes: 100 }], findings: [], rigTelemetry: {
      sampledAt: 12, gpuCounters: [], nvidiaAdapters: [{ gpuIndex: 0, name: 'Test GPU', uuid: 'private-uuid', pciBusId: '00000000:00:00.0',
        graphicsPercent: 44, dedicatedUsedBytes: 40, dedicatedCapacityBytes: 80, encoderPercent: 0, decoderPercent: 2, temperatureC: 65,
        temperatureLimitC: 80, thermalThrottle: false, throttleReasons: 'No active thermal or power throttle indicators', graphicsClockMHz: 1500, powerWatts: 100 }],
      drives: [{ id: 'D: private-label', readBytesPerSecond: 0, writeBytesPerSecond: 20, activePercent: 0 }],
      networks: [{ name: 'Private Adapter', receiveBytesPerSecond: 0, sendBytesPerSecond: 50 }], stale: false,
      windowsCountersAvailable: true, nvidiaSmiAvailable: true, windowsSampleIntervalMs: 1050, nvidiaSampleIntervalMs: 1000, windowsCollectorCpuPercent: 0.3,
    } })
  assert.equal((report.telemetry.gpu as Array<{ utilizationPercent: number }>)[0].utilizationPercent, 44)
  assert.equal((report.telemetry.disk as { readBytesPerSecond: number }).readBytesPerSecond, 0)
  assert.equal((report.telemetry.network as { receiveBytesPerSecond: number }).receiveBytesPerSecond, 0)
  assert.equal((report.telemetry.provider as { windowsCollectorCpuPercent: number }).windowsCollectorCpuPercent, 0.3)
  assert.ok(!(report.telemetry.unavailable as string[]).includes('GPU utilization and memory'))
  const json = JSON.stringify(report)
  assert.ok(!json.includes('private-uuid'))
  assert.ok(!json.includes('D: private-label'))
  assert.ok(!json.includes('Private Adapter'))
})
