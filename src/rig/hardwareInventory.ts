export type RigMemoryModule = {
  capacityBytes: number | null
  type: string | null
  configuredSpeedMHz: number | null
}

export type RigGpuAdapter = {
  name: string
  driver: string | null
  vendorId: string | null
  deviceId: string | null
  dedicatedMemoryBytes: number | null
  classification: 'integrated' | 'dedicated' | 'software' | 'unknown'
}

export type RigPhysicalDrive = {
  model: string
  sizeBytes: number | null
  mediaType: 'ssd' | 'hdd' | 'unspecified'
  interfaceType: string | null
  health: string | null
  temperatureC: number | null
}

export type RigHardwareDetails = {
  cpu: { manufacturer: string | null; physicalCores: number | null; logicalCores: number | null; maxClockMHz: number | null; l2CacheBytes: number | null; l3CacheBytes: number | null }
  gpus: RigGpuAdapter[]
  memoryModules: RigMemoryModule[]
  motherboard: { manufacturer: string | null; model: string | null; biosVersion: string | null; biosDate: string | null; systemManufacturer: string | null; systemModel: string | null }
  os: { caption: string | null; version: string | null; build: string | null; architecture: string | null; portable: boolean | null; powerSource: 'battery' | 'ac' | 'unknown' }
  physicalDrives: RigPhysicalDrive[]
}

export const EMPTY_HARDWARE_DETAILS: RigHardwareDetails = {
  cpu: { manufacturer: null, physicalCores: null, logicalCores: null, maxClockMHz: null, l2CacheBytes: null, l3CacheBytes: null },
  gpus: [], memoryModules: [],
  motherboard: { manufacturer: null, model: null, biosVersion: null, biosDate: null, systemManufacturer: null, systemModel: null },
  os: { caption: null, version: null, build: null, architecture: null, portable: null, powerSource: 'unknown' },
  physicalDrives: [],
}

type RawRecord = Record<string, unknown>
const record = (value: unknown): RawRecord | null => value && typeof value === 'object' && !Array.isArray(value) ? value as RawRecord : null
const list = (value: unknown): RawRecord[] => (Array.isArray(value) ? value : value == null ? [] : [value]).map(record)
  .filter((item): item is RawRecord => Boolean(item && Object.keys(item).length))
const stringValue = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null
const numberValue = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const first = (value: unknown) => list(value)[0] ?? null
const memoryTypeNames: Record<number, string> = { 20: 'DDR', 21: 'DDR2', 24: 'DDR3', 26: 'DDR4', 34: 'DDR5', 30: 'LPDDR', 35: 'LPDDR5' }

type CapacityReading={name:string;observedAt?:number;dedicatedCapacityBytes:number|null}
export function reconcileCapacity(gpus:RigGpuAdapter[],readings:CapacityReading[],now=Date.now()){
  const key=(name:string)=>name.trim().toLowerCase()
  return gpus.map(gpu=>{
    const candidates=readings.filter(r=>key(r.name)===key(gpu.name))
    const unique=candidates.length===1&&gpus.filter(g=>key(g.name)===key(gpu.name)).length===1
    const r=candidates[0],bytes=r?.dedicatedCapacityBytes
    const valid=unique&&gpu.vendorId?.toUpperCase()==='10DE'&&gpu.classification!=='software'&&
      r.observedAt!=null&&r.observedAt<=now&&now-r.observedAt<=5000&&Number.isSafeInteger(bytes)&&bytes!>0
    return {...gpu,dedicatedMemoryBytes:valid?bytes!:null}
  })
}

