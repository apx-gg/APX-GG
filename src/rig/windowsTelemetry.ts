export type RigGpuEngineReading = { engineType: string; utilizationPercent: number }
export type RigWindowsGpuCounter = {
  adapterLuid: string
  physicalIndex: number
  engines: RigGpuEngineReading[]
  dedicatedUsedBytes: number | null
  sharedUsedBytes: number | null
}
export type RigNvidiaReading = {
  gpuIndex: number
  uuid: string
  name: string
  pciBusId: string | null
  graphicsPercent: number | null
  dedicatedUsedBytes: number | null
  dedicatedCapacityBytes: number | null
  encoderPercent: number | null
  decoderPercent: number | null
  temperatureC: number | null
  temperatureLimitC: number | null
  marginC?:number|null
  memoryClockMHz?:number|null
  fanPercent?:number|null
  limitWatts?:number|null
  minWatts?:number|null
  maxWatts?:number|null
  defaultWatts?:number|null
  observedAt?:number
  thermalThrottle: boolean | null
  powerThrottle?: boolean | null
  throttleReasons: string | null
  graphicsClockMHz: number | null
  powerWatts: number | null
}
export type RigDriveReading = { id: string; readBytesPerSecond: number | null; writeBytesPerSecond: number | null; activePercent: number | null }
export type RigNetworkReading = { name: string; receiveBytesPerSecond: number | null; sendBytesPerSecond: number | null }
export type RigWindowsMetrics = {
  windowsAt?:number;nvidiaAt?:number
  logicalMHz?:Record<string,number>
  commitPercent?:number|null;pageReads?:number|null;diskByVolume?:Record<string,number>
  cpuClockMHz?:number|null
  sampledAt: number
  gpuCounters: RigWindowsGpuCounter[]
  nvidiaAdapters: RigNvidiaReading[]
  drives: RigDriveReading[]
  networks: RigNetworkReading[]
}
export type RigCounterValue = { path: string; value: number }

export function calculateRigCollectorCpuPercent(previousCpuSeconds: number | null, currentCpuSeconds: number, previousAt: number | null, currentAt: number, logicalProcessorCount: number) {
  if (previousCpuSeconds == null || !Number.isFinite(previousCpuSeconds) || !Number.isFinite(currentCpuSeconds) || currentCpuSeconds < previousCpuSeconds ||
    previousAt == null || !Number.isFinite(previousAt) || !Number.isFinite(currentAt) || currentAt <= previousAt || !Number.isFinite(logicalProcessorCount) || logicalProcessorCount < 1) return null
  return Math.min(100, Math.max(0, (currentCpuSeconds - previousCpuSeconds) * 100_000 / (currentAt - previousAt) / logicalProcessorCount))
}

const safeValue = (value: number | undefined): number | null => value != null && Number.isFinite(value) && value >= 0 ? value : null
const counterInstance = (path: string) => path.match(/\\(?:GPU Engine|GPU Adapter Memory|PhysicalDisk|Network Interface)\((.*?)\)\\([^\\]+)$/i)

export function aggregateGpuEngineUtilization(values: readonly { engineIndex: number; pid: number; value: number }[]) {
  const engines = new Map<number, number>()
  for (const value of values) {
    if (!Number.isInteger(value.engineIndex) || value.engineIndex < 0 || !Number.isInteger(value.pid) || value.pid < 0 || !Number.isFinite(value.value) || value.value < 0) continue
    engines.set(value.engineIndex, Math.min(100, (engines.get(value.engineIndex) ?? 0) + value.value))
  }
  return engines.size ? Math.max(...engines.values()) : null
}

