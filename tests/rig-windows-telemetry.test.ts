import test from 'node:test'
import assert from 'node:assert/strict'
import { aggregateGpuEngineUtilization, calculateRigCollectorCpuPercent, parseNvidiaSmiLine, parseWindowsCounterValues } from '../src/rig/windowsTelemetry.ts'

test('Rig collector CPU uses bounded cumulative process deltas and rejects invalid intervals', () => {
  assert.equal(calculateRigCollectorCpuPercent(2, 3, 1_000, 2_000, 4), 25)
  assert.equal(calculateRigCollectorCpuPercent(2, 3, 2_000, 1_000, 4), null)
  assert.equal(calculateRigCollectorCpuPercent(3, 2, 1_000, 2_000, 4), null)
})

test('Windows GPU counters preserve adapter identity and keep engine classes separate', () => {
  const result = parseWindowsCounterValues({ sampledAt: 10, counters: [
    { path: '\\\\HOST\\GPU Engine(pid_12_luid_0x00000000_0x0000af38_phys_0_eng_0_engtype_3D)\\Utilization Percentage', value: 32 },
    { path: '\\\\HOST\\GPU Engine(pid_13_luid_0x00000000_0x0000af38_phys_0_eng_0_engtype_3D)\\Utilization Percentage', value: 18 },
    { path: '\\\\HOST\\GPU Engine(pid_12_luid_0x00000000_0x0000af38_phys_0_eng_2_engtype_VideoDecode)\\Utilization Percentage', value: 91 },
    { path: '\\\\HOST\\GPU Adapter Memory(luid_0x00000000_0x0000af38_phys_0)\\Dedicated Usage', value: 2 ** 30 },
    { path: '\\\\HOST\\GPU Adapter Memory(luid_0x00000000_0x0000af38_phys_0)\\Shared Usage', value: 128 },
  ] })
  assert.equal(result.gpuCounters.length, 1)
  assert.equal(result.gpuCounters[0].adapterLuid, '0x00000000_0x0000af38')
  assert.equal(result.gpuCounters[0].dedicatedUsedBytes, 2 ** 30)
  assert.deepEqual(result.gpuCounters[0].engines, [
    { engineType: '3D', utilizationPercent: 50 }, { engineType: 'VideoDecode', utilizationPercent: 91 },
  ])
})

test('GPU engine aggregation caps same-engine process usage and rejects invalid readings', () => {
  assert.equal(aggregateGpuEngineUtilization([{ engineIndex: 0, pid: 1, value: 80 }, { engineIndex: 0, pid: 2, value: 50 },
    { engineIndex: 1, pid: 2, value: 20 }, { engineIndex: -1, pid: 3, value: 90 }]), 100)
  assert.equal(aggregateGpuEngineUtilization([]), null)
})

test('Windows disk and network counters preserve measured idle zero and adapter names', () => {
  const result = parseWindowsCounterValues({ sampledAt: 20, counters: [
    { path: '\\\\HOST\\PhysicalDisk(1 D:)\\Disk Read Bytes/sec', value: 0 },
    { path: '\\\\HOST\\PhysicalDisk(1 D:)\\Disk Write Bytes/sec', value: 512 },
    { path: '\\\\HOST\\PhysicalDisk(1 D:)\\% Disk Time', value: 2 },
    { path: '\\\\HOST\\Network Interface(Ethernet Adapter)\\Bytes Received/sec', value: 0 },
    { path: '\\\\HOST\\Network Interface(Ethernet Adapter)\\Bytes Sent/sec', value: 20 },
    { path: '\\\\HOST\\Network Interface(_Total)\\Bytes Sent/sec', value: 500 },
  ] })
  assert.deepEqual(result.drives, [{ id: '1 D:', readBytesPerSecond: 0, writeBytesPerSecond: 512, activePercent: 2 }])
  assert.deepEqual(result.networks, [{ name: 'Ethernet Adapter', receiveBytesPerSecond: 0, sendBytesPerSecond: 20 }])
})

test('NVIDIA telemetry parses per-adapter GPU metrics and leaves unsupported values unavailable', () => {
  const reading = parseNvidiaSmiLine('NVIDIA GeForce RTX 5060, 0, GPU-uuid, 00000000:01:00.0, 37, 773, 8151, 12, 0, 48, 87, Not Active, Not Active, Not Active, Not Active, 2520, 25.3')
  assert.deepEqual(reading, { gpuIndex: 0, name: 'NVIDIA GeForce RTX 5060', uuid: 'GPU-uuid', pciBusId: '00000000:01:00.0',
    graphicsPercent: 37, dedicatedUsedBytes: 773 * 1024 ** 2, dedicatedCapacityBytes: 8151 * 1024 ** 2,
    encoderPercent: 12, decoderPercent: 0, temperatureC: 48, temperatureLimitC: null, marginC:87, thermalThrottle: false, powerThrottle: false, throttleReasons: 'No active thermal or power throttle indicators', graphicsClockMHz: 2520, powerWatts: 25.3 })
  const unsupported = parseNvidiaSmiLine('NVIDIA Adapter, 1, GPU-uuid2, 00000000:02:00.0, N/A, N/A, N/A, N/A, N/A, N/A, N/A, [Not Supported], [Not Supported], [Not Supported], [Not Supported], N/A, N/A')
  assert.equal(unsupported?.graphicsPercent, null)
  assert.equal(unsupported?.temperatureC, null)
  const throttled = parseNvidiaSmiLine('NVIDIA Adapter, 1, GPU-uuid3, 00000000:02:00.0, 80, 900, 8000, 0, 0, 88, 90, Active, Not Active, Not Active, Not Active, 1000, 150')
  assert.equal(throttled?.thermalThrottle, true)
  assert.equal(throttled?.powerThrottle, false)
  assert.equal(throttled?.throttleReasons, 'Hardware thermal slowdown')
  const powerLimited = parseNvidiaSmiLine('NVIDIA Adapter, 1, GPU-uuid5, 00000000:02:00.0, 80, 900, 8000, 0, 0, 88, 90, Not Active, Not Active, Not Active, Active, 1000, 150')
  assert.equal(powerLimited?.powerThrottle, true)
  assert.equal(parseNvidiaSmiLine('malformed'), null)
  const baseOnly = parseNvidiaSmiLine('NVIDIA Adapter, 2, GPU-uuid4, 00000000:03:00.0, 42, 1200, 8000, 25, 0, 63, 1800, 120')
  assert.equal(baseOnly?.graphicsPercent, 42)
  assert.equal(baseOnly?.temperatureC, 63)
  assert.equal(baseOnly?.thermalThrottle, null)
  assert.equal(baseOnly?.temperatureLimitC, null)
})