export function parseWindowsHardwareInventory(json: string): RigHardwareDetails {
  let parsed: unknown
  try { parsed = JSON.parse(json) } catch { return structuredClone(EMPTY_HARDWARE_DETAILS) }
  const root = record(parsed)
  if (!root) return structuredClone(EMPTY_HARDWARE_DETAILS)
  const processors = list(root.processor)
  const processor = processors[0] ?? null
  const system = first(root.computer)
  const baseboard = first(root.baseboard)
  const bios = first(root.bios)
  const os = first(root.os)
  const chassisValue = first(root.enclosure)?.ChassisTypes
  const chassis = (Array.isArray(chassisValue) ? chassisValue : chassisValue == null ? [] : [chassisValue])
    .map(numberValue).filter((value): value is number => value !== null)
  const portable = chassis.length ? chassis.some(value => [8, 9, 10, 14, 30, 31, 32].includes(value)) : null

  return {
    cpu: {
      manufacturer: [...new Set(processors.map(item => stringValue(item.Manufacturer)).filter((value): value is string => Boolean(value)))].join(' / ') || null,
      physicalCores: processors.length && processors.every(item => numberValue(item.NumberOfCores) != null)
        ? processors.reduce((sum, item) => sum + numberValue(item.NumberOfCores)!, 0) : null,
      logicalCores: processors.length && processors.every(item => numberValue(item.NumberOfLogicalProcessors) != null)
        ? processors.reduce((sum, item) => sum + numberValue(item.NumberOfLogicalProcessors)!, 0) : null,
      maxClockMHz: numberValue(processor?.MaxClockSpeed),
      l2CacheBytes: numberValue(processor?.L2CacheSize) == null ? null : numberValue(processor?.L2CacheSize)! * 1024,
      l3CacheBytes: numberValue(processor?.L3CacheSize) == null ? null : numberValue(processor?.L3CacheSize)! * 1024,
    },
    gpus: list(root.graphics).map(gpu => ({
      name: stringValue(gpu.Name) ?? 'Unknown graphics adapter', driver: stringValue(gpu.DriverVersion),
      vendorId: stringValue(gpu.VendorId), deviceId: stringValue(gpu.DeviceId),
      // Win32_VideoController.AdapterRAM is uint32 and cannot establish dedicated capacity.
      dedicatedMemoryBytes: (numberValue(gpu.AdapterRAM)??0)>0xffffffff ? numberValue(gpu.AdapterRAM) : null,
      classification: /microsoft basic render driver|\bwarp\b|software (?:rendering )?adapter/i.test(stringValue(gpu.Name) ?? '') ? 'software' as const : 'unknown' as const,
    })),
    memoryModules: list(root.memoryModules).map(module => {
      const memoryType = numberValue(module.SMBIOSMemoryType)
      return { capacityBytes: numberValue(module.Capacity), type: memoryType == null ? null : memoryTypeNames[memoryType] ?? `SMBIOS ${memoryType}`,
        configuredSpeedMHz: numberValue(module.ConfiguredClockSpeed) ?? numberValue(module.Speed) }
    }),
    motherboard: {
      manufacturer: stringValue(baseboard?.Manufacturer), model: stringValue(baseboard?.Product),
      biosVersion: stringValue(bios?.SMBIOSBIOSVersion) ?? stringValue(bios?.Version), biosDate: stringValue(bios?.ReleaseDate),
      systemManufacturer: stringValue(system?.Manufacturer), systemModel: stringValue(system?.Model),
    },
    os: {
      caption: stringValue(os?.Caption), version: stringValue(os?.Version), build: stringValue(os?.BuildNumber),
      architecture: stringValue(os?.OSArchitecture), portable,
      powerSource: root.powerSource === 'battery' || root.powerSource === 'ac' ? root.powerSource : 'unknown',
    },
    physicalDrives: list(root.physicalDrives).map(drive => ({
      model: stringValue(drive.FriendlyName) ?? stringValue(drive.Model) ?? 'Unknown drive', sizeBytes: numberValue(drive.Size),
      mediaType: drive.MediaType === 4 || drive.MediaType === 'SSD' ? 'ssd' : drive.MediaType === 3 || drive.MediaType === 'HDD' ? 'hdd' : 'unspecified',
      interfaceType: stringValue(drive.BusType) ?? stringValue(drive.InterfaceType),
      health: stringValue(drive.HealthStatus), temperatureC: numberValue(drive.Temperature),
    })),
  }
}
