import {treeReading,type ProcessCost,type TreeReading} from '../../src/rig/receiptMetrics.ts'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { availableParallelism } from 'node:os'
import { calculateRigCollectorCpuPercent, parseNvidiaSmiLine, parseWindowsCounterValues, type RigCounterValue, type RigNvidiaReading, type RigWindowsMetrics } from '../../src/rig/windowsTelemetry.ts'

const sampleIntervalMs = 1_000
const staleAfterMs = 5_000
const powershellScript = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$nextTree=0
$paths = @(
  '\Memory\% Committed Bytes In Use', '\Memory\Page Reads/sec', '\LogicalDisk(*)\% Disk Time',
  '\Processor Information(*)\Processor Frequency',
  '\GPU Engine(*engtype_3D*)\Utilization Percentage', '\GPU Engine(*engtype_Graphics*)\Utilization Percentage',
  '\GPU Engine(*engtype_Compute*)\Utilization Percentage', '\GPU Engine(*engtype_Cuda*)\Utilization Percentage',
  '\GPU Engine(*engtype_VideoEncode*)\Utilization Percentage', '\GPU Engine(*engtype_VideoDecode*)\Utilization Percentage',
  '\GPU Adapter Memory(*)\Dedicated Usage', '\GPU Adapter Memory(*)\Shared Usage',
  '\PhysicalDisk(*)\Disk Read Bytes/sec', '\PhysicalDisk(*)\Disk Write Bytes/sec', '\PhysicalDisk(*)\% Disk Time',
  '\Network Interface(*)\Bytes Received/sec', '\Network Interface(*)\Bytes Sent/sec'
)
while ($true) {
  $intervalWatch = [System.Diagnostics.Stopwatch]::StartNew()
  $rows = [System.Collections.Generic.List[object]]::new()
  $sample = Get-Counter -Counter $paths -ErrorAction SilentlyContinue
  if ($sample) {
    foreach ($counter in $sample.CounterSamples) {
      if ([double]::IsNaN($counter.CookedValue) -or [double]::IsInfinity($counter.CookedValue) -or $counter.CookedValue -lt 0) { continue }
      $rows.Add([pscustomobject]@{ path = $counter.Path; value = [double]$counter.CookedValue })
    }
  }
  $collectorProcess = [System.Diagnostics.Process]::GetCurrentProcess()
  $collectorCpuSeconds = $collectorProcess.TotalProcessorTime.TotalSeconds
  $collectorProcess.Dispose()
  $tree = $null
  if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() -ge $nextTree) {
    $nextTree=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+5000
    $all=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,KernelModeTime,UserModeTime,PrivatePageCount,Name
    $seen=@{}
    $seen[[int]$env:APX_COST_ROOT]=$true
    do {
      $count=$seen.Count
      foreach($item in $all){if($seen.ContainsKey([int]$item.ParentProcessId)){$seen[[int]$item.ProcessId]=$true}}
    } while($count -lt $seen.Count)
    $tree=@(foreach($item in $all){
      if(!$seen.ContainsKey([int]$item.ProcessId)){continue}
      $worker=switch -Regex ($item.Name) {
        '^(APX|electron)\.exe$' {'Electron';break}
        '^PresentMon' {'PresentMon';break}
        '^powershell' {'PowerShell';break}
        '^nvidia-smi' {'GPU telemetry';break}
        default {'Other child'}
      }
      $cpu=$null
      if($null -ne $item.KernelModeTime -and $null -ne $item.UserModeTime){$cpu=([double]$item.KernelModeTime+[double]$item.UserModeTime)/1e7}
      @{id=[int]$item.ProcessId;parent=[int]$item.ParentProcessId;born=$item.CreationDate.Ticks;cpu=$cpu;bytes=$item.PrivatePageCount;worker=$worker}
    })
  }
  $line = @{ tree=$tree; sampledAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); collectorCpuSeconds = $collectorCpuSeconds; counters = @($rows) } | ConvertTo-Json -Depth 3 -Compress
  [Console]::Out.WriteLine($line)
  [Console]::Out.Flush()
  $remaining = [math]::Max(0, 1000 - $intervalWatch.ElapsedMilliseconds)
  if ($remaining -gt 0) { Start-Sleep -Milliseconds $remaining }
}
`

export type RigWindowsTelemetrySnapshot = RigWindowsMetrics & {
  tree?:TreeReading
  windowsAt:number
  nvidiaAt:number
  stale: boolean
  windowsCountersAvailable: boolean
  nvidiaSmiAvailable: boolean
  windowsSampleIntervalMs: number | null
  nvidiaSampleIntervalMs: number | null
  windowsCollectorCpuPercent: number | null
}

export class RigWindowsTelemetry {
  private windowsProcess: ChildProcessWithoutNullStreams | null = null
  private nvidiaProcess: ChildProcessWithoutNullStreams | null = null
  private extended=true
  private legacy=false
  private nvidiaFallbackTried = false
  private windowsAvailable = false
  private nvidiaAvailable = false
  private sampledAt = 0
  private windowsSampledAt = 0
  private nvidiaSampledAt = 0
  private windowsSampleIntervalMs: number | null = null
  private nvidiaSampleIntervalMs: number | null = null
  private previousCollectorCpuSeconds: number | null = null
  private previousCollectorCpuAt: number | null = null
  private windowsCollectorCpuPercent: number | null = null
  private cost?:ReturnType<typeof treeReading>
  private extra:Pick<RigWindowsMetrics,'logicalMHz'|'commitPercent'|'pageReads'|'diskByVolume'>={}
  private cpuClockMHz:number|null=null
  private gpuCounters: RigWindowsMetrics['gpuCounters'] = []
  private nvidiaAdapters: RigNvidiaReading[] = []
  private drives: RigWindowsMetrics['drives'] = []
  private networks: RigWindowsMetrics['networks'] = []

  start() {
    if (process.platform !== 'win32') return
    if (!this.windowsProcess) this.startWindowsCounters()
    if (!this.nvidiaProcess) this.startNvidiaSmi()
  }

  stop() {
    this.cost=undefined;this.extra={};this.cpuClockMHz=null
    this.windowsProcess?.kill()
    this.nvidiaProcess?.kill()
    this.windowsProcess = null
    this.nvidiaProcess = null
    this.windowsAvailable = false
    this.nvidiaAvailable = false
    this.nvidiaFallbackTried = false
    this.sampledAt = 0
    this.windowsSampledAt = 0
    this.nvidiaSampledAt = 0
    this.windowsSampleIntervalMs = null
    this.nvidiaSampleIntervalMs = null
    this.previousCollectorCpuSeconds = null
    this.previousCollectorCpuAt = null
    this.windowsCollectorCpuPercent = null
    this.gpuCounters = []
    this.nvidiaAdapters = []
    this.drives = []
    this.networks = []
  }

  snapshot(now = Date.now()): RigWindowsTelemetrySnapshot {
    const windowsStale = !this.windowsAvailable || now<this.windowsSampledAt || this.windowsSampledAt === 0 || now - this.windowsSampledAt > staleAfterMs
    const nvidiaStale = !this.nvidiaAvailable || now<this.nvidiaSampledAt || this.nvidiaSampledAt === 0 || now - this.nvidiaSampledAt > staleAfterMs
    const stale = windowsStale && nvidiaStale
    return {
      tree:this.cost&&now-this.cost.at<=10000?this.cost.reading:undefined,
      sampledAt: this.sampledAt,windowsAt:this.windowsSampledAt,nvidiaAt:this.nvidiaSampledAt,
      stale,
      windowsCountersAvailable: this.windowsAvailable && !windowsStale,
      nvidiaSmiAvailable: this.nvidiaAvailable && !nvidiaStale,
      windowsSampleIntervalMs: windowsStale ? null : this.windowsSampleIntervalMs,
      nvidiaSampleIntervalMs: nvidiaStale ? null : this.nvidiaSampleIntervalMs,
      windowsCollectorCpuPercent: windowsStale ? null : this.windowsCollectorCpuPercent,
      ...(!windowsStale?this.extra:{}),
      cpuClockMHz:windowsStale?null:this.cpuClockMHz,
      gpuCounters: windowsStale ? [] : this.gpuCounters.map(item => ({ ...item, engines: item.engines.map(engine => ({ ...engine })) })),
      nvidiaAdapters: nvidiaStale ? [] : this.nvidiaAdapters.filter(a=>a.observedAt!=null&&now>=a.observedAt&&now-a.observedAt<=staleAfterMs).map(item => ({ ...item })),
      drives: windowsStale ? [] : this.drives.map(item => ({ ...item })),
      networks: windowsStale ? [] : this.networks.map(item => ({ ...item })),
    }
  }

  private startWindowsCounters() {
    const systemRoot = process.env.SystemRoot
    if (!systemRoot) return
    const executable = `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
    const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', powershellScript], { env:{...process.env,APX_COST_ROOT:String(process.pid)}, windowsHide: true, stdio: 'pipe' })
    this.windowsProcess = child
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      if(child!==this.windowsProcess)return
      try {
        const parsed = JSON.parse(line) as { tree?:ProcessCost[]; sampledAt?: unknown; collectorCpuSeconds?: unknown; counters?: unknown }
        if (typeof parsed.sampledAt !== 'number' || !Number.isFinite(parsed.sampledAt) || !Array.isArray(parsed.counters)) return
        if(Array.isArray(parsed.tree))this.cost=treeReading(parsed.tree,process.pid,parsed.sampledAt,availableParallelism(),this.cost)
        if (typeof parsed.collectorCpuSeconds === 'number' && Number.isFinite(parsed.collectorCpuSeconds)) {
          this.windowsCollectorCpuPercent = calculateRigCollectorCpuPercent(this.previousCollectorCpuSeconds, parsed.collectorCpuSeconds,
            this.previousCollectorCpuAt, parsed.sampledAt, availableParallelism())
          this.previousCollectorCpuSeconds = parsed.collectorCpuSeconds
          this.previousCollectorCpuAt = parsed.sampledAt
        }
        const counters: RigCounterValue[] = parsed.counters.flatMap((item): RigCounterValue[] => {
          if (!item || typeof item !== 'object') return []
          const record = item as Record<string, unknown>
          return typeof record.path === 'string' && typeof record.value === 'number' && Number.isFinite(record.value)
            ? [{ path: record.path, value: record.value }] : []
        })
        const metrics = parseWindowsCounterValues({ sampledAt: parsed.sampledAt, counters })
        if (this.windowsSampledAt) this.windowsSampleIntervalMs = metrics.sampledAt - this.windowsSampledAt
        this.sampledAt = Math.max(this.sampledAt, metrics.sampledAt)
        this.windowsSampledAt = metrics.sampledAt
        this.extra={logicalMHz:metrics.logicalMHz,commitPercent:metrics.commitPercent,pageReads:metrics.pageReads,diskByVolume:metrics.diskByVolume}
        this.cpuClockMHz=metrics.cpuClockMHz??null
        this.gpuCounters = metrics.gpuCounters
        this.drives = metrics.drives
        this.networks = metrics.networks
        this.windowsAvailable = counters.length > 0
      } catch { /* A malformed sample is skipped; the next bounded interval retries. */ }
    })
    child.on('error', () => { if (this.windowsProcess === child) { this.windowsAvailable = false; this.windowsProcess = null } })
    child.on('exit', () => { lines.close(); if (this.windowsProcess === child) { this.windowsAvailable = false; this.windowsProcess = null } })
    child.stderr.resume()
  }

  private startNvidiaSmi() {
    const startOptionalFields = !this.nvidiaFallbackTried
    const fields = startOptionalFields
      ? 'name,index,uuid,pci.bus_id,utilization.gpu,memory.used,memory.total,utilization.encoder,utilization.decoder,temperature.gpu,temperature.gpu.tlimit,clocks_throttle_reasons.hw_thermal_slowdown,clocks_throttle_reasons.sw_thermal_slowdown,clocks_throttle_reasons.hw_slowdown,clocks_throttle_reasons.sw_power_cap,clocks.current.graphics,power.draw'
      : 'name,index,uuid,pci.bus_id,utilization.gpu,memory.used,memory.total,utilization.encoder,utilization.decoder,temperature.gpu,clocks.current.graphics,power.draw'
    const query=startOptionalFields&&!this.legacy?fields+',clocks.current.memory,power.limit,fan.speed'+(this.extended?',power.min_limit,power.max_limit,power.default_limit':''):fields
    const args = [`--query-gpu=${query}`, '--format=csv,noheader,nounits', `--loop-ms=${sampleIntervalMs}`]
    const child = spawn(`${process.env.SystemRoot}\\System32\\nvidia-smi.exe`, args, { windowsHide: true, stdio: 'pipe' })
    this.nvidiaProcess = child
    // Only supervise this APX-owned telemetry subprocess.
    const watchdog=setTimeout(()=>{if(this.nvidiaProcess===child)child.kill()},15000)
    watchdog.unref()
    child.once('close',()=>clearTimeout(watchdog))
    const lines = createInterface({ input: child.stdout })
    lines.on('line', line => {
      if(child!==this.nvidiaProcess)return
      const reading = parseNvidiaSmiLineFromQuery(line)
      if (!reading) return
      watchdog.refresh()
      const next = this.nvidiaAdapters.filter(item => item.uuid !== reading.uuid)
      next.push({...reading,observedAt:Date.now()})
      this.nvidiaAdapters = next.sort((a, b) => a.name.localeCompare(b.name) || a.uuid.localeCompare(b.uuid))
      this.nvidiaAvailable = true
      const currentTime = Date.now()
      if (this.nvidiaSampledAt) this.nvidiaSampleIntervalMs = currentTime - this.nvidiaSampledAt
      this.nvidiaSampledAt = currentTime
      this.sampledAt = Math.max(this.sampledAt, this.nvidiaSampledAt)
    })
    child.on('error', () => { if (this.nvidiaProcess === child) { this.nvidiaAvailable = false; this.nvidiaProcess = null } })
    child.on('exit', code => {
      lines.close()
      if (this.nvidiaProcess !== child) return
      this.nvidiaAvailable = false
      this.nvidiaProcess = null
      if (code != null && code !== 0 && startOptionalFields) {
        if(this.extended)this.extended=false
        else if(!this.legacy)this.legacy=true
        else this.nvidiaFallbackTried = true
        this.startNvidiaSmi()
      }
    })
    child.stderr.resume()
  }
}

function parseNvidiaSmiLineFromQuery(line: string): RigNvidiaReading | null {
  return parseNvidiaSmiLine(line)
}
