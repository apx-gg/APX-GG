import { execFile } from 'node:child_process'
import { arch, cpus, freemem, platform, release, totalmem } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { app, screen } from 'electron'
import type { StudioSystemInfo } from '../../src/studio/types.js'
import { parseWindowsHardwareInventory,reconcileCapacity } from '../../src/rig/hardwareInventory.js'
import { appendBoundedSample, calculateCpuReading, type CpuCounter, type RigResourceSample } from '../../src/rig/telemetry.js'
import { RigWindowsTelemetry } from './RigWindowsTelemetry.js'

const run = promisify(execFile)
const inventoryTtl = 5 * 60_000
const driveTypes: Record<number, string> = { 2: 'Removable', 3: 'Fixed', 4: 'Network', 5: 'Optical', 6: 'RAM disk' }
const windowsInventory = `
  [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $physicalDrives = @(try { Get-PhysicalDisk -ErrorAction Stop | ForEach-Object { $counter = Get-StorageReliabilityCounter -PhysicalDisk $_ -ErrorAction SilentlyContinue; [pscustomobject]@{ FriendlyName=$_.FriendlyName; Size=$_.Size; MediaType=[string]$_.MediaType; BusType=[string]$_.BusType; HealthStatus=[string]$_.HealthStatus; Temperature=$counter.Temperature } } } catch { @() })
    if (-not $physicalDrives.Count) { $physicalDrives = @(Get-CimInstance Win32_DiskDrive -Property Model,Size,InterfaceType -ErrorAction SilentlyContinue | Select-Object Model,Size,InterfaceType) }
  @{
    processor = @(Get-CimInstance Win32_Processor -Property Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,L2CacheSize,L3CacheSize -ErrorAction SilentlyContinue |
      Select-Object Manufacturer,NumberOfCores,NumberOfLogicalProcessors,MaxClockSpeed,L2CacheSize,L3CacheSize)
    graphics = @(Get-CimInstance Win32_VideoController -Property Name,DriverVersion,AdapterRAM,PNPDeviceID -ErrorAction SilentlyContinue |
      ForEach-Object { $vendor = $null; $device = $null; if ($_.PNPDeviceID -match 'VEN_([0-9A-F]{4}).*DEV_([0-9A-F]{4})') { $vendor = $Matches[1]; $device = $Matches[2] }; [pscustomobject]@{ Name=$_.Name; DriverVersion=$_.DriverVersion; AdapterRAM=$_.AdapterRAM; VendorId=$vendor; DeviceId=$device } })
    computer = @(Get-CimInstance Win32_ComputerSystem -Property Manufacturer,Model -ErrorAction SilentlyContinue | Select-Object Manufacturer,Model)
    baseboard = @(Get-CimInstance Win32_BaseBoard -Property Manufacturer,Product -ErrorAction SilentlyContinue | Select-Object Manufacturer,Product)
    bios = @(Get-CimInstance Win32_BIOS -Property SMBIOSBIOSVersion,Version,ReleaseDate -ErrorAction SilentlyContinue | Select-Object SMBIOSBIOSVersion,Version,ReleaseDate)
    os = @(Get-CimInstance Win32_OperatingSystem -Property Caption,Version,BuildNumber,OSArchitecture -ErrorAction SilentlyContinue | Select-Object Caption,Version,BuildNumber,OSArchitecture)
    enclosure = @(Get-CimInstance Win32_SystemEnclosure -Property ChassisTypes -ErrorAction SilentlyContinue | Select-Object ChassisTypes)
    memoryModules = @(Get-CimInstance Win32_PhysicalMemory -Property Capacity,SMBIOSMemoryType,ConfiguredClockSpeed,Speed -ErrorAction SilentlyContinue |
      Select-Object Capacity,SMBIOSMemoryType,ConfiguredClockSpeed,Speed)
    physicalDrives = $physicalDrives
    volumes = @(Get-CimInstance Win32_LogicalDisk -Property DeviceID,VolumeName,DriveType,Size,FreeSpace -ErrorAction SilentlyContinue |
      Select-Object DeviceID,VolumeName,DriveType,Size,FreeSpace)
  } | ConvertTo-Json -Depth 4 -Compress
`

type WindowsInventory = {
  processor: { Manufacturer: string; NumberOfCores: number; NumberOfLogicalProcessors: number; MaxClockSpeed: number }[]
  graphics: { Name: string; DriverVersion: string; AdapterRAM?: number; VendorId?: string; DeviceId?: string }[]
  computer: unknown[]; baseboard: unknown[]; bios: unknown[]; os: unknown[]; enclosure: unknown[]; memoryModules: unknown[]; physicalDrives: unknown[]
  volumes: { DeviceID: string; VolumeName: string; DriveType: number; Size: number | null; FreeSpace: number | null }[]
}
type Gpu = { deviceString?: string; vendorId?: number; deviceId?: number; driverVersion?: string }
type Inventory = Pick<StudioSystemInfo, 'cpuManufacturer' | 'physicalCores' | 'maxClockMHz' | 'gpuNames' | 'gpuAdapters' | 'volumes' | 'hardwareInventoryReadAt' | 'hardwareDetails'>

