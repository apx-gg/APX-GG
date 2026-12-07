import { execFile } from 'node:child_process'
import { arch, cpus, freemem, platform, release, totalmem } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, screen } from 'electron'
import type { StudioSystemInfo } from '../../src/studio/types.js'

const run = promisify(execFile)
const inventoryTtl = 5 * 60_000
const driveTypes: Record<number, string> = { 2: 'Removable', 3: 'Fixed', 4: 'Network', 5: 'Optical', 6: 'RAM disk' }
const windowsInventory = `
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
  @{
    processor = @(Get-CimInstance Win32_Processor -Property Manufacturer,NumberOfCores,MaxClockSpeed -ErrorAction SilentlyContinue |
      Select-Object Manufacturer,NumberOfCores,MaxClockSpeed)
    graphics = @(Get-CimInstance Win32_VideoController -Property Name,DriverVersion -ErrorAction SilentlyContinue |
      Select-Object Name,DriverVersion)
    volumes = @(Get-CimInstance Win32_LogicalDisk -Property DeviceID,VolumeName,DriveType,Size,FreeSpace -ErrorAction SilentlyContinue |
      Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace)
  } | ConvertTo-Json -Depth 4 -Compress
`

type WindowsInventory = {
  processor: { Manufacturer: string; NumberOfCores: number; MaxClockSpeed: number }[]
  graphics: { Name: string; DriverVersion: string }[]
  volumes: { DeviceID: string; VolumeName: string; DriveType: number; Size: number | null; FreeSpace: number | null }[]
}
type Gpu = { deviceString?: string; vendorId?: number; deviceId?: number; driverVersion?: string }
type Inventory = Pick<StudioSystemInfo, 'cpuManufacturer' | 'physicalCores' | 'maxClockMHz' | 'gpuNames' | 'gpuAdapters' | 'volumes' | 'hardwareInventoryReadAt'>

export class StudioHardware {
  private inventory: Inventory = {}
  private pending?: Promise<Inventory>
  private previousCpu?: { idle: number; total: number }
  private resourceSample?: { time: number; cpu: number | null; appCpu: number | undefined; appMemory: number | null }

  systemInfo(): StudioSystemInfo {
    const now = performance.now()
    const processors = cpus()
    if (!this.resourceSample || now - this.resourceSample.time >= 1000) {
      const ticks = processors.reduce((sum, cpu) => ({
        idle: sum.idle + cpu.times.idle,
        total: sum.total + Object.values(cpu.times).reduce((total, time) => total + time, 0),
      }), { idle: 0, total: 0 })
      const previous = this.previousCpu
      const delta = previous && ticks.total - previous.total
      const busy = previous && delta && delta > 0 ? Math.min(100, Math.max(0, 100 * (1 - (ticks.idle - previous.idle) / delta))) : null
      const priorSample = this.resourceSample?.cpu
      const metrics = app.getAppMetrics()
      const readings = metrics.map((entry) => entry.cpu.percentCPUUsage).filter(Number.isFinite)
      this.resourceSample = {
        time: now, cpu: busy !== null && priorSample != null ? priorSample * 0.6 + busy * 0.4 : busy,
        appCpu: readings.length ? readings.reduce((sum, value) => sum + value, 0) : undefined,
        appMemory: metrics.length ? metrics.reduce((sum, entry) => sum + entry.memory.workingSetSize * 1024, 0) : null,
      }
      this.previousCpu = ticks
    }
    const primary = screen.getPrimaryDisplay().id
    return {
      ...this.inventory,
      platform: platform(), architecture: arch(), operatingSystem: `${platform()} ${release()}`,
      cpuModel: processors[0]?.model.trim() || null,
      logicalCores: processors.length || null,
      systemCpuPercent: this.resourceSample.cpu,
      memoryTotalBytes: totalmem(), memoryAvailableBytes: freemem(),
      hardwareVideoEncoding: app.getGPUFeatureStatus().video_encode === 'enabled',
      appCpuPercent: this.resourceSample.appCpu, appMemoryBytes: this.resourceSample.appMemory,
      displays: screen.getAllDisplays().map((display, index) => ({
        id: String(display.id), label: display.label || `Display ${index + 1}`,
        width: display.bounds.width, height: display.bounds.height,
        refreshRate: display.displayFrequency || 0, scaleFactor: display.scaleFactor, primary: display.id === primary,
      })),
    }
  }

  async refresh(force = false) {
    if (this.pending) return this.pending
    if (!force && this.inventory.hardwareInventoryReadAt && Date.now() - this.inventory.hardwareInventoryReadAt < inventoryTtl) return this.inventory
    this.pending = this.detectInventory().then((inventory) => { this.inventory = inventory; return inventory })
      .finally(() => { this.pending = undefined })
    return this.pending
  }

  private async detectInventory(): Promise<Inventory> {
    const win = process.platform === 'win32' && process.env.SystemRoot
      ? run(path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', windowsInventory],
        { timeout: 8000, windowsHide: true, maxBuffer: 128 * 1024 }).then(({ stdout }) => JSON.parse(stdout) as WindowsInventory).catch(() => null)
      : null
    const [details, chromium] = await Promise.all([win, app.getGPUInfo('complete').then((info) => (info as { gpuDevice?: Gpu[] }).gpuDevice ?? []).catch(() => [])])
    const adapters = new Map<string, string | null>()
    for (const gpu of chromium) {
      const name = gpu.deviceString?.trim() || (gpu.vendorId && gpu.deviceId ? `PCI ${gpu.vendorId.toString(16)}:${gpu.deviceId.toString(16)}` : '')
      if (name) adapters.set(name, gpu.driverVersion || null)
    }
    for (const gpu of details?.graphics ?? []) {
      if (gpu.Name) adapters.set(gpu.Name, gpu.DriverVersion || adapters.get(gpu.Name) || null)
    }
    const processors = details?.processor ?? []
    return {
      cpuManufacturer: processors[0]?.Manufacturer?.trim() || null,
      physicalCores: processors.length && processors.every((cpu) => cpu.NumberOfCores > 0)
        ? processors.reduce((sum, cpu) => sum + cpu.NumberOfCores, 0) : null,
      maxClockMHz: Math.max(0, ...processors.map((cpu) => cpu.MaxClockSpeed || 0)) || null,
      gpuNames: [...adapters.keys()], gpuAdapters: [...adapters].map(([name, driver]) => ({ name, driver })),
      volumes: details?.volumes.flatMap((volume) => volume.Size !== null && volume.Size > 0 && volume.FreeSpace !== null && volume.FreeSpace >= 0
        ? [{ mount: volume.DeviceID, label: volume.VolumeName || null, type: driveTypes[volume.DriveType] ?? 'Unknown',
          totalBytes: volume.Size, availableBytes: volume.FreeSpace }] : []),
      hardwareInventoryReadAt: Date.now(),
    }
  }
}
