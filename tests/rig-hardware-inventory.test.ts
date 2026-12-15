import test from 'node:test'
import assert from 'node:assert/strict'
import { EMPTY_HARDWARE_DETAILS, parseWindowsHardwareInventory } from '../src/rig/hardwareInventory.ts'

test('hardware inventory parses CPU topology, cache, memory modules and firmware without serials', () => {
  const inventory = parseWindowsHardwareInventory(JSON.stringify({
    processor: [
      { Manufacturer: 'AuthenticAMD', NumberOfCores: 4, NumberOfLogicalProcessors: 8, MaxClockSpeed: 3800, L2CacheSize: 2048, L3CacheSize: 32768 },
      { Manufacturer: 'AuthenticAMD', NumberOfCores: 4, NumberOfLogicalProcessors: 8, MaxClockSpeed: 3800, L2CacheSize: 2048, L3CacheSize: 32768 },
    ],
    computer: [{ Manufacturer: 'APX Systems', Model: 'Gaming PC' }],
    baseboard: [{ Manufacturer: 'Board Co', Product: 'B550' }],
    bios: [{ SMBIOSBIOSVersion: '1.2.3', ReleaseDate: '20240101000000.000000+000' }],
    os: [{ Caption: 'Windows', Version: '10.0', BuildNumber: '26200', OSArchitecture: '64-bit' }],
    enclosure: [{ ChassisTypes: [3] }],
    memoryModules: [{ Capacity: 17179869184, SMBIOSMemoryType: 34, ConfiguredClockSpeed: 6000 }],
  }))
  assert.equal(inventory.cpu.physicalCores, 8)
  assert.equal(inventory.cpu.logicalCores, 16)
  assert.equal(inventory.cpu.l3CacheBytes, 32768 * 1024)
  assert.equal(inventory.memoryModules[0].type, 'DDR5')
  assert.equal(inventory.memoryModules[0].configuredSpeedMHz, 6000)
  assert.equal(inventory.motherboard.model, 'B550')
  assert.equal(inventory.os.build, '26200')
  assert.equal(inventory.os.portable, false)
  assert.equal(JSON.stringify(inventory).includes('SerialNumber'), false)
})

test('multiple adapters, storage classification, and unavailable hardware fields are preserved', () => {
  const inventory = parseWindowsHardwareInventory(JSON.stringify({
    graphics: [
      { Name: 'Adapter A', DriverVersion: '1', VendorId: '10DE', DeviceId: '1234', AdapterRAM: 8589934592 },
      { Name: 'Microsoft Basic Render Driver', DriverVersion: '2' },
    ],
    physicalDrives: [
      { FriendlyName: 'Drive A', Size: 1000, MediaType: 4, BusType: 'NVMe', HealthStatus: 'Healthy', Temperature: 42 },
      { Model: 'Drive B', Size: 2000, InterfaceType: 'SCSI' },
    ],
  }))
  assert.equal(inventory.gpus.length, 2)
  assert.equal(inventory.gpus[0].classification, 'unknown')
  assert.equal(inventory.gpus[1].classification, 'software')
  assert.equal(inventory.gpus[0].dedicatedMemoryBytes, 8589934592)
  assert.equal(inventory.physicalDrives[0].mediaType, 'ssd')
  assert.equal(inventory.physicalDrives[0].temperatureC, 42)
  assert.equal(inventory.physicalDrives[1].mediaType, 'unspecified')
  assert.equal(inventory.cpu.physicalCores, null)
  assert.equal(inventory.os.powerSource, 'unknown')
})

test('malformed and incomplete native inventory responses return explicit unavailable values', () => {
  assert.deepEqual(parseWindowsHardwareInventory('{not json'), EMPTY_HARDWARE_DETAILS)
  assert.deepEqual(parseWindowsHardwareInventory('null'), EMPTY_HARDWARE_DETAILS)
  const malformed = parseWindowsHardwareInventory(JSON.stringify({ processor: 'unexpected', memoryModules: [null, 1], graphics: {} }))
  assert.equal(malformed.cpu.physicalCores, null)
  assert.equal(malformed.memoryModules.length, 0)
  assert.equal(malformed.gpus.length, 0)
})