export class StudioHardware {
  private readonly rigTelemetry = new RigWindowsTelemetry()
  private inventory: Inventory = {}
  private pending?: Promise<Inventory>
  private previousCpu?: CpuCounter[]
  private resourceSample?: { time: number; cpu: number | null; perCoreCpu: number[]; appCpu: number | undefined; appMemory: number | null }
  private resourceHistory: RigResourceSample[] = []
  private readonly inventoryListeners=new Set<(system:StudioSystemInfo)=>void>()

  onInventoryRefresh(listener:(system:StudioSystemInfo)=>void){this.inventoryListeners.add(listener);return()=>this.inventoryListeners.delete(listener)}

  setRigMonitoringActive(active: boolean) {
    if (active) this.rigTelemetry.start()
    else this.rigTelemetry.stop()
  }

  systemInfo(): StudioSystemInfo {
    const now = performance.now()
    const processors = cpus()
    const rigTelemetry = this.rigTelemetry.snapshot()
    const nvidiaPrimary = rigTelemetry.nvidiaAdapters.find(adapter => adapter.gpuIndex === 0)
    const graphicsEngines = rigTelemetry.gpuCounters.flatMap(adapter => adapter.engines)
    const graphics3d = graphicsEngines.filter(engine => /^(3d|graphics|compute|cuda)$/i.test(engine.engineType)).map(engine => engine.utilizationPercent)
    const gpuPercent = nvidiaPrimary?.graphicsPercent ?? (graphics3d.length ? Math.max(...graphics3d) : null)
    const encoderEngines = graphicsEngines.filter(engine => /video.?encode/i.test(engine.engineType)).map(engine => engine.utilizationPercent)
    const encoderPercent = nvidiaPrimary?.encoderPercent ?? (encoderEngines.length ? Math.max(...encoderEngines) : null)
    const drives = rigTelemetry.drives.filter(drive => !/^_total$/i.test(drive.id))
    const sumKnown = (values: Array<number | null>) => values.some(value => value != null)
      ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null
    const maxKnown = (values: Array<number | null>) => values.some(value => value != null)
      ? Math.max(...values.filter((value): value is number => value != null)) : null
    if (!this.resourceSample || now - this.resourceSample.time >= 1000) {
      const ticks = processors.map(cpu => ({ idle: cpu.times.idle, total: Object.values(cpu.times).reduce((total, time) => total + time, 0) }))
      const reading = calculateCpuReading(this.previousCpu ?? null, ticks)
      const busy = reading.totalPercent
      const priorSample = this.resourceSample?.cpu
      const metrics = app.getAppMetrics()
      this.processes=metrics.map(p=>({pid:p.pid,type:p.type}))
      const readings = metrics.map((entry) => entry.cpu.percentCPUUsage).filter(Number.isFinite)
      this.resourceSample = {
        time: now, cpu: busy !== null && priorSample != null ? priorSample * 0.6 + busy * 0.4 : busy, perCoreCpu: reading.perCorePercent,
        appCpu: readings.length ? readings.reduce((sum, value) => sum + value, 0) : undefined,
        appMemory: metrics.length ? metrics.reduce((sum, entry) => sum + entry.memory.workingSetSize * 1024, 0) : null,
      }
      this.previousCpu = ticks
      this.resourceHistory = appendBoundedSample(this.resourceHistory, {
        commitPercent:rigTelemetry.commitPercent,pageReads:rigTelemetry.pageReads,diskByVolume:rigTelemetry.diskByVolume,
        tree:rigTelemetry.tree,cpuClockMHz:rigTelemetry.cpuClockMHz,
        windowsAt:rigTelemetry.windowsAt,nvidiaAt:nvidiaPrimary?.observedAt,
        gpuAt:nvidiaPrimary?.graphicsPercent!=null?nvidiaPrimary.observedAt:rigTelemetry.windowsAt,
        appCpu:this.resourceSample.appCpu,appMemory:this.resourceSample.appMemory,
        at: Date.now(), cpuPercent: this.resourceSample.cpu,
        memoryUsedBytes: Math.max(0, totalmem() - freemem()), memoryTotalBytes: totalmem(),
        gpuPercent, vramUsedBytes: nvidiaPrimary?.dedicatedUsedBytes ?? null,
        vramTotalBytes: nvidiaPrimary?.dedicatedCapacityBytes ?? null,
        encoderPercent, gpuTemperatureC: nvidiaPrimary?.temperatureC ?? null,
        gpuMemoryClockMHz:nvidiaPrimary?.memoryClockMHz??null,gpuFanPercent:nvidiaPrimary?.fanPercent??null,gpuLimitWatts:nvidiaPrimary?.limitWatts??null,
        gpuThermalMarginC:nvidiaPrimary?.marginC??null,
        gpuTemperatureLimitC: nvidiaPrimary?.temperatureLimitC ?? null, thermalThrottle: nvidiaPrimary?.thermalThrottle ?? null,
        powerThrottle: nvidiaPrimary?.powerThrottle ?? null, gpuClockMHz: nvidiaPrimary?.graphicsClockMHz ?? null,
        gpuPowerWatts: nvidiaPrimary?.powerWatts ?? null, cpuCorePercent: reading.perCorePercent,
        diskReadBytesPerSecond: sumKnown(drives.map(drive => drive.readBytesPerSecond)),
        diskWriteBytesPerSecond: sumKnown(drives.map(drive => drive.writeBytesPerSecond)),
        diskActivePercent: maxKnown(drives.map(drive => drive.activePercent)),
        networkReceiveBytesPerSecond: sumKnown(rigTelemetry.networks.map(adapter => adapter.receiveBytesPerSecond)),
        networkSendBytesPerSecond: sumKnown(rigTelemetry.networks.map(adapter => adapter.sendBytesPerSecond)),
      }, 900)
    }
    const details=this.inventory.hardwareDetails
    const gpus=details&&reconcileCapacity(details.gpus,rigTelemetry.nvidiaAdapters)
    const primary = screen.getPrimaryDisplay().id
    return {
      ...this.inventory,
      hardwareDetails:details&&gpus?{...details,gpus}:undefined,
      gpuAdapters:this.inventory.gpuAdapters?.map(g=>({...g,dedicatedMemoryBytes:gpus?.find(item=>item.name===g.name)?.dedicatedMemoryBytes??null})),
      platform: platform(), architecture: arch(), operatingSystem: `${platform()} ${release()}`,
      cpuModel: processors[0]?.model.trim() || null,
      logicalCores: processors.length || null,
      systemCpuPercent: this.resourceSample.cpu,
      perCoreCpuPercent: this.resourceSample.perCoreCpu,
      memoryTotalBytes: totalmem(), memoryAvailableBytes: freemem(),
      hardwareVideoEncoding: app.getGPUFeatureStatus().video_encode === 'enabled',
      appCpuPercent: this.resourceSample.appCpu, appMemoryBytes: this.resourceSample.appMemory,
      rigTelemetry,
      displays: screen.getAllDisplays().map((display, index) => ({
        id: String(display.id), label: display.label || `Display ${index + 1}`,
        width: display.bounds.width, height: display.bounds.height,
        refreshRate: display.displayFrequency || 0, scaleFactor: display.scaleFactor, primary: display.id === primary,
      })),
    }
  }