export function parseWindowsCounterValues(input: { sampledAt: number; counters: readonly RigCounterValue[] }): RigWindowsMetrics {
  const gpu = new Map<string, { luid: string; physicalIndex: number; byType: Map<string, Map<number, number>>; dedicated: number | null; shared: number | null }>()
  const driveMap = new Map<string, RigDriveReading>()
  const networkMap = new Map<string, RigNetworkReading>()
  const getGpu = (luid: string, physicalIndex: number) => {
    const key = `${luid}:phys_${physicalIndex}`
    let item = gpu.get(key)
    if (!item) { item = { luid, physicalIndex, byType: new Map(), dedicated: null, shared: null }; gpu.set(key, item) }
    return item
  }
  const logicalMHz:Record<string,number>={}
  const diskByVolume:Record<string,number>={}
  let commitPercent:number|null=null,pageReads:number|null=null
  let cpuClockMHz:number|null=null
  for (const counter of input.counters) {
    if (!Number.isFinite(counter.value) || counter.value < 0) continue
    const core=counter.path.match(/\\processor information\((\d+,\d+)\)\\processor frequency$/i)
    if(core&&counter.value>0)logicalMHz[core[1]!]=counter.value
    if(counter.path.toLowerCase().endsWith('\\processor information(_total)\\processor frequency')&&counter.value>0)cpuClockMHz=counter.value
    if(counter.path.toLowerCase().endsWith('\\memory\\% committed bytes in use'))commitPercent=counter.value
    if(counter.path.toLowerCase().endsWith('\\memory\\page reads/sec'))pageReads=counter.value
    const volume=counter.path.match(/\\logicaldisk\(([a-z]):\)\\% disk time$/i)
    if(volume)diskByVolume[volume[1]!.toUpperCase()]=Math.min(100,counter.value)
    const match = counterInstance(counter.path)
    if (!match) continue
    const [, instance, counterName] = match
    if (/GPU Engine\(/i.test(counter.path)) {
      const engine = instance.match(/luid_(0x[\da-f]+_0x[\da-f]+)_phys_(\d+)_eng_(\d+)_engtype_([^)]*)/i)
      if (!engine || !/Utilization Percentage/i.test(counterName)) continue
      const item = getGpu(engine[1].toLowerCase(), Number(engine[2]))
      const type = engine[4].replace(/_\d+$/, '')
      const engineIndex = Number(engine[3])
      const byEngine = item.byType.get(type) ?? new Map<number, number>()
      byEngine.set(engineIndex, Math.min(100, (byEngine.get(engineIndex) ?? 0) + counter.value))
      item.byType.set(type, byEngine)
      continue
    }
    if (/GPU Adapter Memory\(/i.test(counter.path)) {
      const memory = instance.match(/luid_(0x[\da-f]+_0x[\da-f]+)_phys_(\d+)/i)
      if (!memory) continue
      const item = getGpu(memory[1].toLowerCase(), Number(memory[2]))
      if (/^Dedicated Usage$/i.test(counterName)) item.dedicated = counter.value
      if (/^Shared Usage$/i.test(counterName)) item.shared = counter.value
      continue
    }
    if (/PhysicalDisk/i.test(counter.path)) {
      const id = instance.trim()
      const reading = driveMap.get(id) ?? { id, readBytesPerSecond: null, writeBytesPerSecond: null, activePercent: null }
      if (/Disk Read Bytes\/sec/i.test(counterName)) reading.readBytesPerSecond = safeValue(counter.value)
      else if (/Disk Write Bytes\/sec/i.test(counterName)) reading.writeBytesPerSecond = safeValue(counter.value)
      else if (/% Disk Time|% Disk Busy/i.test(counterName)) reading.activePercent = Math.min(100, counter.value)
      driveMap.set(id, reading)
      continue
    }
    if (/Network Interface/i.test(counter.path)) {
      const name = instance.trim()
      const reading = networkMap.get(name) ?? { name, receiveBytesPerSecond: null, sendBytesPerSecond: null }
      if (/Bytes Received\/sec/i.test(counterName)) reading.receiveBytesPerSecond = safeValue(counter.value)
      else if (/Bytes Sent\/sec/i.test(counterName)) reading.sendBytesPerSecond = safeValue(counter.value)
      networkMap.set(name, reading)
    }
  }
  const gpuCounters = [...gpu.values()].map(item => ({
    adapterLuid: item.luid, physicalIndex: item.physicalIndex,
    engines: [...item.byType].map(([engineType, indices]) => ({ engineType,
      utilizationPercent: indices.size ? Math.max(...indices.values()) : 0 })),
    dedicatedUsedBytes: item.dedicated, sharedUsedBytes: item.shared,
  })).sort((a, b) => a.physicalIndex - b.physicalIndex || a.adapterLuid.localeCompare(b.adapterLuid))
  return { logicalMHz,diskByVolume,commitPercent,pageReads,cpuClockMHz,sampledAt: input.sampledAt, gpuCounters, nvidiaAdapters: [],
    drives: [...driveMap.values()].sort((a, b) => a.id.localeCompare(b.id)),
    networks: [...networkMap.values()].filter(item => !/^_total$/i.test(item.name)).sort((a, b) => a.name.localeCompare(b.name)) }
}

function csvField(value: string): string | null {
  const normalized = value.trim().replace(/^"|"$/g, '').trim()
  return !normalized || /^N\/?A$/i.test(normalized) || /^\[Not Supported\]$/i.test(normalized) ? null : normalized
}

function finiteNumber(value: string | null): number | null {
  if (value == null) return null
  const result = Number(value)
  return Number.isFinite(result) && result >= 0 ? result : null
}

export function parseNvidiaSmiLine(line: string): RigNvidiaReading | null {
  let fields = line.trim().split(',').map(csvField)
  if (fields.length === 12) fields = [...fields.slice(0, 10), null, null, null, null, null, ...fields.slice(10)]
  if (![17,20,23].includes(fields.length) || !fields[0] || !fields[2]) return null
  const [name, index, uuid, pciBusId, graphics, usedMb, totalMb, encoder, decoder, temperature, temperatureLimit, hwThermal, swThermal, hwSlowdown, swPower, clock, power] = fields
  const gpuIndex = finiteNumber(index)
  if (gpuIndex == null || !Number.isInteger(gpuIndex)) return null
  const active = (value: string | null) => value?.toLowerCase() === 'active'
  const inactive = (value: string | null) => value?.toLowerCase() === 'not active'
  const thermalValues = [hwThermal, swThermal]
  const thermalThrottle = thermalValues.some(active) ? true : thermalValues.every(inactive) ? false : null
  const powerThrottle = swPower == null ? null : active(swPower)
  const reasons = [
    active(hwThermal) ? 'Hardware thermal slowdown' : null,
    active(swThermal) ? 'Software thermal slowdown' : null,
    active(hwSlowdown) ? 'Hardware slowdown' : null,
    active(swPower) ? 'Software power cap' : null,
  ].filter((value): value is string => value != null)
  const throttleReasons = reasons.length ? reasons.join(', ')
    : [hwThermal, swThermal, hwSlowdown, swPower].every(inactive) ? 'No active thermal or power throttle indicators' : null
  return { gpuIndex, name, uuid, pciBusId, graphicsPercent: finiteNumber(graphics),
    dedicatedUsedBytes: finiteNumber(usedMb) == null ? null : finiteNumber(usedMb)! * 1024 ** 2,
    dedicatedCapacityBytes: finiteNumber(totalMb) == null ? null : finiteNumber(totalMb)! * 1024 ** 2,
    encoderPercent: finiteNumber(encoder), decoderPercent: finiteNumber(decoder), temperatureC: finiteNumber(temperature), temperatureLimitC:null,
    marginC:temperatureLimit!=null&&Number.isFinite(Number(temperatureLimit))?Number(temperatureLimit):null,
    ...(fields.length===23?{minWatts:finiteNumber(fields[20]!),maxWatts:finiteNumber(fields[21]!),defaultWatts:finiteNumber(fields[22]!)}:{}),
    ...(fields.length>=20?{memoryClockMHz:finiteNumber(fields[17]!),limitWatts:finiteNumber(fields[18]!),
      fanPercent:finiteNumber(fields[19]!)}:{}),
    thermalThrottle, powerThrottle, throttleReasons,
    graphicsClockMHz: finiteNumber(clock), powerWatts: finiteNumber(power) }
}

export function mergeRigWindowsMetrics(base: RigWindowsMetrics, nvidiaAdapters: readonly RigNvidiaReading[]): RigWindowsMetrics {
  return { ...base, nvidiaAdapters: [...nvidiaAdapters] }
}
