import { spawn, type ChildProcess } from 'node:child_process'
import { cpus } from 'node:os'
import path from 'node:path'
import { parseProcessSnapshot, type RigProcessInfo } from '../../src/rig/processes.js'

// A Library lease requests path and process creation evidence, never CPU or memory counters.
const launchIdentities = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
while ($true) {
  $rows = @(foreach ($p in [Diagnostics.Process]::GetProcesses()) {
    $exe = $null; $start = $null
    try {
      try { $exe = [string]$p.Path } catch {}
      try { $start = [string]$p.StartTime.ToUniversalTime().ToString('o') } catch {}
      @{pid=$p.Id;name=$p.ProcessName;startedAt=$start;executablePath=$exe}
    } finally { $p.Dispose() }
  })
  ConvertTo-Json -InputObject $rows -Compress -Depth 2
  Start-Sleep -Milliseconds 1500
}
`

const samplerScript = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
while ($true) {
  $rows = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 1000 | ForEach-Object {
    $p = $_; $started = $null; $cpu = $null; $exe = $null; $private = $null
    try { $started = [string]$p.StartTime.ToUniversalTime().ToString('o') } catch {}
    try { $cpu = [double]$p.CPU } catch {}
    try { $exe = [string]$p.Path } catch {}
    try { $private = [long]$p.PrivateMemorySize64 } catch {}
    [pscustomobject]@{ pid=[int]$p.Id; name=[string]$p.ProcessName; startedAt=$started; executablePath=$exe; cpuSeconds=$cpu; workingSetBytes=[long]$p.WorkingSet64; privateBytes=$private; inaccessible=[string]::IsNullOrWhiteSpace($exe) }
  })
  ConvertTo-Json -InputObject $rows -Compress -Depth 2
  Start-Sleep -Milliseconds 1000
}
`

// The background coordinator needs identities only. Avoid opening every process for counters and paths.
const identityScript = String.raw`
$ErrorActionPreference = 'Stop'
$names = $env:APX_GAME_NAMES.Split(',')
while ($true) {
  $rows = [Collections.Generic.List[string]]::new()
  foreach ($name in $names) {
    foreach ($p in [Diagnostics.Process]::GetProcessesByName($name)) {
      try { $rows.Add(('{"pid":'+$p.Id+',"name":"'+$name+'"}')) } finally { $p.Dispose() }
    }
  }
  [Console]::WriteLine('['+[string]::Join(',',$rows)+']')
  Start-Sleep -Milliseconds 1050
}
`
const allIdentities = String.raw`
$ErrorActionPreference = 'Stop'
while ($true) {
  $rows = @(foreach ($p in [Diagnostics.Process]::GetProcesses()) {
    try { @{pid=$p.Id; name=$p.ProcessName} } finally { $p.Dispose() }
  })
  ConvertTo-Json -InputObject $rows -Compress -Depth 2
  Start-Sleep -Milliseconds 1050
}
`

export class RigProcessMonitor {
  private minimal = false
  private identitiesOnly = false
  private names=''
  setGameNames(names:string[]){
    const distinct=[...new Set(names)]
    const next=distinct.length<=6 && distinct.every(n=>/^[a-z0-9._-]+$/i.test(n))?distinct.join(','):''
    if(this.names!==next && this.minimal && this.child)this.stopWorker()
    this.names=next
  }
  private child?: ChildProcess
  private lineBuffer = ''
  private processes: RigProcessInfo[] = []
  private sampledAt: number | null = null
  private previous = new Map<string, { cpuSeconds: number; sampledAt: number }>()
  private leases = new Map<string, number>()
  private lease?: NodeJS.Timeout
  private listeners = new Set<(snapshot: ReturnType<RigProcessMonitor['snapshot']>) => void>()
  private platformAvailable = process.platform === 'win32' && Boolean(process.env.SystemRoot)

  snapshot() {
    const fresh = this.sampledAt != null && Date.now() - this.sampledAt <= 5000
    return { fullIdentity: !this.minimal, available: this.platformAvailable, stale: this.platformAvailable && !fresh, sampledAt: fresh ? this.sampledAt : null,
      processes: fresh ? this.processes.map(item => ({ ...item })) : [], truncated: this.processes.length>=1000,
      unavailableReason: this.platformAvailable ? null : 'Read-only process monitoring is supported in the Windows desktop app.' }
  }

  subscribe(listener: (snapshot: ReturnType<RigProcessMonitor['snapshot']>) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  setActive(active: boolean, owner = 'default') {
    if (!active || !this.platformAvailable) this.leases.delete(owner)
    else this.leases.set(owner, Date.now() + 10_000)
    this.pruneLeases()
    if (this.leases.size === 0) { this.stop(); return }
    if (this.lease) clearTimeout(this.lease)
    const expiry = Math.min(...this.leases.values())
    this.lease = setTimeout(() => this.setActive(false, [...this.leases].find(([, end]) => end === expiry)?.[0] ?? owner), Math.max(100, expiry - Date.now()))
    this.lease.unref()
    const minimal = this.leases.size === 1 && this.leases.has('game-boost')
    const identityOnly=this.leases.has('library')&&[...this.leases.keys()].every(k=>k==='game-boost'||k==='library')
    if (this.child && minimal === this.minimal && identityOnly===this.identitiesOnly) return
    if (this.child) this.stopWorker()
    this.minimal = minimal
    this.identitiesOnly=identityOnly
    const executable = path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const child = spawn(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', minimal ? (this.names ? identityScript : allIdentities) : identityOnly ? launchIdentities : samplerScript],
      { windowsHide: true, env:{...process.env, APX_GAME_NAMES:this.names}, stdio: ['ignore', 'pipe', 'ignore'] })
    this.child = child
    child.stdout?.on('data', (chunk: Buffer) => { if (this.child === child) this.onData(chunk) })
    child.once('error', () => { if (this.child === child) this.stopWorker() })
    child.once('close', () => { if (this.child === child) this.stopWorker() })
  }

  stop() {
    this.leases.clear()
    if (this.lease) clearTimeout(this.lease)
    this.lease = undefined
    this.stopWorker()
  }

  private pruneLeases() {
    const now = Date.now()
    for (const [owner, expiresAt] of this.leases) if (expiresAt <= now) this.leases.delete(owner)
  }

  private stopWorker() {
    const child = this.child
    this.child = undefined
    this.lineBuffer = ''
    this.processes = []
    this.sampledAt = null
    this.previous.clear()
    child?.kill()
    this.emit()
  }

  private onData(chunk: Buffer) {
    this.lineBuffer = (this.lineBuffer + chunk.toString('utf8')).slice(-2 * 1024 * 1024)
    const lines = this.lineBuffer.split(/\r?\n/)
    this.lineBuffer = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.trim()) continue
      const at = Date.now()
      const parsed = parseProcessSnapshot(line, this.previous, at, cpus().length || null)
      if (!parsed.processes.length && !(this.minimal && this.names && line.trim()==='[]')) continue
      this.previous = parsed.next
      this.processes = parsed.processes
      this.sampledAt = at
      this.emit()
    }
  }

  private emit() { const snapshot = this.snapshot(); for (const listener of this.listeners) listener(snapshot) }
}