  processes:{pid:number;type:string}[]=[]
  latest(){return this.resourceHistory.at(-1)}
  history(limit=900): RigResourceSample[] { return this.resourceHistory.slice(-limit).map(sample => ({ ...sample })) }

  async refresh(force = false) {
    if (this.pending) return this.pending
    if (!force && this.inventory.hardwareInventoryReadAt && Date.now() - this.inventory.hardwareInventoryReadAt < inventoryTtl) return this.inventory
    this.pending = this.detectInventory().then((inventory) => { this.inventory = inventory;for(const listener of this.inventoryListeners){try{void listener(this.systemInfo())}catch{/* listeners do not block inventory refresh */}}return inventory })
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
    const hardwareDetails = details ? parseWindowsHardwareInventory(JSON.stringify(details)) : undefined
    const gpuDetails = new Map((hardwareDetails?.gpus ?? []).map(gpu => [gpu.name, gpu]))
    const mergedAdapters = [...adapters].map(([name, driver]) => ({ ...gpuDetails.get(name), name, driver: driver || gpuDetails.get(name)?.driver || null,
      classification: gpuDetails.get(name)?.classification ?? 'unknown' as const }))
    return {
      cpuManufacturer: hardwareDetails?.cpu.manufacturer ?? (processors[0]?.Manufacturer?.trim() || null),
      physicalCores: processors.length && processors.every((cpu) => cpu.NumberOfCores > 0)
        ? processors.reduce((sum, cpu) => sum + cpu.NumberOfCores, 0) : null,
      maxClockMHz: Math.max(0, ...processors.map((cpu) => cpu.MaxClockSpeed || 0)) || null,
      gpuNames: mergedAdapters.map(gpu => gpu.name), gpuAdapters: mergedAdapters,
      hardwareDetails,
      volumes: details?.volumes.flatMap((volume) => volume.Size !== null && volume.Size > 0 && volume.FreeSpace !== null && volume.FreeSpace >= 0
        ? [{ mount: volume.DeviceID, label: volume.VolumeName || null, type: driveTypes[volume.DriveType] ?? 'Unknown',
          totalBytes: volume.Size, availableBytes: volume.FreeSpace }] : []),
      hardwareInventoryReadAt: Date.now(),
    }
  }
}
